import express from 'express';
import { z } from 'zod';
import type { createDatabase } from './database.js';
import { rosterLock } from './transaction-locks.js';
import { hasPermission, type HumanPrincipal } from './human-identity.js';

type Database = ReturnType<typeof createDatabase>;
const fields = z.strictObject({
  externalId: z.string().trim().min(1).max(64).regex(/^[0-9]+$/),
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  preferredName: z.string().trim().min(1).max(100).nullable(),
  graduationYear: z.number().int().min(1900).max(2200).nullable(),
  active: z.boolean(),
});
const edit = fields.extend({ expectedUpdatedAt: z.iso.datetime() });
type Fields = z.infer<typeof fields>;
function snapshot(student: Omit<Fields,'firstName'|'lastName'> & {firstName:string|null;lastName:string|null}) {
  const {externalId,firstName,lastName,preferredName,graduationYear,active}=student;
  return {externalId,firstName,lastName,preferredName,graduationYear,active};
}

export function createStudentAdmin(db: Database, origin: string) {
  const router = express.Router();
  router.use((req,res,next)=>{
    if (!req.user) { res.status(401).json({error:'not_authenticated'}); return; }
    if (!hasPermission(req.user as HumanPrincipal,'roster.manage')) { res.status(403).json({error:'forbidden'}); return; }
    if (req.method !== 'GET' && req.get('origin') !== origin) { res.status(403).json({error:'invalid_origin'}); return; }
    next();
  });
  router.use(express.json({limit:'8kb'}));
  router.get('/',async (_req,res)=>{
    const students = await db.orm.public.Student.orderBy(s=>s.lastName.asc()).all();
    res.json({students});
  });
  router.get('/:id/audit',async (req,res)=>{
    const id=z.uuid().safeParse(req.params.id);
    if(!id.success) { res.status(400).json({error:'invalid_input'}); return; }
    const logs=await db.orm.public.StudentAudit.where({studentId:id.data}).orderBy(a=>a.occurredAt.desc()).limit(100).all();
    // Resolve actor labels in a single query without exposing their Google subjects.
    const actors=await db.orm.public.User.select('id','email','displayName').all();
    const labels=new Map(actors.map(a=>[a.id,a.displayName||a.email]));
    res.json({logs:logs.map(log=>({...log,actor:labels.get(log.actorId)||log.actorId}))});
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
      const duplicate=await students.where({externalId:data.externalId}).first();
      if(duplicate&&duplicate.id!==id) return {status:409,error:'duplicate_id'};
      const before=previous?snapshot(previous):null;
      if(previous&&JSON.stringify(before)===JSON.stringify(snapshot(data))) return {status:200,student:previous};
      const student=id?await students.where({id}).updateFirst(data):await students.create(data);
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
