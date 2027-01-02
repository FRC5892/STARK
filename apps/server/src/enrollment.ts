import {maxEnrollmentSessionDays,potentialIdReuse,similarStudentName} from '@stark/shared';
import { historyPage, historyPageSize, pageResult } from './history-pagination.js';
import express from 'express';
import {createHash,randomBytes} from 'node:crypto';
import {rateLimit} from 'express-rate-limit';
import {z} from 'zod';
import { studentIdFormSchema } from './student-id-schema.js';
import type {createDatabase} from './database.js';
import {hasPermission,loadHumanPrincipal,type HumanPrincipal} from './human-identity.js';
import {rosterLock,type Transaction} from './transaction-locks.js';

type DB=ReturnType<typeof createDatabase>;
const token=z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const id=z.uuid();
const name=z.string().trim().min(1).max(100);
const externalId=studentIdFormSchema;
const details=z.strictObject({
  externalId,firstName:name,lastName:name,preferredName:name.nullable(),
  graduationYear:z.number().int().min(1900).max(2200),
});
const submit=details.extend({token,requestId:id});
// Preserve the existing hours-based request for already-open Admin clients.
const sessionInput=z.strictObject({name,expiresInHours:z.number().int().min(1).max(maxEnrollmentSessionDays*24)});
const maximumSubmissionsPerSession=250;
const approve=details.extend({externalId,decision:z.literal('approve'),
  expectedStudentId:id.nullable(),expectedUpdatedAt:z.iso.datetime().nullable()});
const review=z.discriminatedUnion('decision',[approve,z.strictObject({decision:z.literal('reject')})]);
type Fields=z.infer<typeof details>;
type Identity=Omit<Fields,'externalId'|'firstName'|'lastName'|'graduationYear'>&{graduationYear:number|null;
  id:string;externalId:string;idSlot:string|null;firstName:string|null;lastName:string|null;active:boolean;updatedAt:Date;
};
function hash(value:string){return createHash('sha256').update(value).digest('hex');}
function visible(t:{id:string;name:string;createdAt:Date;expiresAt:Date;closedAt:Date|null}){
  const {id,name,createdAt,expiresAt,closedAt}=t;return {id,name,createdAt,expiresAt,closedAt};
}
function snapshot(s:Identity){
  const {externalId,firstName,lastName,preferredName,graduationYear,active}=s;
  return {externalId,firstName,lastName,preferredName,graduationYear,active,idSlot:s.idSlot};
}
function verifiedActor(tx:Transaction,actor:HumanPrincipal){
  return loadHumanPrincipal(tx,actor.id).then(current=>hasPermission(current,'enrollment.manage'));
}
function same(a:Fields,b:Identity) {
  return b.active&&(Object.keys(a) as (keyof Fields)[]).every(k=>a[k]===b[k]);
}
const receipt={message:'Enrollment received'};
function throttle(key:string,limit:number){
  return rateLimit({windowMs:60_000,limit,keyGenerator:(_req,res)=>key+':'+res.locals.enrollmentRateId,standardHeaders:'draft-8',legacyHeaders:false,
    message:{error:'rate_limited'}});
}

