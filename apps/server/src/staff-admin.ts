import { historyPage, historyPageSize, pageResult } from './history-pagination.js';
import express from 'express';
import { z } from 'zod';
import type { createDatabase } from './database.js';
import { hasPermission, type HumanPrincipal } from './human-identity.js';

type Database = ReturnType<typeof createDatabase>;
const role = z.enum(['MENTOR', 'SYSTEM_ADMIN']);
const invite = z.strictObject({ email: z.string().trim().toLowerCase().max(254).pipe(z.email()), role });
const change = z.strictObject({ role: role.optional(), active: z.boolean().optional() })
  .refine(v => v.role !== undefined || v.active !== undefined);

function view(user: { id: string; email: string; displayName: string | null; role: string; active: boolean; googleSubject: string | null }) {
  return { id: user.id, email: user.email, displayName: user.displayName, role: user.role,
    active: user.active, bound: user.googleSubject !== null };
}

export function createStaffAdmin(db: Database, origin: string) {
  const router = express.Router();
  router.use((req, res, next) => {
    if (!req.user) { res.status(401).json({error:'not_authenticated'}); return; }
    if (!hasPermission(req.user as HumanPrincipal, 'users.manage')) {
      res.status(403).json({error:'forbidden'}); return;
    }
    if (req.method !== 'GET' && req.get('origin') !== origin) {
      res.status(403).json({error:'invalid_origin'}); return;
    }
    next();
  });
  router.use(express.json({limit:'8kb'}));
  router.get('/users', async (_req, res) => {
    const users = await db.orm.public.User.select('id','email','displayName','role','active','googleSubject')
      .orderBy(u => u.email.asc()).all();
    res.json({users:users.map(view)});
  });
  router.get('/security-logs', async (req, res) => {
    const page=historyPage.optional().safeParse(req.query.page);
    if(!page.success){res.status(400).json({error:'invalid_input'});return;}
    const size=page.data===undefined?100:historyPageSize;
    const rows=await db.query(db.raw.sql`
      SELECT jsonb_build_object('id',a.id,'actorId',a.actor_id,'targetUserId',a.target_user_id,'action',a.action,
        'occurredAt',to_char(a.occurred_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))::text AS entry
      FROM security_audit a ORDER BY a.occurred_at DESC,a.id
      LIMIT ${size+1} OFFSET ${((page.data??1)-1)*size}
    `.returnsRow({entry:'pg/text@1'}).build());
    res.json(pageResult(rows.map(row=>JSON.parse(row.entry)),size));
  });
  router.post('/users', async (req, res) => {
    const input = invite.safeParse(req.body);
    if (!input.success) { res.status(400).json({error:'invalid_input'}); return; }
    const actorId = (req.user as HumanPrincipal).id;
    const result = await db.transaction(async tx => {
      // Same lock as Google binding; verify actor again *inside* the lock.
      await tx.query(tx.raw.sql`SELECT pg_advisory_xact_lock(5892, 6245)::text AS locked`.returnsRow({locked:'pg/text@1'}).build());
      const users = tx.orm.public.User;
      const actor = await users.where({id:actorId}).first();
      if (!actor?.active || actor.role !== 'SYSTEM_ADMIN' || !actor.googleSubject) return {status:403,error:'forbidden'};
      if (await users.where({email:input.data.email}).first()) return {status:409,error:'already_exists'};
      const user = await users.create(input.data);
      await tx.orm.public.SecurityAudit.create({actorId,targetUserId:user.id,action:'USER_ADDED_'+user.role});
      return {status:201,user:view(user)};
    });
    res.status(result.status).json(result.user ? {user:result.user} : {error:result.error});
  });
  router.patch('/users/:id', async (req, res) => {
    const id = z.uuid().safeParse(req.params.id);
    const input = change.safeParse(req.body);
    if (!id.success || !input.success) { res.status(400).json({error:'invalid_input'}); return; }
    const actorId = (req.user as HumanPrincipal).id;
    const result = await db.transaction(async tx => {
      await tx.query(tx.raw.sql`SELECT pg_advisory_xact_lock(5892, 6245)::text AS locked`.returnsRow({locked:'pg/text@1'}).build());
      const users = tx.orm.public.User;
      const actor = await users.where({id:actorId}).first();
      if (!actor?.active || actor.role !== 'SYSTEM_ADMIN' || !actor.googleSubject) return {status:403,error:'forbidden'};
      const target = await users.where({id:id.data}).first();
      if (!target) return {status:404,error:'not_found'};
      const nextRole = input.data.role ?? target.role;
      const nextActive = input.data.active ?? target.active;
      // An invitation alone cannot recover administration. Preserve a bound active admin.
      if (target.active && target.role === 'SYSTEM_ADMIN' && target.googleSubject &&
          (!nextActive || nextRole !== 'SYSTEM_ADMIN')) {
        const admins = await users.where({active:true,role:'SYSTEM_ADMIN'}).select('id','googleSubject').all();
        if (!admins.some(a => a.id !== target.id && a.googleSubject)) return {status:409,error:'last_admin'};
      }
      if (nextRole === target.role && nextActive === target.active) return {status:200,user:view(target)};
      const user = await users.where({id:target.id}).updateFirst({role:nextRole,active:nextActive});
      if (!user) throw new Error('Staff account changed unexpectedly');
      const audit = tx.orm.public.SecurityAudit;
      if (nextRole !== target.role) await audit.create({actorId,targetUserId:target.id,
        action:'USER_ROLE_'+target.role+'_TO_'+nextRole});
      if (nextActive !== target.active) {
        await audit.create({actorId,targetUserId:target.id,action:nextActive?'USER_REACTIVATED':'USER_DEACTIVATED'});
        // The session store owns JSON structure. Parameterized SQL avoids reading session secrets.
        await tx.execute(tx.raw.sql`DELETE FROM human_sessions WHERE sess->'passport'->>'user' = ${target.id}`.affectedCount().build());
      }
      return {status:200,user:view(user)};
    });
    res.status(result.status).json(result.user ? {user:result.user} : {error:result.error});
  });
  return router;
}
