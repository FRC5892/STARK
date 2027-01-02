import { historyPage, historyPageSize, pageResult } from './history-pagination.js';
import { createHash } from 'node:crypto';
import { parseRosterCsv, rosterCsv, RosterCsvValidationError } from './student-roster-csv.js';
import express from 'express';
import { z } from 'zod';
import {rateLimit} from 'express-rate-limit';
import {maskStudentId,studentIdLength,studentSorts,reportHoursPattern,reportHoursToMs,isRosterSort} from '@stark/shared';
import { studentIdFormSchema } from './student-id-schema.js';
import type { createDatabase } from './database.js';
import {attendanceTotals} from './attendance-credit.js';
import {meetingDay} from './attendance.js';
import { rosterLock } from './transaction-locks.js';
import { hasPermission, type HumanPrincipal } from './human-identity.js';

type Database = ReturnType<typeof createDatabase>;
type RosterStudent = Awaited<ReturnType<Database['orm']['public']['Student']['all']>>[number];
const fields = z.strictObject({
  externalId: studentIdFormSchema,
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  preferredName: z.string().trim().min(1).max(100).nullable(),
  graduationYear: z.number().int().min(1900).max(2200),
  active: z.boolean(),
});
const edit = fields.extend({ expectedUpdatedAt: z.iso.datetime() });
type Fields = z.infer<typeof fields>;
type StudentFieldsForList=Omit<Fields,'firstName'|'lastName'|'graduationYear'>&{id:string;firstName:string|null;lastName:string|null;graduationYear:number|null;idSlot:string|null};
function snapshot(student: Omit<Fields,'firstName'|'lastName'|'graduationYear'> & {firstName:string|null;lastName:string|null;graduationYear:number|null;idSlot?:string|null}) {
  const {externalId,firstName,lastName,preferredName,graduationYear,active}=student;
  return {externalId,firstName,lastName,preferredName,graduationYear,active,idSlot:student.idSlot===undefined?'assigned':student.idSlot};
}

type ImportAction = 'add'|'complete'|'unchanged'|'conflict'|'invalid';
function rosterPlan(csv:string, inputs:ReturnType<typeof parseRosterCsv>, students:RosterStudent[]) {
  const byId=new Map(students.filter(s=>s.idSlot==='assigned').map(s=>[s.externalId,s]));
  const counts=new Map<string,number>();
  for(const {data:{externalId}} of inputs)counts.set(externalId,(counts.get(externalId)??0)+1);
  // Excel strips leading zeros, so a short all-digit ID may be a known ID. Name it in the row.
  const knownIds=new Set([...byId.keys(),...counts.keys()]);
  const strippedMatch=(id:string)=>{
    if(!/^[0-9]+$/u.test(id)||id.length>=studentIdLength)return;
    const padded=id.padStart(studentIdLength,'0');
    return knownIds.has(padded)?padded:undefined;
  };
  const entries=inputs.map(({row,data,malformed})=>{
    const previous=byId.get(data.externalId);
    const blankProvisional=previous&&previous.firstName===null&&previous.lastName===null&&!data.firstName&&!data.lastName&&
      previous.active===data.active&&previous.preferredName===data.preferredName&&previous.graduationYear===data.graduationYear;
    const parsed=fields.safeParse(data);
    let action:ImportAction, detail:string;
    if(malformed){action='invalid';detail='Check the number of columns and remove unsupported characters';}
    else if((counts.get(data.externalId)??0)>1){action='invalid';detail='Duplicate student ID in this file';}
    else if(blankProvisional){action='unchanged';detail='Student details are missing';}
    else if(!parsed.success){action='invalid';const match=strippedMatch(data.externalId);
      detail=match?`Check Student ID (7 digits) · Use ${match}`:'Check Student ID (7 digits), names, required Graduation year (1900–2200) and Active (true or false)';}
    else if(!previous){action='add';detail='Add new student';}
    else if(JSON.stringify(snapshot(previous))===JSON.stringify(snapshot(parsed.data))){action='unchanged';detail='Matches existing student';}
    else if(previous.active&&parsed.data.active&&previous.firstName===null&&previous.lastName===null&&previous.preferredName===null&&previous.graduationYear===null){action='complete';detail='Fill in missing student details and keep existing attendance';}
    else{action='conflict';detail='Student details differ from the roster. Edit the student on the roster if needed';}
    return {view:{row,externalId:data.externalId,firstName:data.firstName,lastName:data.lastName,
      preferredName:data.preferredName,graduationYear:data.graduationYear,active:data.active,action,detail},
      data:parsed.data,previous};
  });
  const revision=createHash('sha256').update(JSON.stringify([csv,entries.map(({view,previous})=>
    [view,previous?.id,previous?.updatedAt.toISOString()])])).digest('hex');
  return {entries,revision};
}