export function createPublicEnrollment(db:DB,origin:string){
  const router=express.Router();
  router.use((req,res,next)=>{
    res.set('Referrer-Policy','no-referrer');
    if(req.get('host')!==new URL(origin).host){res.status(421).json({error:'wrong_origin'});return;}
    if(req.method==='POST'&&req.get('origin')!==origin){res.status(403).json({error:'invalid_origin'});return;}
    next();
  });
  const json=express.json({limit:'4kb'});
  // Resolve the opaque link before applying a per-session budget. Invalid
  // traffic cannot exhaust the budget of an unrelated, valid enrollment.
  const resolveSession:express.RequestHandler=async(req,res,next)=>{
    const checked=token.safeParse(req.body?.token);
    const session=checked.success?await db.orm.public.EnrollmentSession.where({tokenHash:hash(checked.data)}).select('id').first():null;
    // Keep schema error behavior for malformed submissions. Unknown tokens
    // never access another session's counter.
    if(!session){res.status(checked.success||req.path==='/session'?404:400).json({error:checked.success||req.path==='/session'?'enrollment_unavailable':'invalid_input'});return;}
    res.locals.enrollmentRateId=session.id;
    next();
  };
  router.post('/session',json,resolveSession,throttle('enrollment-session',240),async(req,res)=>{
    const checked=z.strictObject({token}).safeParse(req.body);
    if(!checked.success){res.status(404).json({error:'enrollment_unavailable'});return;}
    const session=await db.orm.public.EnrollmentSession.where({tokenHash:hash(checked.data.token)}).first();
    if(!session||session.closedAt||session.expiresAt.getTime()<=Date.now()){
      res.status(404).json({error:'enrollment_unavailable'});return;
    }
    res.json({name:session.name,expiresAt:session.expiresAt});
  });
  router.post('/submit',json,resolveSession,throttle('enrollment-submit',120),async(req,res)=>{
    const checked=submit.safeParse(req.body);
    if(!checked.success){res.status(400).json({error:'invalid_input'});return;}
    const {token:secret,requestId,...data}=checked.data;
    const accepted=await db.transaction(async tx=>{
      await rosterLock(tx);
      const session=await tx.orm.public.EnrollmentSession.where({tokenHash:hash(secret)}).first();
      if(!session)return false;
      const submissions=tx.orm.public.EnrollmentSubmission;
      if(await submissions.where({sessionId:session.id,requestId}).first())return true;
      if(session.closedAt||session.expiresAt.getTime()<=Date.now())return false;
      // Bound exposure and untrusted storage even if a QR link is forwarded.
      const existingPending=await submissions.where({sessionId:session.id,externalId:data.externalId,status:'pending'}).all();
      if(existingPending.some(item=>item.firstName===data.firstName&&item.lastName===data.lastName&&
        item.preferredName===data.preferredName&&item.graduationYear===data.graduationYear))return true;
      const [count]=await tx.query(tx.raw.sql`SELECT count(*)::text AS count FROM enrollment_submissions
        WHERE session_id=${session.id}::uuid`.returnsRow({count:'pg/text@1'}).build());
      if(Number(count?.count??0)>=maximumSubmissionsPerSession)return false;
      const students=tx.orm.public.Student;
      const match=await students.where({externalId:data.externalId,idSlot:'assigned'}).first();
      const studentId=match?.id??null;
      let status='pending',reason='new';
      if(match){
        if(same(data,match)){status='unchanged';reason='unchanged';}
        else if(!match.firstName||!match.lastName)reason='provisional';
        else if(potentialIdReuse(data,match)||(match.firstName&&match.lastName&&match.graduationYear===null&&!similarStudentName(data,match)))reason='id_conflict';
        else reason=match.active?'existing':'inactive';
      }else if((await students.all()).some(student=>similarStudentName(data,student))){reason='possible_duplicate';}
      // A possession-only enrollment link cannot prove a student's identity.
      // New identities stay pending until a signed-in mentor approves them.
      await submissions.create({...data,sessionId:session.id,requestId,studentId,status,reason});
      return true;
    });
    if(!accepted){res.status(404).json({error:'enrollment_unavailable'});return;}
    res.status(202).json(receipt);
  });
  router.use((_req,res)=>{res.status(404).json({error:'not_found'});});
  return router;
}

