import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import express from 'express';
import { Pool } from 'pg';
import { createAttendanceReviews } from '../apps/server/dist/attendance-reviews.js';
import { createDatabase } from '../apps/server/dist/database.js';

test('reviews show earlier checkout, audit decisions and reject racing or partial approvals', async () => {
  assert.ok(process.env.DATABASE_URL, 'Set DATABASE_URL to a disposable test database');
  const db=createDatabase(process.env.DATABASE_URL);
  const cleanup=new Pool({connectionString:process.env.DATABASE_URL});
  const {User,Student,AttendanceSession,AttendanceReview}=db.orm.public;
  const now=new Date('2026-12-20T06:00:00.000Z'); // Central midnight
  const origin='https://stark.example.test';
  const students=[];
  let actor,server;
  const timestamp=time=>new Date(`2026-12-19T${time}:00.000Z`);
  try {
    actor=await User.create({email:randomUUID()+'@example.test',displayName:'Sample Mentor',googleSubject:randomUUID(),role:'MENTOR'});
    for(const name of ['Sage','Robin','Avery','Jamie']){
      const externalId=String(BigInt('0x'+randomUUID().replaceAll('-','')));
      students.push(await Student.create({externalId,firstName:name==='Jamie'?null:name,lastName:name==='Jamie'?null:'Example',preferredName:name==='Sage'?'Sam':null}));
    }
    const [sage,robin,avery,jamie]=students;
    const make=(studentId,checkInAt,meetingDay='2026-12-19')=>AttendanceSession.create({studentId,meetingDay,checkInAt,openSlot:'open'});
    const previous=await AttendanceSession.create({studentId:sage.id,meetingDay:'2026-12-19',checkInAt:timestamp('21:00'),
      checkOutAt:timestamp('23:42'),creditedMs:9_720_000n});
    const stray=await make(sage.id,timestamp('23:44'));
    const one=await make(robin.id,timestamp('22:21'));
    const two=await make(avery.id,timestamp('22:25'));
    const individual=await make(jamie.id,timestamp('22:32'));
    const current=await make(sage.id,now,'2026-12-20');
    const app=express();
    app.use((req,_res,next)=>{req.user={id:actor.id,email:actor.email,displayName:actor.displayName,role:'MENTOR'};next();});
    app.use('/reviews',createAttendanceReviews(db,origin,()=>now));
    server=app.listen(0,'127.0.0.1');
    await once(server,'listening');
    const base='http://127.0.0.1:'+server.address().port+'/reviews';
    const get=path=>fetch(base+path).then(r=>r.json());
    const post=(sessionIds,hours,kind)=>fetch(base,{method:'POST',headers:{origin,'content-type':'application/json'},
      body:JSON.stringify({sessionIds,hours,kind})});
    const pending=await get('?state=pending');
    assert.deepEqual(pending.reviews.find(x=>x.id===stray.id),{
      id:stray.id,studentId:sage.id,studentName:'Sam Example',meetingDay:'2026-12-19',checkInAt:timestamp('23:44').toISOString(),
      earlier:[{checkInAt:timestamp('21:00').toISOString(),checkOutAt:timestamp('23:42').toISOString()}],decision:null,
    });
    assert.equal(pending.reviews.find(x=>x.id===individual.id).studentName,'ID '+jamie.externalId);
    assert.ok(!pending.reviews.some(x=>x.id===current.id||x.id===previous.id));
    const {count}=await get('/count');
    assert.ok(count>=4);
    assert.equal((await post([one.id,one.id],1,'bulk')).status,400);
    assert.equal((await post([one.id],0,'individual')).status,400);
    assert.equal((await post([one.id,current.id],1,'bulk')).status,409);
    assert.equal(await AttendanceReview.where({sessionId:one.id}).first(),null);

    const race=await Promise.all([post([stray.id],0,'stray_scan'),post([stray.id],0,'stray_scan')]);
    assert.deepEqual(race.map(x=>x.status).sort(),[200,409]);
    assert.equal((await post([one.id,two.id],1,'bulk')).status,200);
    assert.equal((await post([individual.id],3,'individual')).status,200);
    const approved=await AttendanceReview.where({sessionId:one.id}).first();
    assert.equal(approved.batchId,(await AttendanceReview.where({sessionId:two.id}).first()).batchId);
    const resolved=await get('?state=resolved');
    assert.deepEqual(resolved.reviews.find(x=>x.id===stray.id).decision,{
      hours:0,kind:'stray_scan',reviewedAt:now.toISOString(),actor:'Sample Mentor',
    });
    assert.equal(resolved.reviews.find(x=>x.id===individual.id).decision.hours,3);
    assert.equal((await get('/count')).count,count-4);
    const original=await AttendanceSession.where({id:stray.id}).first();
    assert.equal(original.checkOutAt,null);
    assert.equal(original.checkInAt.toISOString(),timestamp('23:44').toISOString());
    assert.equal(original.creditedMs,0n);
    // The maximum supported batch must remain atomic, including a stale
    // selection mixed with otherwise eligible rows.
    const largeBatch=Array.from({length:100},()=>randomUUID());
    await cleanup.query(`INSERT INTO attendance_sessions(id,student_id,meeting_day,check_in_at,open_slot)
      SELECT id,$1::uuid,day::date::text,day,'open'
      FROM unnest($2::uuid[]) WITH ORDINALITY AS ids(id,n)
      CROSS JOIN LATERAL (SELECT '2026-12-18'::date - n::int AS day) d`,[sage.id,largeBatch]);
    assert.equal((await post([...largeBatch.slice(0,99),randomUUID()],1,'bulk')).status,409);
    assert.equal((await cleanup.query('SELECT count(*)::int AS n FROM attendance_reviews WHERE session_id=ANY($1::uuid[])',[largeBatch])).rows[0].n,0);
    assert.equal((await post(largeBatch,2,'bulk')).status,200);
    const {rows:[batch]}=await cleanup.query(`SELECT count(*)::int AS n,count(DISTINCT batch_id)::int AS batches,
      bool_and(hours=2 AND kind='bulk' AND actor_id=$2::uuid AND reviewed_at=$3::timestamptz) AS valid
      FROM attendance_reviews WHERE session_id=ANY($1::uuid[])`,[largeBatch,actor.id,now]);
    assert.deepEqual(batch,{n:100,batches:1,valid:true});
    assert.equal((await post(largeBatch,2,'bulk')).status,409);
    await User.where({id:actor.id}).updateFirst({active:false});
    assert.equal((await post([individual.id],1,'individual')).status,403);
  } finally {
    if(server) await new Promise(resolve=>server.close(resolve));
    if(actor) await cleanup.query('DELETE FROM attendance_reviews WHERE actor_id=$1',[actor.id]);
    for(const student of students){
      await cleanup.query('DELETE FROM attendance_sessions WHERE student_id=$1',[student.id]);
      await cleanup.query('DELETE FROM students WHERE id=$1',[student.id]);
    }
    if(actor) await cleanup.query('DELETE FROM users WHERE id=$1',[actor.id]);
    await cleanup.end();
    await db.close();
  }
});
