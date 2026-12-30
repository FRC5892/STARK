import assert from 'node:assert/strict';
import { randomUUID, randomInt } from 'node:crypto';
import test from 'node:test';
import { Pool } from 'pg';
import { meetingDay, recordBarcode } from '../apps/server/dist/attendance.js';
import { createDatabase } from '../apps/server/dist/database.js';

test('attendance uses the Central calendar through the fall DST transition', () => {
  assert.equal(meetingDay(new Date('2026-11-01T04:59:59.999Z')), '2026-10-31');
  assert.equal(meetingDay(new Date('2026-11-01T05:00:00.000Z')), '2026-11-01');
  assert.equal(meetingDay(new Date('2026-11-01T06:30:00.000Z')), '2026-11-01');
  assert.equal(meetingDay(new Date('2026-11-01T07:30:00.000Z')), '2026-11-01');
});

test('barcode attendance is atomic, device-bound, repeat safe and retains provisional history', async () => {
  assert.ok(process.env.DATABASE_URL, 'Set DATABASE_URL to a disposable test database');
  const db = createDatabase(process.env.DATABASE_URL);
  const cleanup = new Pool({connectionString:process.env.DATABASE_URL});
  const {User,KioskDevice,KioskActivation,Student,StudentAudit,AttendanceSession,AttendanceEvent,AttendanceRequest}=db.orm.public;
  const ids=Array.from({length:5},(_,i)=>'0'+randomInt(10000,99999)+i);
  const [newId,overnightId,inactiveId,renamedId,replacementId]=ids;
  const hashes=[randomUUID(),randomUUID()];
  const base=new Date('2026-12-18T05:58:00.000Z');
  const at=seconds=>new Date(base.getTime()+seconds*1000);
  let owner, active, standby, activation, now=at(0);
  const scan=(externalId, seconds=0, activationId=activation.id)=>({
    externalId,activationId,requestId:randomUUID(),capturedAt:at(seconds).toISOString(),
  });
  const run=(input,hash=hashes[0])=>recordBarcode(db,hash,input,()=>now);
  try {
    owner=await User.create({email:randomUUID()+'@example.test',role:'SYSTEM_ADMIN'});
    active=await KioskDevice.create({label:'Synthetic active',credentialHash:hashes[0],registeredById:owner.id});
    standby=await KioskDevice.create({label:'Synthetic standby',credentialHash:hashes[1],registeredById:owner.id});
    activation=await KioskActivation.create({deviceId:active.id,openSlot:'active',openedAt:at(-10),openedById:owner.id});
    await Student.create({externalId:inactiveId,firstName:'Synthetic',lastName:'Inactive',active:false});
    const first=scan(newId);
    assert.equal((await run(first,'unregistered')).outcome,'not_authenticated');
    assert.equal((await run(first,hashes[1])).outcome,'activation_mismatch');
    assert.equal((await run(scan('abc'))).outcome,'invalid_input');
    assert.equal((await run(scan(inactiveId))).outcome,'inactive_student');

    const outcomes=await Promise.all([run(first),run(first)]);
    assert.deepEqual(outcomes,[
      {outcome:'checked_in',detailsPending:true,occurredAt:now},
      {outcome:'checked_in',detailsPending:true,occurredAt:now},
    ]);
    const unnamed=await Student.where({externalId:newId}).first();
    assert.equal(unnamed.firstName,null);
    assert.equal(unnamed.lastName,null);
    assert.equal((await run({...first,externalId:overnightId})).outcome,'request_mismatch');
    assert.equal((await run(first,hashes[1])).outcome,'request_mismatch');
    const second=await KioskActivation.create({deviceId:standby.id,openSlot:'active',openedAt:at(0),openedById:owner.id});
    now=at(1);
    const duplicate=scan(newId,1,second.id);
    assert.equal((await run(duplicate,hashes[1])).outcome,'duplicate_scan');
    now=at(9);
    const checkout=scan(newId,9,second.id);
    assert.deepEqual(await run(checkout,hashes[1]),{outcome:'checked_out',detailsPending:true,occurredAt:now,creditedTodayMs:9000});
    assert.equal((await run(duplicate,hashes[1])).outcome,'duplicate_scan');
    const sessions=await AttendanceSession.where({studentId:unnamed.id}).all();
    assert.equal(sessions.length,1);
    assert.equal((await AttendanceRequest.where({id:first.requestId}).first()).deviceId,active.id);
    assert.equal((await AttendanceRequest.where({id:checkout.requestId}).first()).deviceId,standby.id);
    assert.equal(sessions[0].creditedMs,9000n);
    assert.equal(sessions[0].openSlot,null);
    assert.equal((await AttendanceEvent.where({sessionId:sessions[0].id}).all()).length,2);
    now=at(15);
    assert.equal((await run(scan(newId,15,second.id),hashes[1])).outcome,'checked_in');
    now=at(22);
    const secondCheckout=scan(newId,22,second.id);
    assert.equal((await run(secondCheckout,hashes[1])).creditedTodayMs,16000);
    assert.equal((await run(checkout,hashes[1])).creditedTodayMs,9000);
    await Student.where({id:unnamed.id}).updateFirst({firstName:'Synthetic',lastName:'Completed'});
    assert.equal((await Student.where({externalId:newId}).first()).id,unnamed.id);
    assert.deepEqual(await run(checkout,hashes[1]),{outcome:'checked_out',detailsPending:true,occurredAt:at(9),studentName:'Synthetic Completed',creditedTodayMs:9000});
    assert.equal((await Student.where({externalId:newId}).all()).length,1);

    // Rotate the school ID while the student is checked in. The new ID
    // toggles the same permanent student/session; the old ID cannot silently
    // create another identity, even on a fresh scan after the rename.
    const rename=await Student.create({externalId:renamedId,firstName:'Synthetic',lastName:'Renamed',createdAt:at(0),updatedAt:at(0)});
    now=at(23);
    const oldCheckin=scan(renamedId,23);
    assert.equal((await run(oldCheckin)).outcome,'checked_in');
    await Student.where({id:rename.id}).updateFirst({externalId:replacementId,updatedAt:at(24)});
    await StudentAudit.create({studentId:rename.id,actorId:owner.id,action:'UPDATED',occurredAt:at(24),before:{externalId:renamedId},after:{externalId:replacementId}});
    now=at(32);
    const beforeEdit=scan(renamedId,23);
    assert.deepEqual(await run(beforeEdit),{outcome:'review_required',reason:'state_changed'});
    const retired=scan(renamedId,32);
    assert.deepEqual(await run(retired),{outcome:'review_required',reason:'id_retired'});
    assert.equal(await Student.where({externalId:renamedId}).first(),null);
    assert.deepEqual(await run(scan(replacementId,32)),{outcome:'checked_out',detailsPending:false,occurredAt:now,studentName:'Synthetic Renamed',creditedTodayMs:9000});
    const originalSessions=await AttendanceSession.where({studentId:rename.id}).all();
    assert.equal(originalSessions.length,1);
    assert.equal(originalSessions[0].creditedMs,9000n);
    // After an authorized explicit roster assignment to another person,
    // the old ID can be used by the new person without moving old hours.
    const successor=await Student.create({externalId:renamedId,firstName:'New',lastName:'Student',createdAt:at(33),updatedAt:at(33)});
    now=at(40);
    assert.equal((await run(scan(renamedId,40))).studentName,'New Student');
    assert.equal((await run(oldCheckin)).studentName,undefined);
    assert.deepEqual(await run(retired),{outcome:'review_required',reason:'id_retired'});
    assert.equal((await AttendanceSession.where({studentId:successor.id}).all()).length,1);
    assert.equal((await AttendanceSession.where({studentId:rename.id}).all())[0].creditedMs,9000n);

    now=at(110);
    assert.equal((await run(scan(overnightId,110))).outcome,'checked_in');
    now=at(122);
    assert.equal((await run(checkout,hashes[1])).creditedTodayMs,undefined);
    assert.deepEqual(await run(scan(overnightId,119)),{outcome:'review_required',reason:'meeting_day_changed'});
    assert.equal((await run(scan(overnightId,122))).outcome,'checked_in');
    const overnight=await Student.where({externalId:overnightId}).first();
    const days=await AttendanceSession.where({studentId:overnight.id}).orderBy(x=>x.meetingDay.asc()).all();
    assert.deepEqual(days.map(s=>[s.meetingDay,s.openSlot,s.creditedMs]),[
      ['2026-12-17','open',0n],['2026-12-18','open',0n],
    ]);
    await assert.rejects(AttendanceSession.create({
      studentId:overnight.id,meetingDay:'2026-12-18',checkInAt:now,openSlot:'open',
    }));

    // Deactivating A wins the lock before a queued scan can read it; B stays active.
    let release, locked;
    const wait=new Promise(resolve=>{release=resolve;});
    const hasLocks=new Promise(resolve=>{locked=resolve;});
    const deactivateDevice=db.transaction(async tx=>{
      for (const lock of [6245,6244]){
        await tx.query(tx.raw.sql`SELECT pg_advisory_xact_lock(5892, ${lock}::int)::text AS locked`.returnsRow({locked:'pg/text@1'}).build());
      }
      const A=tx.orm.public.KioskActivation;
      await A.where({id:activation.id}).updateFirst({openSlot:null,closedAt:now,closedById:owner.id,closeReason:'maintenance'});
      locked();
      await wait;
    });
    await Promise.race([hasLocks,deactivateDevice]);
    const delayed=scan(newId,122);
    const inFlight=run(delayed);
    release();
    await deactivateDevice;
    assert.equal((await KioskActivation.where({id:second.id}).first()).openSlot,'active');
    assert.deepEqual(await inFlight,{outcome:'review_required',reason:'activation_closed'});
    assert.deepEqual(await run(delayed),{outcome:'review_required',reason:'activation_closed'});
    assert.deepEqual(await run(first),outcomes[0]);
    assert.equal((await run({...first,activationId:second.id},hashes[1])).outcome,'request_mismatch');
    assert.equal((await run(scan(overnightId,122,second.id),hashes[1])).outcome,'duplicate_scan');
    now=at(185);
    assert.deepEqual(await run(scan(newId,123,second.id),hashes[1]),{outcome:'review_required',reason:'scan_time'});
    await KioskDevice.where({id:active.id}).updateFirst({revokedAt:now,revokedById:owner.id});
    assert.equal((await run(first)).outcome,'not_authenticated');
    assert.ok(await AttendanceRequest.where({id:delayed.requestId}).first());
    assert.equal(await AttendanceEvent.where({requestId:delayed.requestId}).first(),null);
  } finally {
    try {
      await cleanup.query('DELETE FROM attendance_events WHERE request_id IN (SELECT r.id FROM attendance_requests r JOIN kiosk_devices d ON r.device_id=d.id WHERE d.credential_hash=ANY($1::text[]))',[hashes]);
      await cleanup.query('DELETE FROM attendance_requests WHERE device_id IN (SELECT id FROM kiosk_devices WHERE credential_hash=ANY($1::text[]))',[hashes]);
      await cleanup.query('DELETE FROM attendance_sessions WHERE student_id IN (SELECT id FROM students WHERE external_id=ANY($1::text[]))',[ids]);
      await cleanup.query('DELETE FROM student_audit WHERE actor_id=$1',[owner?.id??null]);
      await cleanup.query('DELETE FROM students WHERE external_id=ANY($1::text[])',[ids]);
      await cleanup.query('DELETE FROM kiosk_activations WHERE device_id IN (SELECT id FROM kiosk_devices WHERE credential_hash=ANY($1::text[]))',[hashes]);
      await cleanup.query('DELETE FROM kiosk_devices WHERE credential_hash=ANY($1::text[])',[hashes]);
      if(owner) await cleanup.query('DELETE FROM users WHERE id=$1',[owner.id]);
    } finally {
      await cleanup.end();
      await db.close();
    }
  }
});