export function createEnrollmentAdmin(db:DB,origin:string){
  const router=express.Router();
  router.use((req,res,next)=>{
    if(!req.user){res.status(401).json({error:'not_authenticated'});return;}
    if(!hasPermission(req.user as HumanPrincipal,'enrollment.manage')){res.status(403).json({error:'forbidden'});return;}
    if(req.method!=='GET'&&req.get('origin')!==origin){res.status(403).json({error:'invalid_origin'});return;}
    next();
  });
  router.use(express.json({limit:'8kb'}));
  async function openSessions(){
    const sessions=await db.orm.public.EnrollmentSession.where({closedAt:null}).orderBy(s=>s.createdAt.desc()).all();
    return sessions.filter(s=>s.expiresAt.getTime()>Date.now());
  }
  // Count unique students whose enrollment was accepted, not submissions or retries.
  // Keep the aggregation in the database so only counts (not student IDs) leave it.
  async function enrollmentCounts(openOnly:boolean){
    const rows=await db.query(db.raw.sql`
      SELECT sub.session_id::text AS id, count(DISTINCT sub.student_id)::text AS count
      FROM enrollment_submissions sub
      JOIN enrollment_sessions sess ON sess.id=sub.session_id
      WHERE sub.status IN ('enrolled','approved','unchanged')
        AND (NOT ${openOnly}::boolean OR (sess.closed_at IS NULL AND sess.expires_at>now()))
      GROUP BY sub.session_id
    `.returnsRow({id:'pg/text@1',count:'pg/text@1'}).build());
    return new Map(rows.map(row=>[row.id,Number(row.count)]));
  }
  router.get('/sessions/open',async(_req,res)=>{
    const [sessions,counts,pending]=await Promise.all([
      openSessions(),enrollmentCounts(true),
      db.query(db.raw.sql`SELECT count(*)::text AS count FROM enrollment_submissions WHERE status='pending'`
        .returnsRow({count:'pg/text@1'}).build()),
    ]);
    res.json({sessions:sessions.map(({id,name,expiresAt})=>({id,name,expiresAt,enrolledCount:counts.get(id)??0})),
      pendingReviewCount:Number(pending[0]?.count??0)});
  });
  router.get('/history',async(req,res)=>{
    const page=historyPage.default(1).safeParse(req.query.page);
    if(!page.success){res.status(400).json({error:'invalid_input'});return;}
    const rows=await db.query(db.raw.sql`
      SELECT jsonb_build_object('id',sub.id,'sessionId',sub.session_id,'sessionName',sess.name,
        'firstName',sub.first_name,'lastName',sub.last_name,'status',sub.status,'reason',sub.reason,
        'submittedAt',to_char(sub.submitted_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'reviewedAt',to_char(sub.reviewed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))::text AS entry
      FROM enrollment_submissions sub JOIN enrollment_sessions sess ON sess.id=sub.session_id
      ORDER BY sub.submitted_at DESC,sub.id LIMIT ${historyPageSize+1} OFFSET ${(page.data-1)*historyPageSize}
    `.returnsRow({entry:'pg/text@1'}).build());
    res.json(pageResult(rows.map(row=>JSON.parse(row.entry)),historyPageSize));
  });
  router.get('/sessions',async(_req,res)=>{
    const [open,recent,counts]=await Promise.all([openSessions(),db.orm.public.EnrollmentSession.orderBy(s=>s.createdAt.desc()).limit(100).all(),enrollmentCounts(false)]);
    const openIds=new Set(open.map(s=>s.id));
    const sessions=[...open,...recent.filter(s=>!openIds.has(s.id))];
    const pending=await db.orm.public.EnrollmentSubmission.where({status:'pending'}).orderBy(s=>s.submittedAt.asc()).limit(300).all();
    const students=await db.orm.public.Student.all();
    const historic=await db.orm.public.EnrollmentSubmission.orderBy(s=>s.submittedAt.desc()).limit(150).all();
    res.json({sessions:sessions.map(s=>({...visible(s),enrolledCount:counts.get(s.id)??0})),activity:historic.map(({id,sessionId,firstName,lastName,status,reason,submittedAt,reviewedAt})=>({
      id,sessionId,firstName,lastName,status,reason,submittedAt,reviewedAt,
    })),pending:pending.map(({id,sessionId,externalId,firstName,lastName,preferredName,graduationYear,reason,submittedAt,studentId})=>{
      const input={firstName,lastName,preferredName};
      const current=students.find(s=>s.id===studentId)??students.find(s=>s.externalId===externalId&&s.idSlot==='assigned');
      const possibleMatches=current?[]:students.filter(s=>similarStudentName(input,s)).slice(0,5).map(s=>({firstName:s.firstName,lastName:s.lastName,externalId:s.externalId}));
      return {id,sessionId,...input,externalId,graduationYear,reason,submittedAt,possibleMatches,
        current:current?{id:current.id,...snapshot(current),updatedAt:current.updatedAt}:null};
    })});
  });
  router.post('/sessions',async(req,res)=>{
    const parsed=sessionInput.safeParse(req.body);
    if(!parsed.success){res.status(400).json({error:'invalid_input'});return;}
    const actor=req.user as HumanPrincipal;
    const secret=randomBytes(32).toString('base64url');
    const session=await db.transaction(async tx=>{
      await rosterLock(tx);
      if(!await verifiedActor(tx,actor))return null;
      return tx.orm.public.EnrollmentSession.create({name:parsed.data.name,tokenHash:hash(secret),createdById:actor.id,
        expiresAt:new Date(Date.now()+parsed.data.expiresInHours*3600000)});
    });
    if(!session){res.status(403).json({error:'forbidden'});return;}
    res.status(201).json({session:visible(session),token:secret});
  });
  router.post('/sessions/:id/replace-link',async(req,res)=>{
    const parsed=id.safeParse(req.params.id);
    if(!parsed.success){res.status(400).json({error:'invalid_input'});return;}
    const actor=req.user as HumanPrincipal;
    const secret=randomBytes(32).toString('base64url');
    const result=await db.transaction(async tx=>{
      await rosterLock(tx);
      if(!await verifiedActor(tx,actor))return {status:403,error:'forbidden'};
      const sessions=tx.orm.public.EnrollmentSession;
      const session=await sessions.where({id:parsed.data}).first();
      if(!session||session.closedAt||session.expiresAt.getTime()<=Date.now())return {status:404,error:'not_found'};
      await sessions.where({id:session.id}).updateFirst({tokenHash:hash(secret)});
      return {status:200};
    });
    res.status(result.status).json(result.error?{error:result.error}:{token:secret});
  });
  router.post('/sessions/:id/close',async(req,res)=>{
    const parsed=id.safeParse(req.params.id);
    if(!parsed.success){res.status(400).json({error:'invalid_input'});return;}
    const actor=req.user as HumanPrincipal;
    const result=await db.transaction(async tx=>{
      await rosterLock(tx);
      if(!await verifiedActor(tx,actor))return {status:403,error:'forbidden'};
      const sessions=tx.orm.public.EnrollmentSession;
      const session=await sessions.where({id:parsed.data}).first();
      if(!session)return {status:404,error:'not_found'};
      if(!session.closedAt)await sessions.where({id:session.id}).updateFirst({closedAt:new Date(),closedById:actor.id});
      return {status:200};
    });
    res.status(result.status).json(result.error?{error:result.error}:{closed:true});
  });
  router.post('/submissions/:id/review',async(req,res)=>{
    const parsedId=id.safeParse(req.params.id),parsed=review.safeParse(req.body);
    if(!parsedId.success||!parsed.success){res.status(400).json({error:'invalid_input'});return;}
    const actor=req.user as HumanPrincipal,data=parsed.data;
    const result=await db.transaction(async tx=>{
      await rosterLock(tx);
      if(!await verifiedActor(tx,actor))return {status:403,error:'forbidden'};
      const submissions=tx.orm.public.EnrollmentSubmission;
      const item=await submissions.where({id:parsedId.data}).first();
      if(!item)return {status:404,error:'not_found'};
      if(item.status!=='pending')return {status:409,error:'already_reviewed'};
      const audit={reviewedById:actor.id,reviewedAt:new Date()};
      if(data.decision==='reject'){
        await submissions.where({id:item.id}).updateFirst({...audit,status:'rejected'});
        return {status:200};
      }
      const {expectedStudentId,expectedUpdatedAt,externalId,firstName,lastName,preferredName,graduationYear}=data;
      const fields={externalId,firstName,lastName,preferredName,graduationYear};
      const students=tx.orm.public.Student;
      const previous=await students.where({externalId:fields.externalId,idSlot:'assigned'}).first();
      if(item.studentId&&item.studentId!==previous?.id)return {status:409,error:'matched_id_locked'};
      if(expectedStudentId!==(previous?.id??null))return {status:409,error:previous?'duplicate_id':'stale_student'};
      if(expectedUpdatedAt!==(previous?.updatedAt.toISOString()??null))return {status:409,error:'stale_student'};
      const values={...fields,active:true};
      if(previous?.firstName&&previous.lastName&&previous.graduationYear===null&&!similarStudentName(fields,previous))return {status:409,error:'missing_current_year'};
      const transfer=previous&&potentialIdReuse(fields,previous);
      if(transfer&&previous.active)return {status:409,error:'active_id_conflict'};
      if(transfer){
        // An approved enrollment assigns an inactive former student's ID to
        // a fresh immutable record. Both writes and audits are atomic.
        const released=await students.where({id:previous.id}).updateFirst({idSlot:null});
        if(!released)throw new Error('Roster changed unexpectedly');
        await tx.orm.public.StudentAudit.create({studentId:previous.id,actorId:actor.id,action:'ID_RELEASED',
          before:snapshot(previous),after:snapshot(released)});
      }
      const student=previous&&!transfer?await students.where({id:previous.id}).updateFirst(values):await students.create(values);
      if(!student)throw new Error('Roster changed unexpectedly');
      await tx.orm.public.StudentAudit.create({studentId:student.id,actorId:actor.id,
        action:previous&&!transfer?'ENROLLMENT_UPDATED':'ENROLLMENT_APPROVED',before:previous&&!transfer?snapshot(previous):null,after:snapshot(student)});
      await submissions.where({id:item.id}).updateFirst({...audit,status:'approved',studentId:student.id});
      return {status:200};
    });
    res.status(result.status).json(result.error?{error:result.error}:{reviewed:true});
  });
  router.use((_req,res)=>{res.status(404).json({error:'not_found'});});
  return router;
}
