import assert from 'node:assert/strict';
import { randomBytes, createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import { Pool } from 'pg';
import test from 'node:test';
import { createDatabase } from '../apps/server/dist/database.js';
import { createKioskAuth } from '../apps/server/dist/kiosk-auth.js';

test('regular attendance and the legacy pilot are opt-in, paired, and separate',async()=>{
  assert.ok(process.env.DATABASE_URL,'Set DATABASE_URL to a disposable test database');
  const db=createDatabase(process.env.DATABASE_URL);
  const cleanup=new Pool({connectionString:process.env.DATABASE_URL});
  const {User,KioskDevice,KioskActivation,Student,AttendanceRequest}=db.orm.public;
  const secret=randomBytes(32).toString('base64url');
  const credentialHash=createHash('sha256').update('kiosk:'+secret).digest('hex');
  const id='00000000001234', notReserved='0769876';
  const namedId='0769877', inactiveId='0769878';
  const cookie='stark-kiosk-local='+secret;
  const app=express();
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  app.use('/off',createKioskAuth(db,origin));
  app.use('/on',createKioskAuth(db,origin,true));
  app.use('/regular',createKioskAuth(db,origin,false,false,undefined,true));
  let administrator,device;
  const scan=(body,headers={},prefix='/on')=>fetch(origin+prefix+'/attendance/barcode',{
    method:'POST',headers:{origin,'Content-Type':'application/json',...headers},body:JSON.stringify(body),
  });
  try {
    administrator=await User.create({email:randomUUID()+'@example.test',role:'SYSTEM_ADMIN'});
    device=await KioskDevice.create({label:'Synthetic preview',credentialHash,registeredById:administrator.id});
    const activation=await KioskActivation.create({deviceId:device.id,openSlot:'active',openedById:administrator.id});
    const payload={externalId:id,requestId:randomUUID(),activationId:activation.id,capturedAt:new Date().toISOString()};
    const enabled=await fetch(origin+'/on/status',{headers:{cookie}});
    assert.equal((await enabled.json()).barcodePilot,true);
    assert.equal((await (await fetch(origin+'/off/status',{headers:{cookie}})).json()).barcodePilot,undefined);
    assert.equal((await scan(payload,{cookie},'/off')).status,404);
    assert.equal((await scan(payload)).status,401);
    assert.equal((await scan(payload,{cookie,origin:'https://not-stark.example'})).status,403);
    assert.equal((await scan({...payload,externalId:notReserved},{cookie})).status,400);
    assert.equal(await AttendanceRequest.where({id:payload.requestId}).first(),null);
    assert.equal(await Student.where({externalId:notReserved}).first(),null);
    const committed=await scan(payload,{cookie});
    assert.equal(committed.status,200);
    assert.equal(committed.headers.get('cache-control'),'no-store');
    assert.deepEqual(await committed.json(),{outcome:'checked_in',detailsPending:true});
    assert.deepEqual(await (await scan(payload,{cookie})).json(),{outcome:'checked_in',detailsPending:true});
    assert.equal((await Student.where({externalId:id}).all()).length,1);

    const normalStatus=await (await fetch(origin+'/regular/status',{headers:{cookie}})).json();
    assert.equal(normalStatus.attendanceAvailable,true);
    assert.equal(normalStatus.rosterAvailable,true);
    assert.equal(normalStatus.barcodePilot,undefined);
    const normal={...payload,requestId:randomUUID(),externalId:notReserved,capturedAt:new Date().toISOString()};
    assert.equal((await scan(normal,{},'/regular')).status,401);
    assert.equal((await scan(normal,{cookie},'/off')).status,404);
    // Official attendance takes only seven-digit IDs: not a sample badge or another length.
    for(const externalId of [id,'076987','07698760'])
      assert.deepEqual(await (await scan({...normal,requestId:randomUUID(),externalId},{cookie},'/regular')).json(),{error:'invalid_input'});
    assert.deepEqual(await (await scan(normal,{cookie},'/regular')).json(),{outcome:'checked_in',detailsPending:true});
    await Student.create({externalId:namedId,firstName:'Cassandra',preferredName:'Casey',lastName:'Sample'});
    const named={...payload,requestId:randomUUID(),externalId:namedId,capturedAt:new Date().toISOString()};
    const namedResponse=await scan(named,{cookie},'/regular');
    assert.equal(namedResponse.headers.get('cache-control'),'no-store');
    assert.deepEqual(await namedResponse.json(),{outcome:'checked_in',detailsPending:false,studentName:'Casey Sample'});
    assert.deepEqual(await (await scan(named,{cookie},'/regular')).json(),{outcome:'checked_in',detailsPending:false,studentName:'Casey Sample'});
    const roster=await (await fetch(origin+'/regular/attendance/roster',{headers:{cookie}})).json();
    assert.equal(roster.scope,'live');
    assert.ok(roster.entries.some(row=>row.maskedId==='••••9876'));
    assert.ok(!JSON.stringify(roster).includes(notReserved));

    // An inactive ID gets the flagged-scan response, by barcode and by keypad,
    // so the kiosk cannot learn that it belongs to an inactive student.
    await Student.create({externalId:inactiveId,firstName:'Former',lastName:'Member',active:false});
    const inactive={...payload,requestId:randomUUID(),externalId:inactiveId,capturedAt:new Date().toISOString()};
    const inactiveResponse=await scan(inactive,{cookie},'/regular');
    assert.equal(inactiveResponse.status,200);
    assert.deepEqual(await inactiveResponse.json(),{outcome:'review_required'});
    assert.deepEqual(await (await scan(inactive,{cookie},'/regular')).json(),{outcome:'review_required'});
    assert.equal((await AttendanceRequest.where({id:inactive.requestId}).first()).outcome,'inactive_student');
    const post=(path,body)=>fetch(origin+'/regular/attendance/manual/'+path,{
      method:'POST',headers:{origin,cookie,'Content-Type':'application/json'},body:JSON.stringify(body),
    });
    const review=await (await post('preview',{activationId:activation.id,externalId:inactiveId})).json();
    assert.equal(review.studentName,null);
    const keypad=await post('confirm',{activationId:activation.id,externalId:inactiveId,requestId:review.requestId,
      capturedAt:new Date().toISOString(),confirmation:review.confirmation});
    assert.equal(keypad.status,200);
    assert.deepEqual(await keypad.json(),{outcome:'review_required'});
    assert.equal((await AttendanceRequest.where({id:review.requestId}).first()).outcome,'inactive_student');
  } finally {
    try{
      if(device){
        await cleanup.query('DELETE FROM attendance_events WHERE request_id IN (SELECT id FROM attendance_requests WHERE device_id=$1)',[device.id]);
        await cleanup.query('DELETE FROM attendance_requests WHERE device_id=$1',[device.id]);
        await cleanup.query('DELETE FROM attendance_sessions WHERE student_id IN (SELECT id FROM students WHERE external_id IN ($1,$2,$3,$4))',[id,notReserved,namedId,inactiveId]);
        await cleanup.query('DELETE FROM students WHERE external_id IN ($1,$2,$3,$4)',[id,notReserved,namedId,inactiveId]);
        await cleanup.query('DELETE FROM kiosk_activations WHERE device_id=$1',[device.id]);
        await cleanup.query('DELETE FROM kiosk_devices WHERE id=$1',[device.id]);
      }
      if(administrator)await cleanup.query('DELETE FROM users WHERE id=$1',[administrator.id]);
    }finally{await cleanup.end();await db.close();await new Promise(resolve=>server.close(resolve));}
  }
});
