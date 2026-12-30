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

test('kiosk scans sent to review are listed read-only for 14 days with their reason and that day\'s attendance', async () => {
  assert.ok(process.env.DATABASE_URL, 'Set DATABASE_URL to a disposable test database');
  const db=createDatabase(process.env.DATABASE_URL);
  const cleanup=new Pool({connectionString:process.env.DATABASE_URL});
  const {User,Student,StudentAudit,AttendanceSession,AttendanceReview,AttendanceRequest,KioskDevice,KioskActivation}=db.orm.public;
  // A future window keeps other tests' requests out of the count.
  const now=new Date('2031-01-15T18:00:00.000Z');
  const at=(day,time)=>new Date(`2031-01-${day}T${time}:00.000Z`);
  const requestIds=[];
  let actor,device,activation,named,dismissedStudent,replacement,recovered,server;
  const unknownId=String(BigInt('0x'+randomUUID().replaceAll('-','')));
  try {
    actor=await User.create({email:randomUUID()+'@example.test',displayName:'Sample Mentor',googleSubject:randomUUID(),role:'MENTOR'});
    device=await KioskDevice.create({label:'Synthetic main kiosk',credentialHash:randomUUID().replaceAll('-',''),registeredById:actor.id});
    activation=await KioskActivation.create({deviceId:device.id,openSlot:null,openedAt:at('10','17:00'),openedById:actor.id,closedAt:at('14','23:00'),closedById:actor.id,closeReason:'maintenance'});
    named=await Student.create({externalId:String(BigInt('0x'+randomUUID().replaceAll('-',''))),firstName:'Sage',lastName:'Example'});
    await AttendanceSession.create({studentId:named.id,meetingDay:'2031-01-14',checkInAt:at('14','22:00'),checkOutAt:at('14','23:30'),creditedMs:5_400_000n});
    const request=async(externalId,capturedAt,receivedAt,outcome,reviewReason=null)=>{
      const id=randomUUID();requestIds.push(id);
      await AttendanceRequest.create({id,deviceId:device.id,activationId:activation.id,externalId,capturedAt,receivedAt,outcome,reviewReason,
        detailsPending:outcome==='checked_in'?false:null});
      return id;
    };
    const stale=await request(named.externalId,at('14','23:50'),at('15','00:10'),'review_required','scan_time');
    const closed=await request(unknownId,at('14','23:55'),at('15','01:00'),'review_required','activation_closed');
    const dismissedId=String(BigInt('0x'+randomUUID().replaceAll('-','')));
    dismissedStudent=await Student.create({externalId:dismissedId,firstName:'Dismissed',lastName:'Sample'});
    const dismissed=await AttendanceSession.create({studentId:dismissedStudent.id,meetingDay:'2031-01-14',checkInAt:at('14','22:00'),openSlot:'open'});
    await AttendanceReview.create({sessionId:dismissed.id,actorId:actor.id,kind:'stray_scan',hours:0});
    const stray=await request(dismissedId,at('14','23:40'),at('15','00:20'),'review_required','scan_time');
    const reassignedId=String(BigInt('0x'+randomUUID().replaceAll('-','')));
    replacement=await Student.create({externalId:reassignedId,firstName:'Replacement',lastName:'Sample'});
    await StudentAudit.create({studentId:replacement.id,actorId:actor.id,action:'UPDATED',occurredAt:at('15','00:00'),
      before:{externalId:String(BigInt('0x'+randomUUID().replaceAll('-','')))},after:{externalId:reassignedId}});
    await AttendanceSession.create({studentId:replacement.id,meetingDay:'2031-01-14',checkInAt:at('14','22:00'),openSlot:'open'});
    const reassigned=await request(reassignedId,at('14','23:50'),at('15','00:30'),'review_required','state_changed');
    const retired=await request(reassignedId,at('15','00:01'),at('15','00:15'),'review_required','id_retired');
    // A later successful check-in creates the first provisional student for
    // the same ID. A creation audit is not an ID reassignment.
    const recoveredId=String(BigInt('0x'+randomUUID().replaceAll('-','')));
    const recoveredScan=await request(recoveredId,at('14','23:40'),at('14','23:42'),'review_required','scan_time');
    recovered=await Student.create({externalId:recoveredId,createdAt:at('14','23:43'),updatedAt:at('14','23:43')});
    await AttendanceSession.create({studentId:recovered.id,meetingDay:'2031-01-14',checkInAt:at('14','23:43'),openSlot:'open'});
    await StudentAudit.create({studentId:recovered.id,actorId:actor.id,action:'CREATED',occurredAt:at('14','23:45'),
      before:null,after:{externalId:recoveredId}});


    await request(named.externalId,at('14','22:01'),at('14','22:01'),'duplicate_scan');
    await request(named.externalId,at('01','12:00'),at('01','12:00'),'review_required','scan_time'); // Older than 14 days.
    const app=express();
    let role='MENTOR';
    app.use((req,_res,next)=>{req.user={id:actor.id,email:actor.email,displayName:actor.displayName,role};next();});
    app.use('/reviews',createAttendanceReviews(db,'https://stark.example.test',()=>now));
    server=app.listen(0,'127.0.0.1');
    await once(server,'listening');
    const base='http://127.0.0.1:'+server.address().port+'/reviews';
    const response=await fetch(base+'/scans');
    assert.equal(response.status,200);
    const list=await response.json();
    assert.equal(list.total,6);
    assert.equal(list.windowDays,14);
    assert.equal(list.hasMore,false);
    assert.deepEqual(list.scans.map(scan=>scan.id),[closed,reassigned,stray,retired,stale,recoveredScan]);
    assert.deepEqual(list.scans[4],{id:stale,reason:'scan_time',kiosk:'Synthetic main kiosk',
      capturedAt:at('14','23:50').toISOString(),receivedAt:at('15','00:10').toISOString(),
      attendedThatDay:true,studentName:'Sage Example'});
    // An ID with no roster record is shown to mentors in full, like other Pending rows.
    assert.equal(list.scans[0].studentName,'ID '+unknownId);
    assert.equal(list.scans[0].attendedThatDay,false);
    assert.equal(list.scans[1].studentName,'ID '+reassignedId);
    assert.equal(list.scans[1].attendedThatDay,null);
    assert.equal(list.scans[2].studentName,'Dismissed Sample');
    assert.equal(list.scans[2].attendedThatDay,false);
    assert.equal(list.scans[3].studentName,'ID '+reassignedId);
    assert.equal(list.scans[3].attendedThatDay,null);
    assert.equal(list.scans[5].studentName,'ID '+recoveredId);
    assert.equal(list.scans[5].attendedThatDay,true);
    assert.equal((await fetch(base+'/scans?page=0')).status,400);
    // Read-only: no write route exists, and the permission check still applies.
    assert.equal((await fetch(base+'/scans',{method:'POST',headers:{origin:'https://stark.example.test'}})).status,404);
    role='NONE';
    assert.equal((await fetch(base+'/scans')).status,403);
  } finally {
    if(server) await new Promise(resolve=>server.close(resolve));
    if(requestIds.length) await cleanup.query('DELETE FROM attendance_requests WHERE id=ANY($1::uuid[])',[requestIds]);
    for(const student of [named,dismissedStudent,replacement,recovered].filter(Boolean)){
      await cleanup.query('DELETE FROM attendance_reviews WHERE session_id IN (SELECT id FROM attendance_sessions WHERE student_id=$1)',[student.id]);
      await cleanup.query('DELETE FROM attendance_sessions WHERE student_id=$1',[student.id]);
      await cleanup.query('DELETE FROM student_audit WHERE student_id=$1',[student.id]);
      await cleanup.query('DELETE FROM students WHERE id=$1',[student.id]);
    }
    if(activation) await cleanup.query('DELETE FROM kiosk_activations WHERE id=$1',[activation.id]);
    if(device) await cleanup.query('DELETE FROM kiosk_devices WHERE id=$1',[device.id]);
    if(actor) await cleanup.query('DELETE FROM users WHERE id=$1',[actor.id]);
    await cleanup.end();
    await db.close();
  }
});
