import assert from 'node:assert/strict';
import test from 'node:test';
import {once} from 'node:events';
import express from 'express';
import {createDatabase} from '../apps/server/dist/database.js';
import {createSyncAdmin} from '../apps/server/dist/sync-admin.js';

test('Sync configuration is an audited System Admin-only draft and cannot enable publication',async()=>{
  assert.ok(process.env.DATABASE_URL,'Use a disposable test database');
  const db=createDatabase(process.env.DATABASE_URL);
  const {User,SheetSyncConnection,SheetSyncSeason,SheetSyncRun,DataTransferAudit}=db.orm.public;
  const origin='http://localhost:3000';
  const actor=await User.create({email:'sync-admin@example.test',googleSubject:'synthetic-sync-admin',role:'SYSTEM_ADMIN',displayName:'Sample Admin'});
  const app=express();
  app.use((req,_res,next)=>{const role=req.get('x-test-role');if(role)req.user={id:actor.id,role,email:actor.email,displayName:actor.displayName};next();});
  let checks=0,writes=0;
  const serviceAccountEmail='stark-sync@fixture.iam.gserviceaccount.com';
  const secret=JSON.stringify({type:'service_account',client_email:serviceAccountEmail,private_key:'synthetic-private-key'});
  app.use('/sync',createSyncAdmin(db,origin,secret,async(value,id)=>{
    checks++;assert.equal(value,secret);assert.equal(id,'synthetic_workbook_123');return 'read_access_verified';
  },async(value,id)=>{writes++;assert.equal(value,secret);assert.equal(id,'synthetic_workbook_123');return 'write_access_verified';}));
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port+'/sync';
  const call=(path,{role='SYSTEM_ADMIN',body,requestOrigin=origin,method=body?'PUT':'GET'}={})=>fetch(base+path,{method,headers:{...(role?{'x-test-role':role}:{}),...(body?{'Content-Type':'application/json',Origin:requestOrigin}:{})},body:body?JSON.stringify(body):undefined});
  const fixture={workbookUrl:'https://docs.google.com/spreadsheets/d/synthetic_workbook_123/edit?usp=sharing',seasonLabel:'2027',from:'2027-01-01',to:'2027-06-30',expectedRevision:null};
  try{
    assert.equal((await call('/configuration',{role:null})).status,401);
    assert.equal((await call('/configuration',{role:'MENTOR'})).status,403);
    assert.equal((await call('/configuration',{role:'MENTOR',body:fixture})).status,403);
    assert.equal((await call('/history',{role:'MENTOR'})).status,403);
    assert.equal((await call('/configuration',{body:fixture,requestOrigin:'https://wrong.test'})).status,403);
    assert.deepEqual(await (await call('/configuration')).json(),{draft:null,publicationAvailable:false,serviceAccountEmail});
    for(const change of [{workbookUrl:'https://evil.test/spreadsheets/d/a/edit'},{workbookUrl:'https://docs.google.com@evil.test/spreadsheets/d/a/edit'},{seasonLabel:'Bad/Name'},{from:'2027-02-30'},{from:'2028-01-01'},{enabled:true},{credentialRef:'x'}]){
      assert.equal((await call('/configuration',{body:{...fixture,...change}})).status,400);
    }
    const response=await call('/configuration',{body:fixture});
    assert.equal(response.status,200,await response.clone().text());
    assert.equal(response.headers.get('cache-control'),'no-store');
    const first=await response.json();
    assert.deepEqual(first,{draft:{workbookUrl:'https://docs.google.com/spreadsheets/d/synthetic_workbook_123/edit',seasonLabel:'2027',from:fixture.from,to:fixture.to,revision:1},publicationAvailable:false,serviceAccountEmail});
    assert.deepEqual(await (await call('/configuration')).json(),first);
    assert.ok(!JSON.stringify(first).includes('synthetic-private-key'));
    const probe=(options={})=>call('/test-connection',{method:'POST',body:{expectedRevision:1},...options});
    assert.equal((await probe({role:null})).status,401);
    assert.equal((await probe({role:'MENTOR'})).status,403);
    assert.equal((await probe({requestOrigin:'https://wrong.test'})).status,403);
    assert.equal((await probe({body:{expectedRevision:1,workbookUrl:'https://evil.test'}})).status,400);
    assert.equal((await probe({body:{expectedRevision:99}})).status,409);
    assert.equal(checks,0);
    assert.equal((await probe({role:'MENTOR',body:{expectedRevision:1,testWrite:true}})).status,403);
    assert.equal((await probe({requestOrigin:'https://wrong.test',body:{expectedRevision:1,testWrite:true}})).status,403);
    assert.equal((await probe({body:{expectedRevision:99,testWrite:true}})).status,409);
    assert.equal(writes,0);
    const verified=await probe();
    assert.deepEqual(await verified.json(),{result:'read_access_verified',revision:1});
    assert.equal(checks,1);
    const write=await probe({body:{expectedRevision:1,testWrite:true}});
    assert.deepEqual(await write.json(),{result:'write_access_verified',revision:1});
    assert.equal(writes,1);
    assert.equal(verified.headers.get('cache-control'),'no-store');
    const connection=await SheetSyncConnection.where({workbookId:'synthetic_workbook_123'}).first();
    assert.equal(connection.enabled,false);
    assert.equal(connection.credentialRef,null);
    const season=await SheetSyncSeason.where({slot:'draft'}).first();
    assert.equal(season.state,'draft');
    assert.equal(season.rosterTabId,null);
    assert.equal(season.dailyHoursTabId,null);
    assert.equal(season.lastPublishedAt,null);
    assert.equal((await SheetSyncRun.all()).length,0);
    const changes={...fixture,seasonLabel:'2027 Season',expectedRevision:1};
    const concurrent=await Promise.all([call('/configuration',{body:changes}),call('/configuration',{body:changes})]);
    assert.deepEqual(concurrent.map(r=>r.status).sort(),[200,409]);
    const second=await (await call('/configuration')).json();
    assert.equal(second.draft.revision,2);
    assert.equal(second.draft.seasonLabel,'2027 Season');
    assert.equal((await SheetSyncConnection.where({workbookId:'synthetic_workbook_123'}).all()).length,1);
    assert.equal((await SheetSyncSeason.where({slot:'draft'}).all()).length,1);
    const history=await (await call('/history?page=1')).json();
    assert.equal(history.logs.length,2);
    assert.ok(history.logs.every(a=>a.actor==='Sample Admin'&&a.action==='SHEETS_DRAFT_SAVED'&&a.from==='2027-01-01'));
    assert.ok(!JSON.stringify(history).includes('synthetic_workbook_123'));
    assert.equal((await call('/history?page=0')).status,400);
  }finally{
    await new Promise(resolve=>server.close(resolve));
    const connection=await SheetSyncConnection.where({workbookId:'synthetic_workbook_123'}).first();
    if(connection){await SheetSyncSeason.where({connectionId:connection.id}).deleteAll();await SheetSyncConnection.where({id:connection.id}).deleteFirst();}
    await DataTransferAudit.where({actorId:actor.id}).deleteAll();
    await User.where({id:actor.id}).deleteFirst();
    await db.close();
  }
});
