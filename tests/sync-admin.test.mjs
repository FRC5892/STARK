import assert from 'node:assert/strict';
import test from 'node:test';
import {once} from 'node:events';
import express from 'express';
import {createDatabase} from '../apps/server/dist/database.js';
import {createSyncAdmin} from '../apps/server/dist/sync-admin.js';

test('Sync configuration is an audited System Admin-only draft and cannot enable publication',async()=>{
  assert.ok(process.env.DATABASE_URL,'Use a disposable test database');
  const db=createDatabase(process.env.DATABASE_URL);
  const {Student,User,SheetSyncConnection,SheetSyncSeason,SheetSyncRun,DataTransferAudit}=db.orm.public;
  const origin='http://localhost:3000';
  const privateFixture=await Student.create({externalId:'09999999999999',firstName:'Private Fixture',lastName:'Not Exported'});
  const actor=await User.create({email:'sync-admin@example.test',googleSubject:'synthetic-sync-admin',role:'SYSTEM_ADMIN',displayName:'Sample Admin'});
  const app=express();
  app.use((req,_res,next)=>{const role=req.get('x-test-role');if(role)req.user={id:actor.id,role,email:actor.email,displayName:actor.displayName};next();});
  let checks=0,writes=0;
  const testedWorkbooks=[];
  let publications=[],result='published',pause,release,clockTime=new Date('2027-01-01T07:00:00Z');
  const clock=()=>clockTime;
  const serviceAccountEmail='stark-sync@fixture.iam.gserviceaccount.com';
  const secret=JSON.stringify({type:'service_account',client_email:serviceAccountEmail,private_key:'synthetic-private-key'});
  app.use('/sync',createSyncAdmin(db,origin,secret,async(value,id)=>{
    checks++;assert.equal(value,secret);assert.equal(id,'synthetic_workbook_123');return 'read_access_verified';
  },async(value,id)=>{writes++;assert.equal(value,secret);testedWorkbooks.push(id);return 'write_access_verified';},async(value,target,snapshot,verifyOnly)=>{
    assert.equal(value,secret);
    assert.equal(target.workbookId,'synthetic_workbook_123');
    publications.push({target,snapshot,verifyOnly});
    if(pause){const pending=pause;pause=null;await pending;}
    return result;
  },clock));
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
    assert.deepEqual(await (await call('/configuration')).json(),{draft:null,publicationAvailable:false,serviceAccountEmail,sample:null});
    for(const change of [{workbookUrl:'https://evil.test/spreadsheets/d/a/edit'},{workbookUrl:'https://docs.google.com@evil.test/spreadsheets/d/a/edit'},{seasonLabel:'Bad/Name'},{from:'2027-02-30'},{from:'2028-01-01'},{enabled:true},{credentialRef:'x'}]){
      assert.equal((await call('/configuration',{body:{...fixture,...change}})).status,400);
    }
    const unsaved=await call('/test-connection',{method:'POST',body:{workbookUrl:fixture.workbookUrl,expectedRevision:null,testWrite:true}});
    assert.equal(unsaved.status,200,await unsaved.clone().text());
    assert.deepEqual(await unsaved.json(),{result:'write_access_verified',revision:null});
    assert.deepEqual(testedWorkbooks,['synthetic_workbook_123']);
    assert.equal((await SheetSyncConnection.all()).length,0);
    assert.equal((await SheetSyncSeason.all()).length,0);
    assert.equal((await SheetSyncRun.all()).length,0);
    assert.equal((await DataTransferAudit.where({actorId:actor.id}).all()).length,0);
    const response=await call('/configuration',{body:fixture});
    assert.equal(response.status,200,await response.clone().text());
    assert.equal(response.headers.get('cache-control'),'no-store');
    const first=await response.json();
    assert.deepEqual(first.draft,{workbookUrl:'https://docs.google.com/spreadsheets/d/synthetic_workbook_123/edit',seasonLabel:'2027',from:fixture.from,to:fixture.to,revision:1});
    assert.equal(first.publicationAvailable,false);assert.equal(first.serviceAccountEmail,serviceAccountEmail);
    assert.equal(first.sample.state,'idle');assert.equal(first.sample.rosterTitle,'Read only - Sample roster');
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
    assert.equal(writes,1);
    const verified=await probe();
    assert.deepEqual(await verified.json(),{result:'read_access_verified',revision:1});
    assert.equal(checks,1);
    const write=await probe({body:{expectedRevision:1,testWrite:true,workbookUrl:'https://docs.google.com/spreadsheets/d/prospective_other_workbook/edit'}});
    assert.deepEqual(await write.json(),{result:'write_access_verified',revision:1});
    assert.equal(writes,2);
    assert.deepEqual(testedWorkbooks,['synthetic_workbook_123','prospective_other_workbook']);
    assert.deepEqual(await (await call('/configuration')).json(),first);
    assert.equal((await SheetSyncConnection.where({workbookId:'prospective_other_workbook'}).all()).length,0);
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
    const run=(options={})=>call('/sample-sync',{method:'POST',body:{expectedRevision:2,confirmSample:true},...options});
    assert.equal((await run({role:null})).status,401);
    assert.equal((await run({role:'MENTOR'})).status,403);
    assert.equal((await run({requestOrigin:'https://wrong.test'})).status,403);
    assert.equal((await run({body:{expectedRevision:2}})).status,400);
    assert.equal((await run({body:{expectedRevision:1,confirmSample:true}})).status,409);
    assert.equal(publications.length,0);
    // A request in flight has a durable run and blocks other writers/edits.
    pause=new Promise(resolve=>{release=resolve;});
    const request=run();
    // Wait for transport entry rather than relying on a fixed delay.
    const deadline=Date.now()+5000;
    while(publications.length===0&&Date.now()<deadline)await new Promise(r=>setTimeout(r,5));
    assert.equal(publications.length,1);
    const running=await (await call('/configuration')).json();
    assert.equal(running.sample.state,'running');
    assert.equal((await run()).status,409);
    assert.equal((await call('/configuration',{body:{...fixture,expectedRevision:2,seasonLabel:'Other'}})).status,409);
    release();
    const published=await request;assert.equal(published.status,200,await published.clone().text());
    const firstSample=await published.json();
    assert.equal(firstSample.result,'published');assert.equal(firstSample.sample.state,'succeeded');
    assert.equal(firstSample.sample.lastSuccessfulAt,clockTime.toISOString());
    assert.equal(publications[0].snapshot.roster.length,3);
    assert.equal(publications[0].snapshot.daily.length,2);
    assert.ok(publications[0].snapshot.roster.every(s=>s.lastName==='Sample'));
    assert.ok(!JSON.stringify(publications).includes(privateFixture.externalId));
    assert.ok(publications[0].target.seasonLabel.startsWith('STARK Sample'));
    assert.equal(publications[0].verifyOnly,false);
    const stored=(await SheetSyncRun.all())[0];
    assert.equal(stored.state,'succeeded');assert.equal(stored.mode,'sample');assert.equal(stored.attempt,1);
    assert.equal(stored.snapshotMarker,publications[0].target.marker);
    assert.equal(stored.rosterTabId,publications[0].target.rosterTabId);
    // Failure with an ambiguous batch result retains the previous success and
    // blocks config changes; the next click only reconciles the same marker.
    clockTime=new Date('2027-01-01T07:02:00Z');result='write_unconfirmed_editors';
    const uncertain=await run();assert.equal(uncertain.status,200);
    const unknown=await uncertain.json();assert.equal(unknown.sample.state,'unconfirmed');
    assert.equal(unknown.sample.error,'write_unconfirmed_editors');
    assert.equal(unknown.sample.lastSuccessfulAt,firstSample.sample.lastSuccessfulAt);
    assert.equal(publications[1].target.mode,'refresh');assert.equal(publications[1].target.previousMarker,stored.snapshotMarker);
    assert.equal((await call('/configuration',{body:{...fixture,expectedRevision:2}})).status,409);
    clockTime=new Date('2027-01-01T07:03:00Z');result='published';
    const recovered=await run({body:{expectedRevision:2,confirmSample:true,checkOnly:true}});assert.equal(recovered.status,200,await recovered.clone().text());
    const recoveredStatus=(await recovered.json()).sample;
    assert.equal(recoveredStatus.state,'succeeded');assert.equal(recoveredStatus.lastSuccessfulAt,'2027-01-01T07:02:00.000Z');
    assert.equal(publications[2].verifyOnly,true);
    assert.deepEqual(publications[2].target,publications[1].target);
    assert.deepEqual(publications[2].snapshot,publications[1].snapshot);
    assert.equal((await SheetSyncRun.all()).length,2);
    const alreadyRecovered=await run({body:{expectedRevision:2,confirmSample:true,checkOnly:true}});
    assert.equal(alreadyRecovered.status,200);assert.equal(publications.length,3);
    const after=await SheetSyncSeason.where({slot:'draft'}).first();
    assert.equal(after.lastPublishedAt,null);assert.equal(after.rosterTabId,null);assert.equal(after.state,'draft');
    assert.equal((await SheetSyncConnection.where({id:connection.id}).first()).enabled,false);
    const afterHistory=await(await call('/history')).json();
    assert.equal(afterHistory.logs.filter(r=>r.action==='SHEETS_SAMPLE_SUCCEEDED').length,2);
    assert.ok(!JSON.stringify(afterHistory).includes(stored.snapshotMarker));
    // An expired worker may have made a write just before crashing. Recovery
    // may check its marker, but never issue a second batch.
    clockTime=new Date('2027-01-01T07:04:00Z');result='write_unconfirmed';
    pause=new Promise(resolve=>{release=resolve;});
    const interrupted=run();
    const deadline2=Date.now()+5000;
    while(publications.length<4&&Date.now()<deadline2)await new Promise(r=>setTimeout(r,5));
    assert.equal(publications.length,4);
    clockTime=new Date('2027-01-01T07:06:00Z');result='published';
    const recoveredLease=await run();
    assert.equal(recoveredLease.status,200,await recoveredLease.clone().text());
    assert.equal(publications[4].verifyOnly,true);
    assert.deepEqual(publications[4].target,publications[3].target);
    release();
    assert.equal((await interrupted).status,409); // stale attempt cannot finalize
    assert.equal((await SheetSyncRun.all()).length,3);
    // A different saved season date range retains exactly the same sample
    // destination, even across the revision boundary.
    const modified=await call('/configuration',{body:{...fixture,to:'2027-01-02',seasonLabel:'New sample dates',expectedRevision:2}});
    assert.equal(modified.status,200,await modified.clone().text());
    assert.equal((await modified.json()).draft.revision,3);
    clockTime=new Date('2027-01-01T07:08:00Z');
    const resynced=await run({body:{expectedRevision:3,confirmSample:true}});
    assert.equal(resynced.status,200,await resynced.clone().text());
    assert.equal(publications[5].target.mode,'refresh');
    assert.equal(publications[5].target.previousMarker,publications[4].target.marker);
    assert.equal(publications[5].target.rosterTabId,publications[0].target.rosterTabId);
    assert.equal(publications[5].target.dailyHoursTabId,publications[0].target.dailyHoursTabId);
    assert.equal(publications[5].target.seasonId,publications[0].target.seasonId);
    assert.equal(publications[5].snapshot.to,'2027-01-02');
    assert.notEqual(publications[5].target.marker,publications[4].target.marker);

  }finally{
    await new Promise(resolve=>server.close(resolve));
    const connection=await SheetSyncConnection.where({workbookId:'synthetic_workbook_123'}).first();
    if(connection){await SheetSyncRun.where({connectionId:connection.id}).deleteAll();await SheetSyncSeason.where({connectionId:connection.id}).deleteAll();await SheetSyncConnection.where({id:connection.id}).deleteFirst();}
    await DataTransferAudit.where({actorId:actor.id}).deleteAll();
    await User.where({id:actor.id}).deleteFirst();
    await Student.where({id:privateFixture.id}).deleteFirst();
    await db.close();
  }
});

