import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import express from 'express';
import { Pool } from 'pg';
import { createAttendanceReports } from '../apps/server/dist/attendance-reports.js';
import { createIntegrationReports } from '../apps/server/dist/integration-reports.js';
import { createDatabase } from '../apps/server/dist/database.js';

test('attendance totals use inclusive Central meeting days and exact credit without counting pending or dismissed sessions',async()=>{
  assert.ok(process.env.DATABASE_URL,'Set DATABASE_URL to a disposable test database');
  const db=createDatabase(process.env.DATABASE_URL);
  const cleanup=new Pool({connectionString:process.env.DATABASE_URL});
  const {Student,User,AttendanceSession,AttendanceReview}=db.orm.public;
  const clock=()=>new Date('2026-12-20T05:59:59.999Z'); // Still Dec 19 in Central time
  let server,actor;
  const students=[];
  const student=async(firstName,active=true,preferredName=null)=>{
    const row=await Student.create({
      firstName,lastName:firstName?'Report Fixture':null,active,preferredName,
      externalId:BigInt('0x'+randomUUID().replaceAll('-','')).toString(),
    });
    students.push(row);
    return row;
  };
  const closed=(studentId,meetingDay,at,ms)=>{
    const checkInAt=new Date(at);
    return AttendanceSession.create({studentId,meetingDay,checkInAt,
      checkOutAt:new Date(checkInAt.getTime()+ms),creditedMs:BigInt(ms)});
  };
  const open=(studentId,meetingDay,at)=>
    AttendanceSession.create({studentId,meetingDay,checkInAt:new Date(at),openSlot:'open'});
  try {
    actor=await User.create({email:randomUUID()+'@example.test',role:'SYSTEM_ADMIN'});
    const [sage,robin,newStudent,provisional]=await Promise.all([student('Sage'),student('Robin',false),student('Avery',true,'Ari'),student(null)]);
    await closed(sage.id,'2026-12-15','2026-12-15T21:00:00.000Z',9_000_000);
    // Already Dec 17 in UTC, still the Central Dec 16 meeting.
    await closed(sage.id,'2026-12-16','2026-12-17T05:58:30.000Z',12_345);
    await closed(sage.id,'2026-12-16','2026-12-17T05:59:30.000Z',23_456);
    const approved=await open(sage.id,'2026-12-17','2026-12-17T21:00:00.000Z');
    await AttendanceReview.create({sessionId:approved.id,actorId:actor.id,kind:'individual',hours:2});
    await open(sage.id,'2026-12-18','2026-12-18T21:00:00.000Z'); // missed
    await open(sage.id,'2026-12-19','2026-12-19T21:00:00.000Z'); // active today, not missed
    await closed(robin.id,'2026-12-18','2026-12-18T21:00:00.000Z',46_789);
    const stray=await open(robin.id,'2026-12-19','2026-12-19T22:00:00.000Z');
    await AttendanceReview.create({sessionId:stray.id,actorId:actor.id,kind:'stray_scan',hours:0});

    const app=express();
    app.use((req,_res,next)=>{
      if(req.headers['x-test-role'])req.user={role:req.headers['x-test-role']};
      next();
    });
    app.use('/reports',createAttendanceReports(db,clock));
    app.use('/integration',createIntegrationReports(db,(req,res,next)=>{
      if(req.headers['x-test-reader']!=='allowed'){res.sendStatus(401);return;}
      next();
    },clock));
    server=app.listen(0,'127.0.0.1');
    await once(server,'listening');
    const base='http://127.0.0.1:'+server.address().port+'/reports';
    const query='?from=2026-12-16&to=2026-12-19';
    const get=(suffix,role='MENTOR')=>fetch(base+suffix,{headers:{'x-test-role':role}});
    assert.equal((await fetch(base+query)).status,401);
    assert.equal((await get(query,'OTHER')).status,403);
    for(const bad of ['', '?from=2026-02-30&to=2026-03-02', '?from=2026-12-20&to=2026-12-19',query+'&page=-1',query+'&page=1&page=1']){
      assert.equal((await get(bad)).status,400,bad);
    }
    const result=await get(query);
    assert.equal(result.status,200,await result.clone().text());
    assert.equal(result.headers.get('cache-control'),'no-store');
    const {students:rows}=await result.json();
    const forStudent=(id)=>rows.find(row=>row.id===id);
    assert.deepEqual(forStudent(sage.id),{id:sage.id,studentName:'Sage Report Fixture',
      completedMs:35_801,approvedMs:7_200_000,pendingCount:1,totalMs:7_235_801,meetingCount:4,sessionCount:5});
    assert.deepEqual(forStudent(robin.id),{id:robin.id,studentName:'Robin Report Fixture',
      completedMs:46_789,approvedMs:0,pendingCount:0,totalMs:46_789,meetingCount:1,sessionCount:1});
    assert.deepEqual(forStudent(newStudent.id),{id:newStudent.id,studentName:'Ari Report Fixture',
      completedMs:0,approvedMs:0,pendingCount:0,totalMs:0,meetingCount:0,sessionCount:0});
    assert.equal(forStudent(provisional.id).studentName,'ID '+provisional.externalId);
    const integration=base.replace(/\/reports$/,'/integration/hours');
    assert.equal((await fetch(integration+query)).status,401);
    const feed=await fetch(integration+query,{headers:{'x-test-reader':'allowed'}});
    assert.equal(feed.status,200);
    assert.equal(feed.headers.get('cache-control'),'no-store');
    const published=await feed.json();
    assert.equal(published.from,'2026-12-16');
    assert.equal(published.to,'2026-12-19');
    assert.equal(published.page,1);
    assert.ok(!JSON.stringify(published).includes(provisional.externalId));
    assert.deepEqual(published.rows,rows.map(({id,studentName,...totals})=>{
      assert.ok(studentName);
      return {studentKey:id,...totals};
    }));
    const onlyLastDay=await get('?from=2026-12-19&to=2026-12-19','SYSTEM_ADMIN');
    assert.equal(onlyLastDay.status,200);
    const lastRows=(await onlyLastDay.json()).students;
    assert.ok(!lastRows.some(row=>row.id===robin.id));
    assert.equal(lastRows.find(row=>row.id===sage.id).totalMs,0);
    assert.equal(lastRows.find(row=>row.id===sage.id).pendingCount,0);

    // Export is authorized, requires a range, and includes more than a single page.
    assert.equal((await fetch(base+'/export'+query)).status,401);
    assert.equal((await get('/export'+query,'OTHER')).status,403);
    for(const bad of ['', '?from=2026-02-30&to=2026-03-02', '?from=2026-12-20&to=2026-12-19',query+'&page=1']){
      assert.equal((await get('/export'+bad)).status,400,bad);
    }
    for(let i=0;i<27;i++)await student('Export '+String(i).padStart(2,'0'));
    for(const name of ['=1+1','＝Sample','＋Sample','－Sample','＠Sample',"'Sample"])await student(name);
    await student('Comma, "Quote"');
    const csv=await get('/export'+query);
    assert.equal(csv.status,200,await csv.clone().text());
    assert.equal(csv.headers.get('cache-control'),'no-store');
    assert.match(csv.headers.get('content-type'),/^text\/csv/);
    assert.equal(csv.headers.get('content-disposition'),'attachment; filename="stark-hours-2026-12-16-to-2026-12-19.csv"');
    const body=await csv.text();
    assert.ok(body.startsWith('Student,Hours,Approved,Total,Pending checkouts,Meetings,Sessions\r\n'));
    assert.ok(body.includes('"Sage Report Fixture",0.01,2.00,2.01,1,4,5'));
    assert.ok(body.includes('"Ari Report Fixture",0.00,0.00,0.00,0,0,0'));
    for(const name of ['=1+1','＝Sample','＋Sample','－Sample','＠Sample',"'Sample"])
      assert.ok(body.includes(`"'${name} Report Fixture",0.00,0.00,0.00,0,0,0`));
    assert.ok(body.includes('"Comma, ""Quote"" Report Fixture",0.00,0.00,0.00,0,0,0'));
    for(let i=0;i<27;i++)assert.ok(body.includes('"Export '+String(i).padStart(2,'0')+' Report Fixture"'));
    assert.ok(!body.includes(sage.id));
    assert.ok(!body.includes(sage.externalId));
  } finally {
    if(server)await new Promise(resolve=>server.close(resolve));
    if(actor)await cleanup.query('DELETE FROM attendance_reviews WHERE actor_id=$1',[actor.id]);
    for(const row of students){
      await cleanup.query('DELETE FROM attendance_sessions WHERE student_id=$1',[row.id]);
      await cleanup.query('DELETE FROM students WHERE id=$1',[row.id]);
    }
    if(actor)await cleanup.query('DELETE FROM users WHERE id=$1',[actor.id]);
    await cleanup.end();
    await db.close();
  }
});
