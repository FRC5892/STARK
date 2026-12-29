import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import test from 'node:test';
import {Pool} from 'pg';
import {createDatabase} from '../apps/server/dist/database.js';
import {activateLiveSeason,pauseLiveSync,resumeLiveSync,runLiveSync,scheduledSyncDue} from '../apps/server/dist/sheets-live-job.js';

test('daily trigger catches up once and bounds retries without a process timer',()=>{
  const now=new Date('2027-01-02T07:30:00Z');
  assert.equal(scheduledSyncDue(new Date('2027-01-02T07:00:00Z'),null,null),false);
  assert.equal(scheduledSyncDue(now,null,null),true);
  assert.equal(scheduledSyncDue(now,null,new Date('2027-01-02T06:05:00Z')),false);
  const run={state:'failed',attempt:1,queuedAt:new Date('2027-01-02T07:29:00Z'),finishedAt:new Date('2027-01-02T07:29:59Z'),errorCode:'google_unavailable'};
  assert.equal(scheduledSyncDue(now,run,null),false);
  assert.equal(scheduledSyncDue(new Date('2027-01-02T07:31:00Z'),run,null),true);
  assert.equal(scheduledSyncDue(now,{...run,attempt:4},null),false);
  assert.equal(scheduledSyncDue(new Date('2027-01-03T07:30:00Z'),{...run,attempt:4},null),true);
  assert.equal(scheduledSyncDue(new Date('2027-01-03T07:30:00Z'),{...run,attempt:4,errorCode:'write_unconfirmed'},null),false);
  assert.equal(scheduledSyncDue(now,{...run,errorCode:'audience_mismatch'},null),false);
});