test('checkout names the newest earlier-day check-in still pending review; check-in does not',async()=>{
  assert.ok(process.env.DATABASE_URL,'Use a disposable test database');
  const db=createDatabase(process.env.DATABASE_URL), cleanup=new Pool({connectionString:process.env.DATABASE_URL});
  const {User,KioskDevice,KioskActivation,Student,AttendanceSession,AttendanceReview}=db.orm.public;
  const hash=randomUUID(), externalId='0'+randomInt(10000,99999)+'7';
  const base=new Date('2026-12-23T18:00:00Z'), at=n=>new Date(base.getTime()+n*1000);
  let actor, now=at(0);
  const run=(activation,seconds)=>{
    const input={activationId:activation.id,externalId,requestId:randomUUID(),capturedAt:at(seconds).toISOString()};
    return {input,result:recordBarcode(db,hash,input,()=>now)};
  };
  try{
    actor=await User.create({email:randomUUID()+'@example.test',role:'SYSTEM_ADMIN'});
    const device=await KioskDevice.create({label:'Synthetic active',credentialHash:hash,registeredById:actor.id});
    const activation=await KioskActivation.create({deviceId:device.id,openSlot:'active',openedAt:at(-60),openedById:actor.id});
    const student=await Student.create({externalId,firstName:'Synthetic',lastName:'Forgetful',createdAt:at(-60),updatedAt:at(-60)});
    const open=day=>AttendanceSession.create({studentId:student.id,meetingDay:day,checkInAt:new Date(day+'T23:00:00Z'),openSlot:'open'});
    const older=await open('2026-12-20'), middle=await open('2026-12-21'), reviewed=await open('2026-12-22');
    await AttendanceReview.create({sessionId:reviewed.id,actorId:actor.id,kind:'individual',hours:2});

    // Check-in is unchanged: no lookup, no extra field.
    assert.deepEqual(await run(activation,0).result,{outcome:'checked_in',detailsPending:false,occurredAt:now,studentName:'Synthetic Forgetful'});
    now=at(10);
    const checkout=run(activation,10);
    assert.deepEqual(await checkout.result,{outcome:'checked_out',detailsPending:false,occurredAt:now,
      studentName:'Synthetic Forgetful',creditedTodayMs:10000,missedCheckoutDay:'2026-12-21'});
    // A replay reflects reviews made since; the newest unreviewed day remains.
    await AttendanceReview.create({sessionId:middle.id,actorId:actor.id,kind:'stray_scan',hours:0});
    assert.equal((await recordBarcode(db,hash,checkout.input,()=>now)).missedCheckoutDay,'2026-12-20');
    await AttendanceReview.create({sessionId:older.id,actorId:actor.id,kind:'individual',hours:1});
    now=at(20);
    assert.equal((await run(activation,20).result).outcome,'checked_in');
    now=at(30);
    const clean=await run(activation,30).result;
    assert.equal(clean.outcome,'checked_out');
    assert.equal('missedCheckoutDay' in clean,false);
  }finally{
    try{
      await cleanup.query('DELETE FROM attendance_events WHERE request_id IN (SELECT r.id FROM attendance_requests r JOIN kiosk_devices d ON r.device_id=d.id WHERE d.credential_hash=$1)',[hash]);
      await cleanup.query('DELETE FROM attendance_requests WHERE device_id IN (SELECT id FROM kiosk_devices WHERE credential_hash=$1)',[hash]);
      await cleanup.query('DELETE FROM attendance_reviews WHERE session_id IN (SELECT s.id FROM attendance_sessions s JOIN students st ON st.id=s.student_id WHERE st.external_id=$1)',[externalId]);
      await cleanup.query('DELETE FROM attendance_sessions WHERE student_id IN (SELECT id FROM students WHERE external_id=$1)',[externalId]);
      await cleanup.query('DELETE FROM students WHERE external_id=$1',[externalId]);
      await cleanup.query('DELETE FROM kiosk_activations WHERE device_id IN (SELECT id FROM kiosk_devices WHERE credential_hash=$1)',[hash]);
      await cleanup.query('DELETE FROM kiosk_devices WHERE credential_hash=$1',[hash]);
      if(actor)await cleanup.query('DELETE FROM users WHERE id=$1',[actor.id]);
    }finally{
      await cleanup.end();
      await db.close();
    }
  }
});