test('Live Admin routes require explicit school approval, exact audience, fresh scope and System Admin access',async()=>{
  const db=createDatabase(process.env.DATABASE_URL);
  const {Student,User,SheetSyncConnection,SheetSyncSeason,SheetSyncRun,DataTransferAudit}=db.orm.public;
  const origin='http://localhost:3000';
  const actor=await User.create({email:'live-admin@example.test',googleSubject:'synthetic-live-admin',role:'SYSTEM_ADMIN',displayName:'Sample Admin'});
  const student=await Student.create({externalId:'07777777777777',firstName:'Synthetic',lastName:'Student'});
  const workbookId='synthetic_live_admin';
  const approval={workbookId,ownerEmail:'owner@example.test',members:[{email:'reader@example.test',role:'reader'}]};
  let reads=0,writes=0,verification='audience_verified';
  const app=express();
  app.use((req,_res,next)=>{const role=req.get('x-test-role');if(role)req.user={id:actor.id,role,email:actor.email,displayName:actor.displayName};next();});
  app.use('/sync',createSyncAdmin(db,origin,undefined,undefined,undefined,undefined,()=>new Date('2027-01-02T08:00:00Z'),{
    discover:async(_credentials,id)=>{reads++;assert.equal(id,workbookId);return {approval};},
    verify:async(_credentials,id,value)=>{assert.equal(id,workbookId);assert.deepEqual(value,approval);return verification;},
    publish:async(_credentials,target,snapshot,approved,verifyOnly)=>{writes++;assert.deepEqual(approved,approval);assert.equal(target.workbookId,workbookId);assert.ok(snapshot.roster.some(s=>s.studentId===student.externalId));assert.equal(verifyOnly,false);return 'published';}
  }));
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port+'/sync';
  const call=(path,{role='SYSTEM_ADMIN',body,method=body?'POST':'GET',requestOrigin=origin}={})=>fetch(base+path,{method,headers:{...(role?{'x-test-role':role}:{}),...(body?{'Content-Type':'application/json',Origin:requestOrigin}:{})},body:body?JSON.stringify(body):undefined});
  try{
    const created=await call('/configuration',{method:'PUT',body:{workbookUrl:'https://docs.google.com/spreadsheets/d/'+workbookId+'/edit',seasonLabel:'2027',from:'2027-01-01',to:'2027-06-30',expectedRevision:null}});
    assert.equal(created.status,200,await created.clone().text());
    const configuration=await created.json();assert.equal(configuration.publicationAvailable,true);assert.equal(configuration.live,null);
    const draft=configuration.draft;
    const scope={kind:'draft',seasonId:draft.seasonId,expectedRevision:draft.revision};
    assert.equal((await call('/live/audience',{role:null,body:scope})).status,401);
    assert.equal((await call('/live/audience',{role:'MENTOR',body:scope})).status,403);
    assert.equal((await call('/live/audience',{body:scope,requestOrigin:'https://evil.test'})).status,403);
    assert.equal((await call('/live/audience',{body:{...scope,expectedRevision:99}})).status,409);
    assert.equal(reads,0);
    const discovered=await call('/live/audience',{body:scope});
    assert.equal(discovered.status,200);assert.deepEqual(await discovered.json(),{approval});assert.equal(discovered.headers.get('cache-control'),'no-store');
    const confirmation={seasonId:draft.seasonId,expectedRevision:draft.revision,approval,confirmFinal:false,confirmSchoolApproval:true};
    assert.equal((await call('/live/activate',{body:{...confirmation,confirmSchoolApproval:false}})).status,400);
    assert.equal((await call('/live/activate',{body:{...confirmation,seasonId:'266cd78b-12de-4cbb-9b84-6ca04052e494'}})).status,409);
    verification='audience_mismatch';assert.equal((await call('/live/activate',{body:confirmation})).status,409);
    verification='audience_verified';
    const activated=await call('/live/activate',{body:confirmation});assert.equal(activated.status,200,await activated.clone().text());
    const live=(await activated.json()).live;assert.equal(live.enabled,true);assert.equal(writes,0);assert.equal(live.lastSuccessfulAt,null);
    const config=await (await call('/configuration')).json();assert.equal(config.draft,null);assert.deepEqual(config.live,live);
    assert.ok(!JSON.stringify(config).includes(approval.ownerEmail));
    assert.equal((await call('/live/sync',{role:'MENTOR',body:{expectedRevision:live.revision}})).status,403);
    const sync=await call('/live/sync',{body:{expectedRevision:live.revision}});assert.equal(sync.status,200,await sync.clone().text());
    const synced=(await sync.json()).live;assert.equal(synced.state,'succeeded');assert.equal(writes,1);assert.ok(synced.lastSuccessfulAt);
    const paused=await call('/live/pause',{body:{expectedRevision:live.revision}});assert.equal(paused.status,200);
    const halted=(await paused.json()).live;assert.equal(halted.enabled,false);
    assert.equal((await call('/live/sync',{body:{expectedRevision:halted.revision}})).status,200);assert.equal(writes,1);
    const resumed=await call('/live/resume',{body:{expectedRevision:halted.revision,approval,confirmSchoolApproval:true}});assert.equal(resumed.status,200);
    assert.equal((await resumed.json()).live.enabled,true);
    const history=await (await call('/history')).json();
    assert.ok(history.logs.some(r=>r.action==='SHEETS_LIVE_SUCCEEDED'));assert.ok(!JSON.stringify(history).includes(student.externalId));
  }finally{
    await new Promise(resolve=>server.close(resolve));
    const connection=await SheetSyncConnection.where({workbookId}).first();
    if(connection){await SheetSyncRun.where({connectionId:connection.id}).deleteAll();await SheetSyncSeason.where({connectionId:connection.id}).deleteAll();await SheetSyncConnection.where({id:connection.id}).deleteFirst();}
    await DataTransferAudit.where({actorId:actor.id}).deleteAll();await User.where({id:actor.id}).deleteFirst();await Student.where({id:student.id}).deleteFirst();await db.close();
  }
});