test('authorized live job fences concurrent writes, recovers old markers without re-export, and rolls over',{timeout:30_000},async()=>{
  assert.ok(process.env.DATABASE_URL,'Set DATABASE_URL to a disposable test database');
  const db=createDatabase(process.env.DATABASE_URL),cleanup=new Pool({connectionString:process.env.DATABASE_URL});
  const {User,SheetSyncConnection,SheetSyncSeason,SheetSyncRun,Student,AttendanceSession}=db.orm.public;
  let actor,mentor,connection,student;
  let now=new Date('2027-01-02T07:30:00Z');
  const clock=()=>now;
  const verified=async()=> 'audience_verified';
  const denied=async()=> 'audience_mismatch';
  const calls=[];
  let outcome='write_unconfirmed',hold;
  const publisher=async(_cred,target,snapshot,approved,verifyOnly,report)=>{
    calls.push({target,snapshot,approved,verifyOnly,report});
    if(hold)await hold;
    return outcome;
  };
  try{
    actor=await User.create({role:'SYSTEM_ADMIN',email:randomUUID()+'@example.test',googleSubject:randomUUID()});
    mentor=await User.create({role:'MENTOR',email:randomUUID()+'@example.test',googleSubject:randomUUID()});
    connection=await SheetSyncConnection.create({workbookId:'fixture_'+randomUUID().replaceAll('-',''),createdById:actor.id,updatedById:actor.id});
    const approval={workbookId:connection.workbookId,ownerEmail:'school-owner@example.test',members:[]};
    const draft=await SheetSyncSeason.create({connectionId:connection.id,label:'2027',fromDay:'2027-01-01',toDay:'2027-06-01',slot:'draft'});
    assert.equal((await runLiveSync(db,{kind:'scheduled'},undefined,publisher,clock)).result,'paused');
    assert.equal((await activateLiveSeason(db,mentor.id,draft.revision,approval,false,undefined,verified)).status,403);
    assert.equal((await activateLiveSeason(db,actor.id,draft.revision,approval,false,undefined,denied)).error,'audience_mismatch');
    assert.equal((await SheetSyncConnection.where({id:connection.id}).first()).enabled,false);
    assert.equal((await activateLiveSeason(db,actor.id,draft.revision,approval,false,undefined,verified)).status,200);
    let active=await SheetSyncSeason.where({slot:'active'}).first();
    assert.equal(active.id,draft.id);
    const current=()=>SheetSyncConnection.where({id:connection.id}).first();
    const manual=async()=>runLiveSync(db,{kind:'manual',actorId:actor.id,expectedRevision:(await current()).revision},undefined,publisher,clock);
    assert.equal((await runLiveSync(db,{kind:'manual',actorId:mentor.id,expectedRevision:(await current()).revision},undefined,publisher,clock)).status,403);
    student=await Student.create({externalId:'00'+BigInt('0x'+randomUUID().replaceAll('-','')).toString(),firstName:'Synthetic',lastName:'Sheets'});
    const session=await AttendanceSession.create({studentId:student.id,meetingDay:'2027-01-01',checkInAt:new Date('2027-01-01T18:00:00Z'),checkOutAt:new Date('2027-01-01T19:00:00Z'),creditedMs:3600000n});
    assert.equal((await manual()).result,'write_unconfirmed');
    assert.equal(calls[0].snapshot.daily.find(row=>row.studentId===student.externalId).totalMs,3600000);
    assert.equal((await SheetSyncSeason.where({id:active.id}).first()).snapshotMarker,null);
    assert.equal((await pauseLiveSync(db,actor.id,(await current()).revision)).error,'sync_in_progress');
    // STARK changes after a lost response. Recovery must still request readback
    // of the original durable marker, not recompute or resend new data.
    await AttendanceSession.where({id:session.id}).updateFirst({checkOutAt:new Date('2027-01-01T20:00:00Z'),creditedMs:7200000n});
    now=new Date(now.getTime()+1000);outcome='published';
    assert.equal((await manual()).result,'published');
    assert.equal(calls[1].verifyOnly,true);assert.equal(calls[1].snapshot,null);
    assert.equal(calls[1].target.marker,calls[0].target.marker);
    assert.equal((await SheetSyncSeason.where({id:active.id}).first()).snapshotMarker,calls[0].target.marker);
    assert.equal((await runLiveSync(db,{kind:'scheduled'},undefined,publisher,clock)).result,'not_due');
    let release,entered;
    hold=new Promise(resolve=>{release=resolve;});
    const pending=new Promise(resolve=>{entered=resolve;});
    const blocking=async(...args)=>{entered();return publisher(...args);};
    const inflight=runLiveSync(db,{kind:'manual',actorId:actor.id,expectedRevision:(await current()).revision},undefined,blocking,clock);
    await Promise.race([pending,inflight.then(result=>assert.fail('Claim did not reach publisher: '+JSON.stringify(result)))]);
    assert.equal((await manual()).error,'sync_in_progress');
    release();hold=undefined;
    assert.equal((await inflight).result,'published');
    assert.equal(calls[2].snapshot.daily.find(row=>row.studentId===student.externalId).totalMs,7200000);
    assert.equal(calls[2].target.previousMarker,calls[0].target.marker);
    assert.equal((await pauseLiveSync(db,actor.id,(await current()).revision)).status,200);
    assert.equal((await manual()).result,'paused');
    assert.equal((await resumeLiveSync(db,actor.id,(await current()).revision,approval,undefined,verified)).status,200);
    const following=await SheetSyncSeason.create({connectionId:connection.id,label:'2028',fromDay:'2028-01-01',toDay:'2028-06-01',slot:'draft'});
    assert.equal((await activateLiveSeason(db,actor.id,following.revision,approval,false,undefined,verified)).error,'confirm_final_season');
    assert.equal((await activateLiveSeason(db,actor.id,following.revision,approval,true,undefined,verified)).status,200);
    active=await SheetSyncSeason.where({id:draft.id}).first();
    assert.equal(active.state,'frozen');
    assert.equal((await manual()).result,'published');
    const rollover=calls.at(-1);
    assert.deepEqual(rollover.report.plan.seasons.map(s=>[s.label,s.state]),[['2027','Archived'],['2028','Active']]);
    assert.equal(rollover.snapshot.daily.length,0);
    assert.notEqual(rollover.target.rosterTabId,calls[0].target.rosterTabId);
    assert.equal(rollover.report.plan.reportId,calls[0].report.plan.reportId);
    assert.ok((await SheetSyncRun.where({connectionId:connection.id}).all()).every(r=>r.snapshotMarker&&!JSON.stringify(r).includes(student.externalId)));
  } finally {
    if(connection){
      await cleanup.query('DELETE FROM sheet_sync_runs WHERE connection_id=$1',[connection.id]);
      await cleanup.query('DELETE FROM sheet_sync_seasons WHERE connection_id=$1',[connection.id]);
      await cleanup.query('DELETE FROM sheet_sync_connections WHERE id=$1',[connection.id]);
    }
    if(student){await cleanup.query('DELETE FROM attendance_sessions WHERE student_id=$1',[student.id]);await cleanup.query('DELETE FROM students WHERE id=$1',[student.id]);}
    for(const user of [actor,mentor])if(user){await cleanup.query('DELETE FROM data_transfer_audit WHERE actor_id=$1',[user.id]);await cleanup.query('DELETE FROM users WHERE id=$1',[user.id]);}
    await cleanup.end();await db.close();
  }
});