test('official manual confirmation is identity-only, scope-bound and follows the barcode toggle',async()=>{
  assert.ok(process.env.DATABASE_URL,'Use a disposable test database');
  const {previewKioskManual,recordKioskManual}=await import('../apps/server/dist/kiosk-manual.js');
  const db=createDatabase(process.env.DATABASE_URL), cleanup=new Pool({connectionString:process.env.DATABASE_URL});
  const {User,KioskDevice,KioskActivation,Student,AttendanceRequest,AttendanceSession,AttendanceEvent}=db.orm.public;
  const hashes=[randomUUID(),randomUUID()], ids=['0'+randomInt(1000,9999)+'91','0'+randomInt(1000,9999)+'92'];
  const base=new Date('2026-12-22T18:00:00Z'), at=n=>()=>new Date(base.getTime()+n*1000);
  let actor, device, activation;
  try{
    actor=await User.create({email:randomUUID()+'@example.test',role:'SYSTEM_ADMIN'});
    device=await KioskDevice.create({label:'Synthetic active',credentialHash:hashes[0],registeredById:actor.id});
    await KioskDevice.create({label:'Synthetic standby',credentialHash:hashes[1],registeredById:actor.id});
    activation=await KioskActivation.create({deviceId:device.id,openSlot:'active',openedAt:at(-20)(),openedById:actor.id});
    const student=await Student.create({externalId:ids[0],firstName:'Casey',lastName:'Sample',createdAt:at(-20)(),updatedAt:at(-20)()});
    const input={activationId:activation.id,externalId:ids[0]};
    const preview=(payload=input,hash=hashes[0],enabled=true,sec=0)=>previewKioskManual(db,hash,payload,enabled,at(sec));
    const confirm=(payload,sec,hash=hashes[0],enabled=true)=>recordKioskManual(db,hash,payload,enabled,at(sec));
    assert.deepEqual(await preview(input,'unregistered'),{error:'not_authenticated'});
    assert.deepEqual(await preview(input,hashes[1]),{error:'activation_mismatch'});
    assert.deepEqual(await preview(input,hashes[0],false),{error:'forbidden'});
    const reviewed=await preview();
    assert.equal(reviewed.action,undefined);assert.equal(reviewed.studentName,'Casey Sample');
    assert.equal(await AttendanceRequest.where({id:reviewed.requestId}).first(),null);
    assert.equal((await AttendanceSession.where({studentId:student.id}).all()).length,0);
    const commit={...input,requestId:reviewed.requestId,confirmation:reviewed.confirmation,capturedAt:at(8)().toISOString()};
    assert.deepEqual(await confirm({...commit,externalId:ids[1]},8),{outcome:'manual_changed'});
    assert.equal(await AttendanceRequest.where({id:reviewed.requestId}).first(),null);
    // Another scanner checks in before confirm. The confirmed identity checks out
    // after the same duplicate window, instead of receiving a stale action error.
    const scan={...input,requestId:randomUUID(),capturedAt:at(1)().toISOString()};
    assert.equal((await recordBarcode(db,hashes[0],scan,at(1))).outcome,'checked_in');
    const recorded=await confirm(commit,8);
    assert.equal(recorded.outcome,'checked_out');
    assert.equal(recorded.creditedTodayMs,7000);
    assert.deepEqual(await confirm(commit,30),recorded);
    const sessions=await AttendanceSession.where({studentId:student.id}).all();
    assert.equal(sessions.length,1);assert.equal(sessions[0].creditedMs,7000n);
    assert.equal((await AttendanceEvent.where({sessionId:sessions[0].id}).all()).length,2);
    const unknown={activationId:activation.id,externalId:ids[1]}, reviewedUnknown=await preview(unknown,hashes[0],true,10);
    assert.equal(reviewedUnknown.studentName,null);
    assert.equal(await Student.where({externalId:ids[1]}).first(),null);
    const unknownCommit={...unknown,requestId:reviewedUnknown.requestId,confirmation:reviewedUnknown.confirmation,capturedAt:at(11)().toISOString()};
    assert.deepEqual(await confirm(unknownCommit,11,hashes[0],false),{error:'forbidden'});
    assert.equal(await Student.where({externalId:ids[1]}).first(),null);
    assert.equal((await confirm(unknownCommit,11)).outcome,'checked_in');
    const provisional=await Student.where({externalId:ids[1]}).first();
    assert.equal(provisional.firstName,null);
    const duplicateReview=await preview(unknown,hashes[0],true,12);
    // The review payload has the same fields for a named, a nonexistent and an
    // unnamed (provisional) ID; only a display name is ever added.
    const fields=['confirmation','expiresAt','requestId','studentName'];
    for(const review of [reviewed,reviewedUnknown,duplicateReview])assert.deepEqual(Object.keys(review).sort(),fields);
    assert.equal(duplicateReview.studentName,null);
    assert.equal((await confirm({...unknown,requestId:duplicateReview.requestId,confirmation:duplicateReview.confirmation,capturedAt:at(13)().toISOString()},13)).outcome,'duplicate_scan');
    const expiredReview=await preview(input,hashes[0],true,20);
    assert.deepEqual(await confirm({...input,requestId:expiredReview.requestId,confirmation:expiredReview.confirmation,capturedAt:at(36)().toISOString()},36),{outcome:'manual_expired'});
    await KioskDevice.where({id:device.id}).updateFirst({testId:randomUUID(),testExpiresAt:at(100)()});
    assert.deepEqual(await preview(input,hashes[0],true,40),{error:'test_mode_active'});
    await KioskDevice.where({id:device.id}).updateFirst({testId:null,testExpiresAt:null});
    // An inactive record reviews exactly like a nonexistent ID.
    await Student.where({id:provisional.id}).updateFirst({active:false});
    const inactiveReview=await preview(unknown,hashes[0],true,50);
    assert.deepEqual(Object.keys(inactiveReview).sort(),fields);
    assert.equal(inactiveReview.studentName,null);
  }finally{
    try{
      await cleanup.query('DELETE FROM attendance_events WHERE request_id IN (SELECT id FROM attendance_requests WHERE device_id IN (SELECT id FROM kiosk_devices WHERE credential_hash=ANY($1::text[])))',[hashes]);
      await cleanup.query('DELETE FROM attendance_requests WHERE device_id IN (SELECT id FROM kiosk_devices WHERE credential_hash=ANY($1::text[]))',[hashes]);
      await cleanup.query('DELETE FROM attendance_sessions WHERE student_id IN (SELECT id FROM students WHERE external_id=ANY($1::text[]))',[ids]);
      await cleanup.query('DELETE FROM students WHERE external_id=ANY($1::text[])',[ids]);
      await cleanup.query('DELETE FROM kiosk_activations WHERE device_id IN (SELECT id FROM kiosk_devices WHERE credential_hash=ANY($1::text[]))',[hashes]);
      await cleanup.query('DELETE FROM kiosk_devices WHERE credential_hash=ANY($1::text[])',[hashes]);
      if(actor)await cleanup.query('DELETE FROM users WHERE id=$1',[actor.id]);
    }finally{await cleanup.end();await db.close();}
  }
});

