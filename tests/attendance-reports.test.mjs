import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import express from 'express';
import { Pool } from 'pg';
import {createStudentAdmin} from '../apps/server/dist/student-admin.js';
import { createAttendanceReports } from '../apps/server/dist/attendance-reports.js';
import {loadSeasonalSnapshot} from '../apps/server/dist/sheets-snapshot.js';
import { createDatabase } from '../apps/server/dist/database.js';

const origin='http://localhost:3000';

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
      externalId:'00'+BigInt('0x'+randomUUID().replaceAll('-','')).toString(),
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
    const missed=await open(sage.id,'2026-12-18','2026-12-18T21:00:00.000Z'); // missed
    const todayOpen=await open(sage.id,'2026-12-19','2026-12-19T21:00:00.000Z'); // active today, not missed
    await closed(robin.id,'2026-12-18','2026-12-18T21:00:00.000Z',46_789);
    const stray=await open(robin.id,'2026-12-19','2026-12-19T22:00:00.000Z');
    await AttendanceReview.create({sessionId:stray.id,actorId:actor.id,kind:'stray_scan',hours:0});

    const app=express();
    app.use((req,_res,next)=>{
      if(req.headers['x-test-role'])req.user={id:actor.id,role:req.headers['x-test-role']};
      next();
    });
    app.use('/reports',createAttendanceReports(db,origin,clock));
    app.use('/students',createStudentAdmin(db,origin,clock));
    server=app.listen(0,'127.0.0.1');
    await once(server,'listening');
    const base='http://127.0.0.1:'+server.address().port+'/reports';
    const query='?from=2026-12-16&to=2026-12-19';
    const get=(suffix,role='MENTOR')=>fetch(base+suffix,{headers:{'x-test-role':role}});
    const exportCsv=(suffix,role,requestOrigin=origin)=>fetch(base+'/export'+suffix,{method:'POST',headers:{'x-test-role':role,origin:requestOrigin}});
    assert.equal((await fetch(base+query)).status,401);
    assert.equal((await get(query,'OTHER')).status,403);
    for(const bad of ['', '?from=2026-02-30&to=2026-03-02', '?from=2026-12-20&to=2026-12-19',query+'&page=-1',query+'&page=1&page=1',query+'&sort=bad',query+'&minHours=-1',query+'&maxHours=1e3',query+'&minHours=2&maxHours=1',query+'&minHours=0.001',query+'&search='+('x'.repeat(202)),query+'&maxHours=2&maxHours=3']){
      assert.equal((await get(bad)).status,400,bad);
    }
    const result=await get(query);
    assert.equal(result.status,200,await result.clone().text());
    assert.equal(result.headers.get('cache-control'),'no-store');
    const {students:rows,maxTotalMs}=await result.json();
    assert.equal(maxTotalMs,7_235_801);
    const forStudent=(id)=>rows.find(row=>row.id===id);
    assert.deepEqual(forStudent(sage.id),{id:sage.id,studentName:'Sage Report Fixture',
      completedMs:35_801,approvedMs:7_200_000,pendingCount:1,totalMs:7_235_801,meetingCount:4,sessionCount:5,lastAttendedDay:'2026-12-19'});
    assert.deepEqual(forStudent(robin.id),{id:robin.id,studentName:'Robin Report Fixture',
      completedMs:46_789,approvedMs:0,pendingCount:0,totalMs:46_789,meetingCount:1,sessionCount:1,lastAttendedDay:'2026-12-18'});
    assert.deepEqual(forStudent(newStudent.id),{id:newStudent.id,studentName:'Ari Report Fixture',
      completedMs:0,approvedMs:0,pendingCount:0,totalMs:0,meetingCount:0,sessionCount:0,lastAttendedDay:null});
    assert.equal(forStudent(provisional.id).studentName,'ID '+provisional.externalId);
    assert.equal(forStudent(provisional.id).lastAttendedDay,null);
    // Only the System Admin CSV export carries every full Student ID.
    assert.ok(rows.every(row=>!Object.hasOwn(row,'studentId')));
    // The single student list preserves exact credit and roster identity while
    // applying search, status, bounds and global sort before pagination.
    const rosterUrl='http://127.0.0.1:'+server.address().port+'/students/search';
    const roster=(body,role='MENTOR',requestOrigin=origin)=>fetch(rosterUrl,{method:'POST',headers:{'x-test-role':role,origin:requestOrigin,'content-type':'application/json'},body:JSON.stringify(body)});
    const attendance={from:'2026-12-16',to:'2026-12-19'};
    const rosterFilter={search:'Report Fixture',status:'all',sort:'total-desc',page:1,attendance};
    assert.equal((await roster(rosterFilter,'OTHER')).status,403);
    assert.equal((await roster(rosterFilter,'MENTOR','https://wrong.test')).status,403);
    assert.equal((await roster({...rosterFilter,attendance:{...attendance,minHours:'3',maxHours:'2'}})).status,400);
    const combinedResponse=await roster(rosterFilter);
    assert.equal(combinedResponse.status,200,await combinedResponse.clone().text());
    const combined=await combinedResponse.json();
    assert.equal(combined.maxTotalMs,7_235_801);
    assert.deepEqual(combined.students.map(row=>row.id),[sage.id,robin.id,newStudent.id]);
    const combinedSage=combined.students[0];
    assert.notEqual(combinedSage.externalId,sage.externalId);
    assert.ok(combinedSage.externalId.endsWith(sage.externalId.slice(-4)));
    for(const field of ['completedMs','approvedMs','pendingCount','totalMs','meetingCount','sessionCount','lastAttendedDay'])assert.equal(combinedSage[field],forStudent(sage.id)[field],field);
    assert.equal(combined.students[1].active,false);
    const bounded=await (await roster({...rosterFilter,attendance:{...attendance,minHours:'1'}})).json();
    assert.equal(bounded.matched,1);assert.equal(bounded.students[0].id,sage.id);
    const inactiveRows=await (await roster({...rosterFilter,status:'inactive'})).json();
    assert.deepEqual(inactiveRows.students.map(row=>row.id),[robin.id]);
    const legacy=await (await roster({search:'Report Fixture',status:'all',sort:'name',page:1})).json();
    assert.ok(!('maxTotalMs' in legacy));assert.ok(legacy.students.every(row=>!('totalMs' in row)));

    // Day view answers who attended, not who was on the roster; group
    // multiple sessions per student and Central calendar day.
    const dayPath='/days', dayResult=await get(dayPath+query);
    const calendarPath='/days/calendar?month=2026-12';
    assert.equal((await fetch(base+calendarPath)).status,401);
    assert.equal((await get(calendarPath,'OTHER')).status,403);
    for(const suffix of ['?month=2026-13','?month=0000-01','?month=2026-12&extra=1','?month=2026-12&month=2027-01']){
      assert.equal((await get('/days/calendar'+suffix)).status,400);
    }
    const calendar=await get(calendarPath);
    assert.equal(calendar.headers.get('cache-control'),'no-store');
    assert.deepEqual((await calendar.json()).days.map(row=>row.day),['2026-12-15','2026-12-16','2026-12-17','2026-12-18','2026-12-19']);
    assert.deepEqual((await (await get('/days/calendar?month=2027-01')).json()).days,[]);

    assert.equal((await fetch(base+dayPath+query)).status,401);
    assert.equal((await get(dayPath+query,'OTHER')).status,403);
    assert.equal((await get(dayPath+query+'&search=secret')).status,400);
    assert.equal((await get(dayPath+query+'&sort=bad')).status,400);
    assert.equal((await get(dayPath+'?from=2026-12-20&to=2026-12-19')).status,400);
    assert.equal(dayResult.headers.get('cache-control'),'no-store');
    const {entries:days,hasMore:moreDays}=await dayResult.json();
    assert.equal(moreDays,false);
    assert.deepEqual(days.map(row=>[row.studentId,row.meetingDay,row.totalMs,row.sessionCount,row.status,row.attendeeCount,row.checkedInCount]),[
      [sage.id,'2026-12-19',0,1,'checked_in',1,1],
      [robin.id,'2026-12-18',46789,1,'recorded',2,0],
      [sage.id,'2026-12-18',0,1,'missed_checkout',2,0],
      [sage.id,'2026-12-17',7200000,1,'recorded',1,0],
      [sage.id,'2026-12-16',35801,2,'recorded',1,0],
    ]);
    assert.ok(days.every(row=>!Object.hasOwn(row,'externalId')&&!Object.hasOwn(row,'checkInAt')&&!Object.hasOwn(row,'checkOutAt')));
    assert.deepEqual(days.map(row=>row.maxTotalMs),[0,46789,46789,7200000,35801]);
    const twoAttendees='?from=2026-12-18&to=2026-12-18';
    for(const [sort,expected] of [
      ['name',[robin.id,sage.id]],['name-desc',[sage.id,robin.id]],
      ['hours-asc',[sage.id,robin.id]],['hours-desc',[robin.id,sage.id]],
      ['status-asc',[robin.id,sage.id]],['status-desc',[sage.id,robin.id]],
    ]){
      const sorted=await get(dayPath+twoAttendees+'&sort='+sort);
      assert.equal(sorted.status,200,await sorted.clone().text());
      assert.deepEqual((await sorted.json()).entries.map(row=>row.studentId),expected,sort);
    }

    assert.equal((await (await get(dayPath+'?from=2026-12-20&to=2026-12-20')).json()).entries.length,0);
    const historyPath='/students/'+sage.id+'/history';
    assert.equal((await fetch(base+historyPath+query)).status,401);
    assert.equal((await get(historyPath+query,'OTHER')).status,403);
    assert.equal((await get('/students/not-a-uuid/history'+query)).status,400);
    const history=await get(historyPath+query);
    assert.equal(history.status,200,await history.clone().text());
    assert.equal(history.headers.get('cache-control'),'no-store');
    const {logs,hasMore}=await history.json();
    assert.equal(hasMore,false);
    assert.deepEqual(logs.map(row=>row.status),['checked_in','missed_checkout','approved','completed','completed']);
    assert.equal(logs.reduce((sum,row)=>sum+row.totalMs,0),forStudent(sage.id).totalMs);
    assert.equal(logs.find(row=>row.id===approved.id).checkOutAt,null);
    const robinHistory=await (await get('/students/'+robin.id+'/history'+query)).json();
    assert.deepEqual(robinHistory.logs.map(row=>[row.status,row.totalMs]),[['dismissed',0],['completed',46789]]);
    assert.deepEqual((await (await get('/students/'+newStudent.id+'/history'+query)).json()).logs,[]);
    // The publisher reads the same official credit in one seasonal snapshot,
    // without returning internal student/session IDs or detailed event data.
    const snapshot=await loadSeasonalSnapshot(db,'2026-12-16','2026-12-19');
    const sageKey=snapshot.roster.find(r=>r.studentId===sage.externalId).recordKey;
    const robinKey=snapshot.roster.find(r=>r.studentId===robin.externalId).recordKey;
    assert.match(sageKey,/^[a-f0-9]{32}$/);assert.notEqual(sageKey,robinKey);
    assert.deepEqual(snapshot.roster.find(r=>r.studentId===sage.externalId),{
      studentId:sage.externalId,recordKey:sageKey,firstName:'Sage',lastName:'Report Fixture',preferredName:'',graduationYear:null,active:true});
    assert.deepEqual(snapshot.daily.filter(r=>r.studentId===sage.externalId),[
      {studentId:sage.externalId,recordKey:sageKey,day:'2026-12-16',totalMs:35801},
      {studentId:sage.externalId,recordKey:sageKey,day:'2026-12-17',totalMs:7200000},
      {studentId:sage.externalId,recordKey:sageKey,day:'2026-12-18',totalMs:0},
      {studentId:sage.externalId,recordKey:sageKey,day:'2026-12-19',totalMs:0},
    ]);
    assert.deepEqual(snapshot.daily.filter(r=>r.studentId===robin.externalId),[
      {studentId:robin.externalId,recordKey:robinKey,day:'2026-12-18',totalMs:46789},
    ]);
    for(const row of rows){
      const student=students.find(s=>s.id===row.id);
      assert.equal(snapshot.daily.filter(r=>r.studentId===student.externalId).reduce((sum,r)=>sum+r.totalMs,0),row.totalMs);
    }
    assert.ok(snapshot.roster.some(r=>r.studentId===newStudent.externalId&&r.preferredName==='Ari'));
    assert.ok(snapshot.roster.some(r=>r.studentId===provisional.externalId&&r.firstName===''));
    assert.ok(!JSON.stringify(snapshot).includes(sage.id));
    const filtered=async(suffix)=>{
      const response=await get(query+suffix);
      assert.equal(response.status,200,await response.clone().text());
      return response.json();
    };
    for(const search of ['ari report','avery report','REPORT FIXTURE Avery',newStudent.externalId]){
      const result=await filtered('&search='+encodeURIComponent(search));
      assert.deepEqual(result.students.map(row=>row.id),[newStudent.id],search);
      assert.ok(!JSON.stringify(result).includes(newStudent.externalId));
    }
    assert.deepEqual((await filtered('&search=%25')).students,[]);
    assert.deepEqual((await filtered('&minHours=2&maxHours=2.01')).students.map(row=>row.id),[sage.id]);
    // Compare exact milliseconds, not the rounded 2.01 displayed in the report.
    assert.deepEqual((await filtered('&minHours=2.01')).students,[]);
    assert.deepEqual((await filtered('&maxHours=0')).students.map(row=>row.id),[newStudent.id,provisional.id]);
    assert.deepEqual((await filtered('&sort=participation-desc')).students.slice(0,2).map(row=>row.id),[sage.id,robin.id]);
    assert.deepEqual((await filtered('&sort=name-desc')).students.map(row=>row.id),[sage.id,robin.id,newStudent.id,provisional.id]);
    for(const [criterion,property] of [['recorded','completedMs'],['approved','approvedMs'],['pending','pendingCount']]){
      for(const direction of ['asc','desc']){
        const values=(await filtered('&sort='+criterion+'-'+direction)).students.map(row=>row[property]);
        assert.deepEqual(values,[...values].sort((a,b)=>direction==='asc'?a-b:b-a),criterion+' '+direction);
      }
    }
    assert.deepEqual((await filtered('&sort=date-desc')).students.map(row=>row.id),[sage.id,robin.id,newStudent.id,provisional.id]);
    assert.deepEqual((await filtered('&sort=date-asc')).students.map(row=>row.id),[newStudent.id,provisional.id,robin.id,sage.id]);
    assert.deepEqual((await filtered('&sort=date-desc&maxHours=0')).students.map(row=>row.id),[newStudent.id,provisional.id]);
    const centralDay=(await (await get('?from=2026-12-16&to=2026-12-16&sort=date-desc')).json()).students;
    assert.equal(centralDay[0].id,sage.id);
    assert.equal(centralDay[0].lastAttendedDay,'2026-12-16');
    const onlyLastDay=await get('?from=2026-12-19&to=2026-12-19','SYSTEM_ADMIN');
    assert.equal(onlyLastDay.status,200);
    const lastRows=(await onlyLastDay.json()).students;
    assert.ok(!lastRows.some(row=>row.id===robin.id));
    assert.equal(lastRows.find(row=>row.id===sage.id).totalMs,0);
    assert.equal(lastRows.find(row=>row.id===sage.id).pendingCount,0);
    assert.equal(lastRows.find(row=>row.id===sage.id).lastAttendedDay,'2026-12-19');

    // Export is authorized, requires a range, and includes more than a single page.
    assert.equal((await fetch(base+'/export'+query,{method:'POST',headers:{origin}})).status,401);
    assert.equal((await exportCsv(query,'OTHER')).status,403);
    assert.equal((await exportCsv(query,'MENTOR')).status,403);
    // A cross-site link (GET) or another origin cannot export or write an audit row.
    assert.equal((await get('/export'+query,'SYSTEM_ADMIN')).status,404);
    assert.deepEqual(await (await exportCsv(query,'SYSTEM_ADMIN','https://wrong.example')).json(),{error:'invalid_origin'});
    assert.equal((await fetch(base+'/export'+query,{method:'POST',headers:{'x-test-role':'SYSTEM_ADMIN'}})).status,403);
    assert.equal(await db.orm.public.DataTransferAudit.where({actorId:actor.id,action:'HOURS_CSV_EXPORT'}).first(),null);
    for(const bad of ['', '?from=2026-02-30&to=2026-03-02', '?from=2026-12-20&to=2026-12-19',query+'&page=1',query+'&search=Ari',query+'&sort=total-desc',query+'&minHours=2']){
      assert.equal((await exportCsv(bad,'SYSTEM_ADMIN')).status,400,bad);
    }
    for(let i=0;i<27;i++)await student('Export '+String(i).padStart(2,'0'));
    const page1Roster=await (await roster({...rosterFilter,status:'all',page:1})).json();
    const page2Roster=await (await roster({...rosterFilter,status:'all',page:2})).json();
    assert.equal(page1Roster.students.length,25);assert.equal(page1Roster.hasMore,true);
    assert.equal(page2Roster.maxTotalMs,page1Roster.maxTotalMs);
    assert.equal(page2Roster.maxTotalMs,7_235_801);
    assert.equal(new Set([...page1Roster.students,...page2Roster.students].map(row=>row.id)).size,page1Roster.matched);

    for(const name of ['=1+1','＝Sample','＋Sample','－Sample','＠Sample',"'Sample"])await student(name);
    await student('Comma, "Quote"');
    const csv=await exportCsv(query,'SYSTEM_ADMIN');
    assert.equal(csv.status,200,await csv.clone().text());
    assert.equal(csv.headers.get('cache-control'),'no-store');
    assert.match(csv.headers.get('content-type'),/^text\/csv/);
    assert.equal(csv.headers.get('content-disposition'),'attachment; filename="stark-hours-2026-12-16-to-2026-12-19.csv"');
    const body=await csv.text();
    const transfer=await db.orm.public.DataTransferAudit.where({actorId:actor.id,action:'HOURS_CSV_EXPORT'}).first();
    assert.equal(transfer.fromDay,'2026-12-16');
    assert.equal(transfer.toDay,'2026-12-19');
    assert.equal(transfer.rowCount,students.length);
    assert.ok(body.startsWith('Student,Student ID,Hours,Approved,Total,Pending checkouts,Meetings,Sessions\r\n'));
    // Student ID follows Student as a quoted text cell with its leading zeros, so
    // same-named students can be told apart and matched back to the roster.
    const idOf=firstName=>students.find(s=>s.firstName===firstName).externalId;
    assert.ok(sage.externalId.startsWith('00'));
    assert.ok(body.includes(`"Sage Report Fixture","${sage.externalId}",0.01,2.00,2.01,1,4,5`));
    assert.ok(body.includes(`"Ari Report Fixture","${newStudent.externalId}",0.00,0.00,0.00,0,0,0`));
    assert.ok(body.includes(`"ID ${provisional.externalId}","${provisional.externalId}",`));
    for(const name of ['=1+1','＝Sample','＋Sample','－Sample','＠Sample',"'Sample"])
      assert.ok(body.includes(`"'${name} Report Fixture","${idOf(name)}",0.00,0.00,0.00,0,0,0`));
    assert.ok(body.includes(`"Comma, ""Quote"" Report Fixture","${idOf('Comma, "Quote"')}",0.00,0.00,0.00,0,0,0`));
    for(let i=0;i<27;i++)assert.ok(body.includes('"Export '+String(i).padStart(2,'0')+' Report Fixture"'));
    assert.ok(!body.includes(sage.id));
    // Filtering/sorting must happen before the 25-row page boundary.
    const zed=await student('ZZZ');
    await closed(zed.id,'2026-12-18','2026-12-18T21:00:00.000Z',10_800_000);
    const defaultFirst=await filtered('');
    assert.ok(!defaultFirst.students.some(row=>row.id===zed.id));
    assert.equal(defaultFirst.maxTotalMs,10_800_000);
    const highest=await filtered('&sort=total-desc');
    assert.deepEqual(highest.students.slice(0,3).map(row=>row.id),[zed.id,sage.id,robin.id]);
    assert.equal(highest.hasMore,true);
    const highestNext=await filtered('&sort=total-desc&page=2');
    assert.equal(highestNext.hasMore,false);
    assert.equal(highestNext.maxTotalMs,10_800_000);
    assert.equal((await filtered('&maxHours=2.01')).maxTotalMs,7_235_801);
    assert.equal((await filtered('&maxHours=0')).maxTotalMs,0);
    assert.equal((await filtered('&search=NoSuchStudent')).maxTotalMs,0);
    assert.equal(new Set([...highest.students,...highestNext.students].map(row=>row.id)).size,students.length);
    const lowest=await filtered('&sort=total-asc&page=2');
    assert.equal(lowest.students.at(-1).id,zed.id);
    const newest=await filtered('&sort=date-desc');
    assert.deepEqual(newest.students.slice(0,3).map(row=>row.id),[sage.id,robin.id,zed.id]);
    assert.equal(newest.hasMore,true);
    const newestNext=await filtered('&sort=date-desc&page=2');
    assert.equal(new Set([...newest.students,...newestNext.students].map(row=>row.id)).size,students.length);
    const oldestFirst=await filtered('&sort=date-asc');
    assert.ok(oldestFirst.students.every(row=>row.lastAttendedDay===null));
    const oldestNext=await filtered('&sort=date-asc&page=2');
    assert.deepEqual(oldestNext.students.slice(-3).map(row=>row.id),[robin.id,zed.id,sage.id]);
    const beyondPage=await filtered('&search=ZZZ&minHours=3&maxHours=3&sort=total-desc');
    assert.deepEqual(beyondPage.students.map(row=>row.id),[zed.id]);
    assert.equal(beyondPage.hasMore,false);
    // Approval changes an existing zero-hour row rather than adding a duplicate.
    // A wholly dismissed day disappears; an inactive student with only a
    // dismissed scan or no season attendance is absent from the roster.
    const inactive=await student('Inactive',false);
    const dismissed=await open(inactive.id,'2026-12-18','2026-12-18T22:00:00.000Z');
    await AttendanceReview.create({sessionId:dismissed.id,actorId:actor.id,kind:'stray_scan',hours:0});
    const former=await (await roster({...rosterFilter,search:'Inactive Report Fixture',status:'all'})).json();
    assert.equal(former.students.length,1);assert.equal(former.students[0].id,inactive.id);
    assert.equal(former.students[0].totalMs,0);assert.equal(former.students[0].lastAttendedDay,null);

    await AttendanceReview.create({sessionId:missed.id,actorId:actor.id,kind:'individual',hours:1});
    await AttendanceReview.create({sessionId:todayOpen.id,actorId:actor.id,kind:'stray_scan',hours:0});
    const updated=await loadSeasonalSnapshot(db,'2026-12-16','2026-12-19');
    assert.deepEqual(updated.daily.filter(r=>r.studentId===sage.externalId),[
      {studentId:sage.externalId,recordKey:sageKey,day:'2026-12-16',totalMs:35801},
      {studentId:sage.externalId,recordKey:sageKey,day:'2026-12-17',totalMs:7200000},
      {studentId:sage.externalId,recordKey:sageKey,day:'2026-12-18',totalMs:3600000},
    ]);
    assert.ok(!updated.roster.some(r=>r.studentId===inactive.externalId));
    assert.ok(!updated.daily.some(r=>r.studentId===inactive.externalId));
    const updatedDays=(await (await get(dayPath+query)).json()).entries;
    assert.ok(!updatedDays.some(row=>row.meetingDay==='2026-12-19'||row.studentId===inactive.id));
    assert.ok(!(await (await get(calendarPath)).json()).days.some(row=>row.day==='2026-12-19'));
    const fixedDay=updatedDays.find(row=>row.studentId===sage.id&&row.meetingDay==='2026-12-18');
    assert.equal(fixedDay.totalMs,3600000);assert.equal(fixedDay.status,'recorded');
    // A day may span pages; group counts refer to the entire day, not just
    // the visible rows, and stable IDs/order prevent duplicated attendees.
    const pageStudents=students.filter(row=>row.firstName?.startsWith('Export ')).sort((a,b)=>a.firstName.localeCompare(b.firstName));
    const biggest=pageStudents.at(-1);
    for(const row of pageStudents)await closed(row.id,'2026-12-14','2026-12-14T21:00:00Z',row.id===biggest.id?7200000:3600000);
    await closed(biggest.id,'2026-12-14','2026-12-15T01:00:00Z',3600000);
    const dates='?from=2026-12-14&to=2026-12-14';
    const firstDay=await (await get(dayPath+dates)).json();
    const secondDay=await (await get(dayPath+dates+'&page=2')).json();
    assert.equal(firstDay.entries.length,25);assert.equal(firstDay.hasMore,true);
    assert.equal(secondDay.entries.length,2);assert.equal(secondDay.hasMore,false);
    assert.equal(new Set([...firstDay.entries,...secondDay.entries].map(row=>row.id)).size,27);
    assert.ok([...firstDay.entries,...secondDay.entries].every(row=>row.attendeeCount===27&&row.checkedInCount===0&&row.maxTotalMs===10800000));
    assert.ok(secondDay.entries.some(row=>row.studentId===biggest.id));
    for(const sort of ['hours-desc','sessions-desc']){
      const sorted=(await (await get(dayPath+dates+'&sort='+sort)).json()).entries;
      assert.equal(sorted[0].studentId,biggest.id,sort);
      const second=(await (await get(dayPath+dates+'&sort='+sort+'&page=2')).json()).entries;
      assert.equal(new Set([...sorted,...second].map(row=>row.id)).size,27);
      assert.ok([...sorted,...second].every(row=>row.maxTotalMs===10800000));
    }
    for(const sort of ['hours-asc','sessions-asc']){
      const last=(await (await get(dayPath+dates+'&sort='+sort+'&page=2')).json()).entries;
      assert.equal(last.at(-1).studentId,biggest.id,sort);
    }


  } finally {
    if(server)await new Promise(resolve=>server.close(resolve));
    if(actor)await cleanup.query('DELETE FROM attendance_reviews WHERE actor_id=$1',[actor.id]);
    for(const row of students){
      await cleanup.query('DELETE FROM attendance_sessions WHERE student_id=$1',[row.id]);
      await cleanup.query('DELETE FROM students WHERE id=$1',[row.id]);
    }
    if(actor){await cleanup.query('DELETE FROM data_transfer_audit WHERE actor_id=$1',[actor.id]);await cleanup.query('DELETE FROM users WHERE id=$1',[actor.id]);}
    await cleanup.end();
    await db.close();
  }
});
