import assert from 'node:assert/strict';
import { createHash,randomBytes,randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { get } from 'node:http';
import express from 'express';
import { Pool } from 'pg';
import test from 'node:test';
import { createDatabase } from '../apps/server/dist/database.js';
import { createKioskAdmin,createKioskAuth } from '../apps/server/dist/kiosk-auth.js';
import { startTestReceiptRetention, testReceiptRetentionMs } from '../apps/server/dist/kiosk-test-retention.js';
import { recordKioskTest } from '../apps/server/dist/kiosk-test.js';
import { readKioskRoster } from '../apps/server/dist/kiosk-roster.js';
import { previewKioskManual, recordKioskManual } from '../apps/server/dist/kiosk-manual.js';

test('a test session is device-scoped, time-limited, replay-safe, and never records attendance',async t=>{
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-22T18:00:00Z')});
  assert.ok(process.env.DATABASE_URL,'Set DATABASE_URL to a disposable test database');
  const db=createDatabase(process.env.DATABASE_URL);
  const pool=new Pool({connectionString:process.env.DATABASE_URL});
  const {User,KioskDevice,KioskActivation,KioskTestScan,Student,AttendanceRequest,KioskAudit}=db.orm.public;
  const secrets=[randomBytes(32).toString('base64url'),randomBytes(32).toString('base64url')];
  const hashes=secrets.map(s=>createHash('sha256').update('kiosk:'+s).digest('hex'));
  const cookies=secrets.map(s=>'stark-kiosk-local='+s);
  const app=express();
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  let actor,active,phone,activation;
  app.use('/admin',(req,_res,next)=>{
    if(req.get('x-fixture-role'))req.user={id:actor.id,role:req.get('x-fixture-role')};
    next();
  },createKioskAdmin(db,origin));
  app.use('/kiosk',createKioskAuth(db,origin));
  app.use('/local',createKioskAuth(db,origin,true));
  const post=(path,body,headers={})=>fetch(origin+path,{method:'POST',headers:{origin,'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
  const toggle=(device,enabled,expectedTestId,role='SYSTEM_ADMIN')=>post('/admin/'+device.id+'/test',{enabled,expectedTestId},{'x-fixture-role':role});
  const status=async i=>(await fetch(origin+'/kiosk/status',{headers:{cookie:cookies[i]}})).json();
  const scan=(body,i=1,headers={})=>post('/kiosk/attendance/test',body,{cookie:cookies[i],...headers});
  const good='00000000001234';
  try{
    actor=await User.create({email:randomUUID()+'@example.test',googleSubject:randomUUID(),role:'SYSTEM_ADMIN'});
    active=await KioskDevice.create({label:'Main kiosk',credentialHash:hashes[0],registeredById:actor.id});
    phone=await KioskDevice.create({label:'Test phone',credentialHash:hashes[1],registeredById:actor.id});
    activation=await KioskActivation.create({deviceId:active.id,openSlot:'active',openedById:actor.id});
    assert.equal((await toggle(phone,true,null,'MENTOR')).status,403);
    assert.equal((await post('/admin/'+phone.id+'/test',{enabled:true,expectedTestId:null})).status,401);
    assert.equal((await status(1)).device.test,null);
    const before=Date.now();
    const started=await toggle(phone,true,null);
    assert.equal(started.status,200);
    const current=(await started.json()).test;
    assert.ok(Date.parse(current.expiresAt)>=before+30*60_000);
    assert.ok(Date.parse(current.expiresAt)<=Date.now()+30*60_000);
    assert.equal((await toggle(phone,true,null)).status,409);
    const phoneStatus=await status(1);
    assert.equal(phoneStatus.status,'standby');
    assert.deepEqual(phoneStatus.device.test,current);
    const main=await status(0);
    assert.equal(main.device.activation.id,activation.id);
    assert.equal(main.device.test,null);
    const manual={testId:current.id,externalId:'00000000001235'};
    const previewPath='/kiosk/attendance/manual/preview';
    const confirmPath='/kiosk/attendance/manual/confirm';
    assert.equal((await post(previewPath,manual)).status,401);
    assert.equal((await post(previewPath,manual,{cookie:cookies[1],origin:'https://wrong.example'})).status,403);
    assert.equal((await post(previewPath,{...manual,externalId:'123ABC'},{cookie:cookies[1]})).status,400);
    assert.equal((await post(previewPath,manual,{cookie:cookies[0]})).status,409);
    const preview=await post(previewPath,manual,{cookie:cookies[1]});
    assert.equal(preview.status,200);
    assert.equal(preview.headers.get('cache-control'),'no-store');
    const review=await preview.json();
    assert.equal(review.action,undefined);
    assert.equal(typeof review.studentName,'string');assert.equal(review.newStudent,false);
    const confirm={...manual,requestId:review.requestId,confirmation:review.confirmation,capturedAt:new Date().toISOString()};
    assert.equal(await KioskTestScan.where({id:confirm.requestId}).first(),null);
    assert.equal((await post(confirmPath,confirm)).status,401);
    assert.equal((await post(confirmPath,{...confirm,confirmation:undefined},{cookie:cookies[1]})).status,400);
    assert.deepEqual(await (await post(confirmPath,confirm,{cookie:cookies[0]})).json(),{outcome:'test_ended'});
    assert.deepEqual(await (await post(confirmPath,confirm,{cookie:cookies[1]})).json(),{outcome:'checked_in'});
    assert.deepEqual(await (await post(confirmPath,confirm,{cookie:cookies[1]})).json(),{outcome:'checked_in'});
    assert.equal(await Student.where({externalId:manual.externalId}).first(),null);
    assert.equal(await AttendanceRequest.where({id:confirm.requestId}).first(),null);
    const offset=Date.now()+6000, at=ms=>()=>new Date(offset+ms);
    const checkoutReview=await previewKioskManual(db,hashes[1],manual,false,at(0));
    assert.equal(checkoutReview.action,undefined);
    const checkoutConfirm={...manual,requestId:checkoutReview.requestId,confirmation:checkoutReview.confirmation,capturedAt:at(7000)().toISOString()};
    const changed={...manual,requestId:randomUUID(),capturedAt:at(1000)().toISOString()};
    assert.deepEqual(await recordKioskTest(db,hashes[1],changed,at(1000)),{outcome:'checked_out',creditedTodayMs:7000});
    // Identity review does not bind the predicted toggle. A scan between
    // review and the user's confirm changes the action, not the identity.
    assert.deepEqual(await recordKioskManual(db,hashes[1],checkoutConfirm,false,at(7000)),{outcome:'checked_in'});
    assert.deepEqual(await recordKioskManual(db,hashes[1],checkoutConfirm,false,at(30_000)),{outcome:'checked_in'});
    assert.equal((await KioskTestScan.where({id:checkoutConfirm.requestId}).first()).outcome,'checked_in');
    const expiredReview=await previewKioskManual(db,hashes[1],manual,false,at(8000));
    const expiredConfirm={...manual,requestId:expiredReview.requestId,confirmation:expiredReview.confirmation,capturedAt:at(24_000)().toISOString()};
    assert.deepEqual(await recordKioskManual(db,hashes[1],expiredConfirm,false,at(24_000)),{outcome:'manual_expired'});
    assert.equal(await KioskTestScan.where({id:expiredConfirm.requestId}).first(),null);

    const request={externalId:good,testId:current.id,requestId:randomUUID(),capturedAt:new Date().toISOString()};
    assert.equal((await post('/kiosk/attendance/test',request)).status,401);
    assert.equal((await scan(request,1,{origin:'https://wrong.example'})).status,403);
    assert.equal((await scan({...request,externalId:'123ABC'})).status,400);
    assert.deepEqual(await (await scan(request,0)).json(),{outcome:'test_ended'});
    assert.equal(await KioskTestScan.where({id:request.requestId}).first(),null);
    const response=await scan(request);
    assert.equal(response.headers.get('cache-control'),'no-store');
    assert.deepEqual(await response.json(),{outcome:'checked_in'});
    assert.deepEqual(await (await scan(request)).json(),{outcome:'checked_in'});
    assert.equal((await scan(request,0)).status,409);
    assert.deepEqual(await (await scan({...request,requestId:randomUUID()})).json(),{outcome:'duplicate_scan'});
    t.mock.timers.tick(5000);
    const checkout={...request,requestId:randomUUID(),capturedAt:new Date().toISOString()};
    assert.deepEqual(await (await scan(checkout)).json(),{outcome:'checked_out',creditedTodayMs:5000});
    assert.deepEqual(await (await scan(checkout)).json(),{outcome:'checked_out',creditedTodayMs:5000});
    assert.equal(await Student.where({externalId:good}).first(),null);
    assert.equal(await AttendanceRequest.where({id:request.requestId}).first(),null);
    const raw='00987654321';
    const realScan={...request,externalId:raw,requestId:randomUUID(),capturedAt:new Date().toISOString()};
    assert.deepEqual(await (await scan(realScan)).json(),{outcome:'checked_in'});
    assert.deepEqual(await (await scan(realScan)).json(),{outcome:'checked_in'});
    assert.equal((await KioskTestScan.where({id:realScan.requestId}).first()).badge,raw);
    const realReview=await (await post(previewPath,{testId:current.id,externalId:raw},{cookie:cookies[1]})).json();
    assert.equal(realReview.action,undefined);
    assert.equal(realReview.studentName,null);
    // Test reads no roster; non-sample IDs rehearse the new-student label.
    assert.equal(realReview.newStudent,true);
    const manualRaw={...realScan,requestId:realReview.requestId,confirmation:realReview.confirmation,capturedAt:new Date().toISOString()};
    assert.deepEqual(await (await post(confirmPath,manualRaw,{cookie:cookies[1]})).json(),{outcome:'duplicate_scan'});
    assert.equal(await Student.where({externalId:raw}).first(),null);
    assert.equal(await AttendanceRequest.where({id:realScan.requestId}).first(),null);
    assert.equal(await AttendanceRequest.where({id:manualRaw.requestId}).first(),null);
    // Cached old bundles can finish and reconcile a previously reviewed Test entry.
    const legacyBadge='000000098765';
    const legacyReview=await (await post('/kiosk/attendance/test/manual/preview',{testId:current.id,externalId:legacyBadge},{cookie:cookies[1]})).json();
    assert.equal(legacyReview.action,'checked_in');
    const legacyConfirm={testId:current.id,externalId:legacyBadge,requestId:legacyReview.requestId,confirmation:legacyReview.confirmation,capturedAt:new Date().toISOString()};
    assert.deepEqual(await (await post('/kiosk/attendance/test/manual/confirm',legacyConfirm,{cookie:cookies[1]})).json(),{outcome:'checked_in'});
    assert.deepEqual(await (await post(confirmPath,legacyConfirm,{cookie:cookies[1]})).json(),{outcome:'checked_in'});
    assert.equal((await post(previewPath,{activationId:activation.id,externalId:good},{cookie:cookies[0]})).status,403);
    // After expiration the old UUID may replay, but an unseen UUID never writes.
    await KioskDevice.where({id:phone.id}).updateFirst({testExpiresAt:new Date(Date.now()-1000)});
    assert.equal((await status(1)).device.test,null);
    assert.deepEqual(await (await scan({...request,requestId:randomUUID()})).json(),{outcome:'test_ended'});
    assert.deepEqual(await (await scan(checkout)).json(),{outcome:'checked_out'});
    const second=(await (await toggle(phone,true,null)).json()).test;
    assert.notEqual(second.id,current.id);
    assert.equal((await toggle(phone,false,current.id)).status,409);
    assert.equal((await toggle(phone,false,second.id)).status,200);
    assert.equal((await status(1)).device.test,null);

    // Cleanup runs globally across inactive and retired registrations.
    const retired=await KioskDevice.create({label:'Retired fixture',credentialHash:createHash('sha256').update('retired:'+hashes[0]).digest('hex'),registeredById:actor.id,revokedAt:new Date(),revokedById:actor.id});
    const sweepAt=new Date(), aged=new Date(sweepAt.getTime()-testReceiptRetentionMs);
    const expiredIds=[randomUUID(),randomUUID()], recentId=randomUUID();
    try{
      for(const [device,id] of [[phone,expiredIds[0]],[retired,expiredIds[1]]]){
        await KioskTestScan.create({id,deviceId:device.id,testId:randomUUID(),badge:'000000042',capturedAt:aged,processedAt:aged,outcome:'checked_in'});
      }
      const retainedAt=new Date(aged.getTime()+5*60_000);
      await KioskTestScan.create({id:recentId,deviceId:retired.id,testId:randomUUID(),badge:'000000043',capturedAt:retainedAt,processedAt:retainedAt,outcome:'checked_in'});
      const retention=startTestReceiptRetention(db);
      await retention.close();
      for(const id of expiredIds)assert.equal(await KioskTestScan.where({id}).first(),null);
      assert.ok(await KioskTestScan.where({id:recentId}).first());
      assert.deepEqual(await (await scan(checkout)).json(),{outcome:'checked_out'});
    }finally{
      await pool.query('DELETE FROM kiosk_test_scans WHERE device_id=$1',[retired.id]);
      await KioskDevice.where({id:retired.id}).deleteFirst();
    }

    // On an active kiosk, only test writes are allowed while its test is running.
    const liveTest=(await (await toggle(active,true,null)).json()).test;
    const regular={externalId:good,activationId:activation.id,requestId:randomUUID(),capturedAt:new Date().toISOString()};
    const blocked=await post('/local/attendance/barcode',regular,{cookie:cookies[0]});
    assert.equal(blocked.status,409);
    assert.deepEqual(await blocked.json(),{error:'test_mode_active'});
    assert.equal(await AttendanceRequest.where({id:regular.requestId}).first(),null);
    assert.equal((await toggle(active,false,liveTest.id)).status,200);
    assert.equal((await status(0)).device.activation.id,activation.id);
    assert.ok((await KioskAudit.where({deviceId:phone.id}).all()).some(x=>x.action==='KIOSK_TEST_STARTED'));
  } finally {
    try {
      await pool.query('DELETE FROM kiosk_test_scans WHERE device_id IN (SELECT id FROM kiosk_devices WHERE credential_hash=ANY($1::text[]))',[hashes]);
      await pool.query('DELETE FROM kiosk_audit WHERE device_id IN (SELECT id FROM kiosk_devices WHERE credential_hash=ANY($1::text[]))',[hashes]);
      await pool.query('DELETE FROM kiosk_activations WHERE device_id IN (SELECT id FROM kiosk_devices WHERE credential_hash=ANY($1::text[]))',[hashes]);
      await pool.query('DELETE FROM kiosk_devices WHERE credential_hash=ANY($1::text[])',[hashes]);
      if(actor)await pool.query('DELETE FROM users WHERE id=$1',[actor.id]);
    } finally {await pool.end();await db.close();await new Promise(resolve=>server.close(resolve));}
  }
});

test('the classroom roster is opt-in, active-only, current-day, and isolated from test runs',async t=>{
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-22T18:00:00Z')});
  assert.ok(process.env.DATABASE_URL,'Set DATABASE_URL to a disposable test database');
  const db=createDatabase(process.env.DATABASE_URL);
  const pool=new Pool({connectionString:process.env.DATABASE_URL});
  const {User,KioskDevice,KioskActivation,KioskTestScan,Student,AttendanceSession}=db.orm.public;
  const secrets=Array.from({length:3},()=>randomBytes(32).toString('base64url'));
  const hashes=secrets.map(s=>createHash('sha256').update('kiosk:'+s).digest('hex'));
  const cookies=secrets.map(s=>'stark-kiosk-local='+s);
  const app=express(), server=app.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  app.use('/off',createKioskAuth(db,origin));
  app.use('/on',createKioskAuth(db,origin,false,true));
  const roster=(mode,i,headers={})=>fetch(origin+'/'+mode+'/attendance/roster',{headers:{...(i===undefined?{}:{cookie:cookies[i]}),...headers}});
  const status=async(mode,i)=>(await fetch(origin+'/'+mode+'/status',{headers:{cookie:cookies[i]}})).json();
  const studentIds=[];
  let actor;
  try{
    actor=await User.create({email:randomUUID()+'@example.test',googleSubject:randomUUID(),role:'SYSTEM_ADMIN'});
    const devices=await Promise.all(hashes.map((credentialHash,i)=>KioskDevice.create({
      label:'Fixture '+i,credentialHash,registeredById:actor.id,
    })));
    const active=await KioskActivation.create({deviceId:devices[0].id,openSlot:'active',openedById:actor.id});
    const now=new Date();
    const {meetingDay}=await import('../apps/server/dist/attendance.js');
    const day=meetingDay(now);
    const unnamedExternalId=BigInt('0x'+randomUUID().replaceAll('-','')).toString();
    for(const [i,details] of [{firstName:'Avery',lastName:'Chen',preferredName:'Ari'},{},
      {firstName:'Checked',lastName:'Out'},{firstName:'Previous',lastName:'Meeting'},
      {firstName:'Inactive',lastName:'Student',active:false}].entries()){
      const id=(await Student.create({externalId:i===1?unnamedExternalId:BigInt('0x'+randomUUID().replaceAll('-','')).toString(),...details})).id;
      studentIds.push(id);
      await AttendanceSession.create({studentId:id,meetingDay:i===3?'2000-01-01':day,checkInAt:now,
        ...(i===2?{checkOutAt:now,openSlot:null}:{openSlot:'open'})});
      if(i===0)await AttendanceSession.create({studentId:id,meetingDay:day,
        checkInAt:new Date(now.getTime()-120000),checkOutAt:new Date(now.getTime()-60000),openSlot:null});
    }
    assert.equal((await roster('on')).status,401);
    assert.equal((await roster('on',2)).status,403);
    const wrongHost=await new Promise((resolve,reject)=>{
      get(origin+'/on/attendance/roster',{headers:{host:'wrong.example.test',cookie:cookies[0]}},res=>{
        res.resume();resolve(res.statusCode);
      }).on('error',reject);
    });
    assert.equal(wrongHost,421);
    assert.equal((await roster('off',0)).status,403);
    assert.equal((await status('off',0)).rosterAvailable,undefined);
    assert.equal((await status('on',0)).rosterAvailable,true);
    const live=await roster('on',0);
    assert.equal(live.status,200);
    assert.equal(live.headers.get('cache-control'),'no-store');
    assert.deepEqual(await live.json(),{scope:'live',scopeId:active.id,entries:[
      {name:'Ari Chen',state:'in',changedAt:now.toISOString()},
      {name:'Checked Out',state:'out',changedAt:now.toISOString()},
      {name:null,maskedId:'••••'+unnamedExternalId.slice(-4),state:'in',changedAt:now.toISOString()},
    ]});

    await Student.where({id:studentIds[1]}).updateFirst({externalId:'09'});
    const shortIdEntries=(await (await roster('on',0)).json()).entries;
    assert.deepEqual(shortIdEntries.find(entry=>entry.name===null),
      {name:null,maskedId:'••••',state:'in',changedAt:now.toISOString()});

    const testId=randomUUID(), testExpiresAt=new Date(now.getTime()+60000);
    // Main stays active. The standby test cannot see any official entries,
    // even when the separate live-display flag is enabled.
    await KioskDevice.where({id:devices[1].id}).updateFirst({testId,testExpiresAt});
    await KioskTestScan.create({id:randomUUID(),deviceId:devices[1].id,testId,badge:'00000000001234',
      capturedAt:now,processedAt:now,outcome:'checked_in'});
    assert.equal((await status('off',1)).rosterAvailable,true);
    assert.deepEqual(await (await roster('on',1)).json(),{scope:'test',scopeId:testId,entries:[
      {name:'Casey Sample',state:'in',changedAt:now.toISOString()},
    ]});

    const later=new Date(now.getTime()+1);
    await KioskTestScan.create({id:randomUUID(),deviceId:devices[1].id,testId,badge:'00000000001234',
      capturedAt:later,processedAt:later,outcome:'checked_out'});
    assert.deepEqual(await (await roster('off',1)).json(),{scope:'test',scopeId:testId,entries:[
      {name:'Casey Sample',state:'out',changedAt:later.toISOString()},
    ]});

    await KioskTestScan.create({id:randomUUID(),deviceId:devices[1].id,testId,badge:'00987654321',
      capturedAt:later,processedAt:later,outcome:'checked_in'});
    const testRoster=(await (await roster('on',1)).json()).entries;
    assert.deepEqual(testRoster.find(row=>row.name===null),
      {name:null,maskedId:'••••4321',state:'in',changedAt:later.toISOString()});
    assert.ok(!JSON.stringify(testRoster).includes('00987654321'));
    // The index-friendly timestamp bounds must still match Central calendar
    // days on both 23-hour and 25-hour days.
    for(const [start,end] of [
      ['2026-03-08T06:00:00.000Z','2026-03-09T05:00:00.000Z'],
      ['2026-11-01T05:00:00.000Z','2026-11-02T06:00:00.000Z'],
    ]){
      const id=randomUUID(), first=Date.parse(start), next=Date.parse(end);
      await KioskDevice.where({id:devices[1].id}).updateFirst({testId:id,testExpiresAt:new Date(next+60_000)});
      const bounds=[first-1,first,next-1,next];
      for(const [i,ms] of bounds.entries()){
        await KioskTestScan.create({id:randomUUID(),deviceId:devices[1].id,testId:id,badge:'9999990'+i,
          capturedAt:new Date(ms),processedAt:new Date(ms),outcome:'checked_in'});
      }
      const data=await readKioskRoster(db,hashes[1],false,()=>new Date(next-1));
      assert.deepEqual(data.entries.map(entry=>entry.changedAt).sort(),[start,new Date(next-1).toISOString()]);
    }

    await KioskDevice.where({id:devices[1].id}).updateFirst({testExpiresAt:new Date(now.getTime()-1000)});
    assert.equal((await roster('on',1)).status,403);
    await KioskDevice.where({id:devices[2].id}).updateFirst({revokedAt:now,revokedById:actor.id});
    assert.equal((await roster('on',2)).status,401);
  }finally{
    try{
      await pool.query('DELETE FROM kiosk_test_scans WHERE device_id IN (SELECT id FROM kiosk_devices WHERE credential_hash=ANY($1::text[]))',[hashes]);
      await pool.query('DELETE FROM kiosk_activations WHERE device_id IN (SELECT id FROM kiosk_devices WHERE credential_hash=ANY($1::text[]))',[hashes]);
      await pool.query('DELETE FROM kiosk_devices WHERE credential_hash=ANY($1::text[])',[hashes]);
      await pool.query('DELETE FROM attendance_sessions WHERE student_id=ANY($1::uuid[])',[studentIds]);
      await pool.query('DELETE FROM students WHERE id=ANY($1::uuid[])',[studentIds]);
      if(actor)await pool.query('DELETE FROM users WHERE id=$1',[actor.id]);
    }finally{await pool.end();await db.close();await new Promise(resolve=>server.close(resolve));}
  }
});
