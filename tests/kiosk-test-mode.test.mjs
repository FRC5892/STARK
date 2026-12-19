import assert from 'node:assert/strict';
import { createHash,randomBytes,randomUUID } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import { Pool } from 'pg';
import test from 'node:test';
import { createDatabase } from '../apps/server/dist/database.js';
import { createKioskAdmin,createKioskAuth } from '../apps/server/dist/kiosk-auth.js';

test('a test session is device-scoped, time-limited, replay-safe, and never records attendance',async()=>{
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
    const request={externalId:good,testId:current.id,requestId:randomUUID(),capturedAt:new Date().toISOString()};
    assert.equal((await post('/kiosk/attendance/test',request)).status,401);
    assert.equal((await scan(request,1,{origin:'https://wrong.example'})).status,403);
    assert.equal((await scan({...request,externalId:'00000099999999'})).status,400);
    assert.deepEqual(await (await scan(request,0)).json(),{outcome:'test_ended'});
    assert.equal(await KioskTestScan.where({id:request.requestId}).first(),null);
    const response=await scan(request);
    assert.equal(response.headers.get('cache-control'),'no-store');
    assert.deepEqual(await response.json(),{outcome:'checked_in'});
    assert.deepEqual(await (await scan(request)).json(),{outcome:'checked_in'});
    assert.equal((await scan(request,0)).status,409);
    assert.deepEqual(await (await scan({...request,requestId:randomUUID()})).json(),{outcome:'duplicate_scan'});
    await new Promise(r=>setTimeout(r,5200));
    const checkout={...request,requestId:randomUUID(),capturedAt:new Date().toISOString()};
    assert.deepEqual(await (await scan(checkout)).json(),{outcome:'checked_out'});
    assert.equal(await Student.where({externalId:good}).first(),null);
    assert.equal(await AttendanceRequest.where({id:request.requestId}).first(),null);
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