const csvBody=z.strictObject({csv:z.string().min(1).max(65_536).refine(value=>Buffer.byteLength(value,'utf8')<=65_536)});
const csvCommit=csvBody.extend({revision:z.string().regex(/^[0-9a-f]{64}$/),completeProvisional:z.boolean()});
export function createStudentAdmin(db: Database, origin: string, clock=()=>new Date()) {
  const router = express.Router();
  router.use((req,res,next)=>{
    if (!req.user) { res.status(401).json({error:'not_authenticated'}); return; }
    if (!hasPermission(req.user as HumanPrincipal,'roster.manage')) { res.status(403).json({error:'forbidden'}); return; }
    if (!['GET','HEAD'].includes(req.method) && req.get('origin') !== origin) { res.status(403).json({error:'invalid_origin'}); return; }
    next();
  });
  const requireTransfer:express.RequestHandler=(req,res,next)=>{
    if(!hasPermission(req.user as HumanPrincipal,'roster.transfer')){res.status(403).json({error:'forbidden'});return;}
    next();
  };
  // POST, not GET: the export writes a transfer audit row, and the router's
  // Origin check on non-GET requests keeps cross-site links from triggering it.
  router.post('/export.csv',requireTransfer,async (req,res)=>{
    const students=await db.orm.public.Student.where({idSlot:'assigned'}).select('externalId','firstName','lastName','preferredName','graduationYear','active').orderBy(s=>s.externalId.asc()).all();
    await db.orm.public.DataTransferAudit.create({actorId:(req.user as HumanPrincipal).id,action:'ROSTER_CSV_EXPORT',rowCount:students.length});
    res.set('Cache-Control','no-store').attachment('stark-student-roster.csv').type('text/csv; charset=utf-8').send(rosterCsv(students));
  });
  router.post('/import/preview',requireTransfer,express.json({limit:'256kb'}),async(req,res)=>{
    const input=csvBody.safeParse(req.body);
    if(!input.success){res.status(400).json({error:'invalid_input'});return;}
    let parsedRows:ReturnType<typeof parseRosterCsv>;
    try{parsedRows=parseRosterCsv(input.data.csv);}catch(error){
      if (!(error instanceof RosterCsvValidationError)) throw error;
      res.status(400).json({error:'invalid_csv',message:error.message}); return;
    }
    const {entries,revision}=rosterPlan(input.data.csv,parsedRows,await db.orm.public.Student.all());
    await db.orm.public.DataTransferAudit.create({actorId:(req.user as HumanPrincipal).id,action:'ROSTER_CSV_PREVIEW',rowCount:entries.length});
    res.json({rows:entries.map(e=>e.view),revision});
  });
  router.post('/import/confirm',requireTransfer,express.json({limit:'256kb'}),async(req,res)=>{
    const input=csvCommit.safeParse(req.body);
    if(!input.success){res.status(400).json({error:'invalid_input'});return;}
    let parsedRows:ReturnType<typeof parseRosterCsv>;
    try{parsedRows=parseRosterCsv(input.data.csv);}catch(error){
      if (!(error instanceof RosterCsvValidationError)) throw error;
      res.status(400).json({error:'invalid_csv'});return;
    }
    const actorId=(req.user as HumanPrincipal).id;
    const result=await db.transaction(async tx=>{
      await rosterLock(tx);
      const actor=await tx.orm.public.User.where({id:actorId}).first();
      if(!actor?.active||!actor.googleSubject||actor.role!=='SYSTEM_ADMIN')return {status:403,error:'forbidden'};
      const students=tx.orm.public.Student;
      const {entries,revision}=rosterPlan(input.data.csv,parsedRows,await students.all());
      if(revision!==input.data.revision)return {status:409,error:'stale_preview'};
      if(entries.some(e=>e.view.action==='invalid'))return {status:400,error:'invalid_csv_rows'};
      let added=0,completed=0,skipped=0;
      for(const {view,data,previous} of entries){
        if(!data||(view.action!=='add'&&!(view.action==='complete'&&input.data.completeProvisional&&previous))){skipped++;continue;}
        const student=previous?await students.where({id:previous.id}).updateFirst(data):await students.create(data);
        if(!student)throw new Error('Roster changed unexpectedly');
        await tx.orm.public.StudentAudit.create({studentId:student.id,actorId,action:previous?'UPDATED':'CREATED',
          before:previous?snapshot(previous):null,after:snapshot(student)});
        if(previous)completed++;else added++;
      }
      await tx.orm.public.DataTransferAudit.create({actorId,action:'ROSTER_CSV_IMPORT',rowCount:added+completed});
      return {status:200,added,completed,skipped};
    });
    res.status(result.status).json(result.error?{error:result.error}:{added:result.added,completed:result.completed,skipped:result.skipped});
  });
  router.use(express.json({limit:'8kb'}));
  const rosterPage=z.strictObject({
    search:z.string().trim().max(200).default(''),
    status:z.enum(['active','inactive','all']).default('all'),
    sort:z.enum(studentSorts).default('name'),
    attendance:z.strictObject({from:z.iso.date(),to:z.iso.date(),
      minHours:z.string().regex(reportHoursPattern).transform(reportHoursToMs).optional(),
      maxHours:z.string().regex(reportHoursPattern).transform(reportHoursToMs).optional(),
    }).refine(({from,to,minHours,maxHours})=>from<=to&&(minHours===undefined||maxHours===undefined||minHours<=maxHours)).optional(),
    page:z.number().int().min(1).max(10000).default(1),
  }).refine(({sort,attendance})=>attendance!==undefined||isRosterSort(sort));
  const pageSize=25;
  const listStudents:express.RequestHandler=async(req,res)=>{
    const parsed=rosterPage.safeParse(req.method==='POST'?req.body:{});
    if(!parsed.success){res.status(400).json({error:'invalid_input'});return;}
    const {search,status,sort,page,attendance}=parsed.data;
    if(attendance&&!hasPermission(req.user as HumanPrincipal,'reports.read')){res.status(403).json({error:'forbidden'});return;}
    const {from='',to='',minHours=0,maxHours}=attendance??{};
    // Never return the complete roster or full student IDs in a list.
    // Filter/order before the page boundary, preserve the user's total badge,
    // and keep the query and counts in one database snapshot.
    const [row]=await db.query(db.raw.sql`
      WITH totals AS (${attendanceTotals(db,from,to,meetingDay(clock()))}), matched AS (
        SELECT id,external_id,first_name,last_name,preferred_name,graduation_year,active,id_slot,
          coalesce(t.completed_ms,0) AS completed_ms,coalesce(t.approved_ms,0) AS approved_ms,
          coalesce(t.completed_ms,0)+coalesce(t.approved_ms,0) AS total_ms,
          coalesce(t.pending_count,0) AS pending_count,coalesce(t.meeting_count,0) AS meeting_count,
          coalesce(t.session_count,0) AS session_count,t.last_attended_day
        FROM students LEFT JOIN totals t ON t.student_id=students.id AND ${!!attendance}
        WHERE (${status}='all' OR active=(${status}='active')) AND
          (${search}='' OR strpos(lower(external_id),lower(${search}))>0 OR
            strpos(lower(concat_ws(' ',first_name,last_name)),lower(${search}))>0 OR
            strpos(lower(concat_ws(' ',last_name,first_name)),lower(${search}))>0 OR
            strpos(lower(concat_ws(' ',coalesce(preferred_name,first_name),last_name)),lower(${search}))>0 OR
            strpos(coalesce(graduation_year::text,''),${search})>0)
          AND coalesce(t.completed_ms,0)+coalesce(t.approved_ms,0)>=${minHours}::numeric
          AND (${maxHours===undefined}::boolean OR coalesce(t.completed_ms,0)+coalesce(t.approved_ms,0)<=${maxHours??0}::numeric)
      ), ordered AS (
        SELECT *,row_number() OVER (ORDER BY
          CASE WHEN ${sort}='name-desc' THEN lower(last_name) END DESC NULLS LAST,
          CASE WHEN ${sort}='name-desc' THEN lower(first_name) END DESC NULLS LAST,
          CASE WHEN ${sort}='id' THEN external_id END,
          CASE WHEN ${sort}='id-desc' THEN external_id END DESC,
          CASE WHEN ${sort}='year' THEN graduation_year END NULLS LAST,
          CASE WHEN ${sort}='year-desc' THEN graduation_year END DESC NULLS LAST,
          CASE WHEN ${sort}='status' THEN active END DESC,
          CASE WHEN ${sort}='status-desc' THEN active END ASC,
          CASE WHEN ${sort}='recorded-desc' THEN completed_ms END DESC,
          CASE WHEN ${sort}='recorded-asc' THEN completed_ms END ASC,
          CASE WHEN ${sort}='approved-desc' THEN approved_ms END DESC,
          CASE WHEN ${sort}='approved-asc' THEN approved_ms END ASC,
          CASE WHEN ${sort}='total-desc' THEN total_ms END DESC,
          CASE WHEN ${sort}='total-asc' THEN total_ms END ASC,
          CASE WHEN ${sort}='pending-desc' THEN pending_count END DESC,
          CASE WHEN ${sort}='pending-asc' THEN pending_count END ASC,
          CASE WHEN ${sort}='participation-desc' THEN meeting_count END DESC,
          CASE WHEN ${sort}='participation-desc' THEN session_count END DESC,
          CASE WHEN ${sort}='participation-asc' THEN meeting_count END ASC,
          CASE WHEN ${sort}='participation-asc' THEN session_count END ASC,
          CASE WHEN ${sort}='date-desc' THEN last_attended_day END DESC NULLS LAST,
          CASE WHEN ${sort}='date-asc' THEN last_attended_day END ASC NULLS FIRST,
          coalesce(lower(last_name),''),coalesce(lower(first_name),''),id) AS position
        FROM matched
      ), chunk AS (
        SELECT * FROM ordered ORDER BY position LIMIT ${pageSize} OFFSET ${(page-1)*pageSize}
      )
      SELECT jsonb_build_object('total',(SELECT count(*) FROM students),'matched',(SELECT count(*) FROM matched),
        'maxTotalMs',coalesce((SELECT max(total_ms) FROM matched),0),
        'students',coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'externalId',external_id,
          'firstName',first_name,'lastName',last_name,'preferredName',preferred_name,
          'graduationYear',graduation_year,'active',active,'idSlot',id_slot)
          || CASE WHEN ${!!attendance} THEN jsonb_build_object('completedMs',completed_ms,'approvedMs',approved_ms,
            'totalMs',total_ms,'pendingCount',pending_count,'meetingCount',meeting_count,'sessionCount',session_count,'lastAttendedDay',last_attended_day)
            ELSE '{}'::jsonb END ORDER BY position) FROM chunk),'[]'::jsonb))::text AS result
    `.returnsRow({result:'pg/text@1'}).build());
    const {total,matched,students,maxTotalMs}=JSON.parse(row!.result) as {total:number;matched:number;maxTotalMs:number;students:Array<StudentFieldsForList>};
    res.json({total,matched,hasMore:page*pageSize<matched,students:students.map(s=>({...s,externalId:maskStudentId(s.externalId)})),...(attendance?{maxTotalMs}:{})});
  };
  // Search may contain school IDs or names. POST keeps it out of URLs.
  router.get('/',listStudents);
  router.post('/search',listStudents);
  router.get('/:id',rateLimit({windowMs:60_000,limit:60,keyGenerator:req=>(req.user as HumanPrincipal).id,
    standardHeaders:'draft-8',legacyHeaders:false,message:{error:'rate_limited'}}),async(req,res)=>{
    const id=z.uuid().safeParse(req.params.id);
    if(!id.success){res.status(400).json({error:'invalid_input'});return;}
    const student=await db.orm.public.Student.where({id:id.data}).first();
    if(!student){res.status(404).json({error:'not_found'});return;}
    res.json({student:{id:student.id,...snapshot(student),updatedAt:student.updatedAt}});
  });
  router.get('/:id/audit',async (req,res)=>{
    const id=z.uuid().safeParse(req.params.id);
    if(!id.success) { res.status(400).json({error:'invalid_input'}); return; }
    const page=historyPage.optional().safeParse(req.query.page);
    if(!page.success){res.status(400).json({error:'invalid_input'});return;}
    const size=page.data===undefined?100:historyPageSize;
    const rows=await db.query(db.raw.sql`
      SELECT jsonb_build_object('id',a.id,'studentId',a.student_id,'actorId',a.actor_id,
        'actor',coalesce(u.display_name,u.email,a.actor_id::text),'action',a.action,'before',a.before,'after',a.after,
        'occurredAt',to_char(a.occurred_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))::text AS entry
      FROM student_audit a LEFT JOIN users u ON u.id=a.actor_id
      WHERE a.student_id=${id.data}::uuid
      ORDER BY a.occurred_at DESC,a.id LIMIT ${size+1} OFFSET ${((page.data??1)-1)*size}
    `.returnsRow({entry:'pg/text@1'}).build());
    res.json(pageResult(rows.map(row=>JSON.parse(row.entry)),size));
  });
  async function save(actorId:string, data:Fields, id?:string, expectedUpdatedAt?:string) {
    return db.transaction(async tx=>{
      // Serialize against staff deactivation and other roster changes. Future
      // enrollment writers must take this lock before matching an external ID.
      await rosterLock(tx);
      const actor=await tx.orm.public.User.where({id:actorId}).first();
      if(!actor?.active || !actor.googleSubject || !['MENTOR','SYSTEM_ADMIN'].includes(actor.role)) return {status:403,error:'forbidden'};
      const students=tx.orm.public.Student;
      const previous=id?await students.where({id}).first():null;
      if(id&&!previous) return {status:404,error:'not_found'};
      if(previous&&previous.updatedAt.toISOString()!==expectedUpdatedAt) return {status:409,error:'stale_student'};
      if(previous?.firstName===null&&previous.externalId!==data.externalId) return {status:409,error:'provisional_id_locked'};
      const keepsReleased=previous?.idSlot===null&&previous.externalId===data.externalId;
      if(keepsReleased&&data.active)return {status:409,error:'id_released'};
      const duplicate=keepsReleased?null:await students.where({externalId:data.externalId,idSlot:'assigned'}).first();
      if(duplicate&&duplicate.id!==id) return {status:409,error:'duplicate_id'};
      const values={...data,idSlot:keepsReleased?null:'assigned'};
      const before=previous?snapshot(previous):null;
      if(previous&&JSON.stringify(before)===JSON.stringify(snapshot(values))) return {status:200,student:previous};
      const student=id?await students.where({id}).updateFirst(values):await students.create(values);
      if(!student) throw new Error('Roster changed unexpectedly');
      await tx.orm.public.StudentAudit.create({studentId:student.id,actorId,
        action:!previous?'CREATED':previous.active!==student.active?(student.active?'REACTIVATED':'DEACTIVATED'):'UPDATED',
        before,after:snapshot(student)});
      return {status:id?200:201,student};
    });
  }
  router.post('/',async(req,res)=>{
    const input=fields.safeParse(req.body);
    if(!input.success){res.status(400).json({error:'invalid_input'});return;}
    const result=await save((req.user as HumanPrincipal).id,input.data);
    res.status(result.status).json(result.student?{student:result.student}:{error:result.error});
  });
  router.patch('/:id',async(req,res)=>{
    const id=z.uuid().safeParse(req.params.id);
    const input=edit.safeParse(req.body);
    if(!id.success||!input.success){res.status(400).json({error:'invalid_input'});return;}
    const {expectedUpdatedAt,...data}=input.data;
    const result=await save((req.user as HumanPrincipal).id,data,id.data,expectedUpdatedAt);
    res.status(result.status).json(result.student?{student:result.student}:{error:result.error});
  });
  router.use((_req,res)=>{res.status(404).json({error:'not_found'});});
  return router;
}