test('keypad review looks the same for unknown, unnamed and inactive IDs and only shows a name for named students',async()=>{
  assert.ok(process.env.DATABASE_URL,'Use a disposable test database');
  const {previewKioskManual,recordKioskManual}=await import('../apps/server/dist/kiosk-manual.js');
  const db=createDatabase(process.env.DATABASE_URL), cleanup=new Pool({connectionString:process.env.DATABASE_URL});
  const {User,KioskDevice,KioskActivation,Student}=db.orm.public;
  const hashes=[randomUUID()], first=randomInt(1000000,9999995);
  const [namedId,unknownId,unnamedId,inactiveId,movedId]=[0,1,2,3,4].map(n=>String(first+n));
  const ids=[namedId,unknownId,unnamedId,inactiveId,movedId];
  const base=new Date('2026-12-22T18:00:00Z'), at=n=>()=>new Date(base.getTime()+n*1000);
  let actor;
  try{
    actor=await User.create({email:randomUUID()+'@example.test',role:'SYSTEM_ADMIN'});
    const device=await KioskDevice.create({label:'Synthetic active',credentialHash:hashes[0],registeredById:actor.id});
    const activation=await KioskActivation.create({deviceId:device.id,openSlot:'active',openedAt:at(-20)(),openedById:actor.id});
    await Student.create({externalId:namedId,firstName:'Casey',lastName:'Sample',createdAt:at(-20)(),updatedAt:at(-20)()});
    await Student.create({externalId:unnamedId,createdAt:at(-20)(),updatedAt:at(-20)()});
    await Student.create({externalId:inactiveId,firstName:'Synthetic',lastName:'Inactive',active:false,createdAt:at(-20)(),updatedAt:at(-20)()});
    const review=id=>previewKioskManual(db,hashes[0],{activationId:activation.id,externalId:id},true,at(0));
    const [named,unknown,unnamed,inactive]=await Promise.all(ids.slice(0,4).map(review));
    const shape=r=>({keys:Object.keys(r).sort(),length:r.confirmation.length,expiresAt:r.expiresAt});
    assert.equal(named.studentName,'Casey Sample');
    for(const r of [unknown,unnamed,inactive]){
      assert.equal(r.studentName,null);
      assert.deepEqual(shape(r),shape(unknown));
    }
    assert.deepEqual(shape(named),shape(unknown));
    for(const r of [named,unknown,unnamed,inactive])assert.match(r.confirmation,/^v2\.[A-Za-z0-9_-]+$/);
    // The opaque confirmation still binds the reviewed identity on the official path.
    const commit=(id,r)=>({activationId:activation.id,externalId:id,requestId:r.requestId,confirmation:r.confirmation,capturedAt:at(1)().toISOString()});
    assert.deepEqual(await recordKioskManual(db,hashes[0],commit(unknownId,unnamed),true,at(1)),{outcome:'manual_changed'});
    assert.equal((await recordKioskManual(db,hashes[0],commit(unnamedId,unnamed),true,at(1))).outcome,'checked_in');
    // A review bound to one roster record cannot be confirmed against a replacement record.
    const again=await review(namedId);
    await Student.where({externalId:namedId}).updateFirst({externalId:movedId});
    await Student.create({externalId:namedId,firstName:'Casey',lastName:'Sample',createdAt:at(-20)(),updatedAt:at(-20)()});
    assert.deepEqual(await recordKioskManual(db,hashes[0],commit(namedId,again),true,at(1)),{outcome:'manual_changed'});
    assert.deepEqual(await recordKioskManual(db,hashes[0],commit(inactiveId,inactive),true,at(1)),{outcome:'inactive_student'});
    await Student.create({externalId:unknownId,firstName:'New',lastName:'Student',createdAt:at(0)(),updatedAt:at(0)()});
    assert.deepEqual(await recordKioskManual(db,hashes[0],commit(unknownId,unknown),true,at(1)),{outcome:'manual_changed'});
  }finally{
    try{
      await cleanup.query('DELETE FROM attendance_events WHERE request_id IN (SELECT id FROM attendance_requests WHERE device_id IN (SELECT id FROM kiosk_devices WHERE credential_hash=ANY($1::text[])))',[hashes]);
      await cleanup.query('DELETE FROM attendance_requests WHERE device_id IN (SELECT id FROM kiosk_devices WHERE credential_hash=ANY($1::text[]))',[hashes]);
      await cleanup.query('DELETE FROM attendance_sessions WHERE student_id IN (SELECT id FROM students WHERE external_id=ANY($1::text[]))',[ids]);
      await cleanup.query('DELETE FROM students WHERE external_id=ANY($1::text[])',[ids]);
      await cleanup.query('DELETE FROM kiosk_activations WHERE device_id IN (SELECT id FROM kiosk_devices WHERE credential_hash=ANY($1::text[]))',[hashes]);
      await cleanup.query('DELETE FROM kiosk_devices WHERE credential_hash=ANY($1::text[])',[hashes]);
      if(actor)await cleanup.query('DELETE FROM users WHERE id=$1',[actor.id]);
    }finally{await cleanup.end();await db.close();}
  }
});
