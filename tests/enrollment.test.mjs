import assert from 'node:assert/strict';
import test from 'node:test';
import {once} from 'node:events';
import {request} from 'node:http';
import {randomUUID} from 'node:crypto';
import express from 'express';
import {createApp} from '../apps/server/dist/app.js';
import {createDatabase} from '../apps/server/dist/database.js';
import {createEnrollmentAdmin,createPublicEnrollment} from '../apps/server/dist/enrollment.js';

const origin='http://localhost:3000';

test('temporary enrollment preserves provisional identity, avoids disclosure, and audits review', async()=>{
  assert.ok(process.env.DATABASE_URL,'Use a disposable test database');
  const db=createDatabase(process.env.DATABASE_URL);
  const who=await db.orm.public.User.create({email:'enrollment-mentor@example.test',role:'MENTOR',
    googleSubject:'synthetic-enrollment-mentor',displayName:'Sample Mentor',active:true});
  const ids=['0074001','0074002','0074003'];
  const principal={id:who.id,email:who.email,displayName:who.displayName,role:who.role};
  const router=express.Router();
  router.use('/admin',(req,_res,next)=>{if(req.get('x-test-mentor')==='yes')req.user=principal;next();});
  router.use('/admin/enrollment',createEnrollmentAdmin(db,origin));
  router.use('/enrollment',createPublicEnrollment(db,origin));
  const server=createApp({checkDatabase:async()=>{},version:'test',assetsRoot:'/not-used',humanAuth:router}).listen(0,'127.0.0.1');
  await once(server,'listening');
  function call(path,{mentor=false,body,requestOrigin=origin}={}){
    return new Promise((resolve,reject)=>{
      const headers={host:'localhost:3000',...(mentor?{'x-test-mentor':'yes'}:{}),
        ...(body===undefined?{}:{'Content-Type':'application/json',Origin:requestOrigin})};
      const req=request({host:'127.0.0.1',port:server.address().port,path:'/api/v1'+path,
        headers,method:body===undefined?'GET':'POST'},r=>{
        let received='';r.setEncoding('utf8');r.on('data',chunk=>{received+=chunk;});
        r.on('end',()=>{
          try{assert.equal(r.headers['cache-control'],'no-store');resolve({status:r.statusCode,value:JSON.parse(received)});}
          catch(error){reject(error);}
        });
      });
      req.on('error',reject);req.end(body===undefined?undefined:JSON.stringify(body));
    });
  }
  const admin=(path,body)=>call('/admin/enrollment'+path,{mentor:true,body});
  const publicCall=(path,body)=>call('/enrollment'+path,{body});
  const drafts=[{externalId:ids[0],firstName:'First',lastName:'Synthetic',preferredName:null,graduationYear:2030},
    {externalId:ids[1],firstName:'Casey',lastName:'Fixture',preferredName:'C',graduationYear:2029}];
  let sessionId,reuseSessionId,maxSessionId;
  try{
    assert.equal((await call('/admin/enrollment/sessions')).status,401);
    assert.equal((await call('/admin/enrollment/sessions/open')).status,401);
    const pendingBaseline=(await admin('/sessions/open')).value.pendingReviewCount;
    assert.equal((await call('/admin/enrollment/sessions',{mentor:true,body:{name:'Wrong origin',expiresInHours:24},requestOrigin:'https://wrong.test'})).status,403);
    for(const hours of [0,169,24.5])assert.equal((await admin('/sessions',{name:'Invalid duration',expiresInHours:hours})).status,400);
    const maxStart=Date.now();
    const maximum=await admin('/sessions',{name:'Synthetic maximum duration',expiresInHours:168});
    assert.equal(maximum.status,201,JSON.stringify(maximum.value));
    maxSessionId=maximum.value.session.id;
    assert.ok(Date.parse(maximum.value.session.expiresAt)>=maxStart+168*3600000);
    assert.ok(Date.parse(maximum.value.session.expiresAt)<=Date.now()+168*3600000);
    assert.equal((await admin('/sessions/'+maxSessionId+'/close',{})).status,200);
    const createStart=Date.now();
    const create=await admin('/sessions',{name:'Synthetic January',expiresInHours:72});
    assert.equal(create.status,201,JSON.stringify(create.value));
    sessionId=create.value.session.id;
    assert.ok(Date.parse(create.value.session.expiresAt)>=createStart+72*3600000);
    assert.ok(Date.parse(create.value.session.expiresAt)<=Date.now()+72*3600000);
    const token=create.value.token;
    assert.match(token,/^[A-Za-z0-9_-]{43}$/);
    const list=await admin('/sessions');
    assert.ok(list.value.sessions.some(s=>s.id===sessionId));
    assert.ok(!JSON.stringify(list.value).includes(token));
    const open=await admin('/sessions/open');
    assert.equal(open.status,200);
    assert.deepEqual(open.value.sessions.find(s=>s.id===sessionId),{id:sessionId,name:create.value.session.name,expiresAt:create.value.session.expiresAt,enrolledCount:0});
    assert.ok(!JSON.stringify(open.value).includes(token));
    assert.deepEqual(Object.keys(open.value),['sessions','pendingReviewCount']);
    assert.equal(open.value.pendingReviewCount,pendingBaseline);
    await db.orm.public.EnrollmentSession.where({id:sessionId}).updateFirst({expiresAt:new Date(Date.now()-60_000)});
    assert.ok(!(await admin('/sessions/open')).value.sessions.some(s=>s.id===sessionId));
    assert.equal((await publicCall('/session',{token})).status,404);
    assert.equal((await admin('/sessions/'+sessionId+'/replace-link',{})).status,404);
    await db.orm.public.EnrollmentSession.where({id:sessionId}).updateFirst({expiresAt:new Date(create.value.session.expiresAt)});
    assert.deepEqual((await publicCall('/session',{token})).value,{name:'Synthetic January',expiresAt:create.value.session.expiresAt});
    assert.equal((await publicCall('/session',{token:'z'.repeat(43)})).status,404);
    const provisional=await db.orm.public.Student.create({externalId:ids[1],firstName:null,lastName:null,preferredName:null,graduationYear:null,active:true});
    const fresh={...drafts[0],token,requestId:randomUUID()};
    // Malformed public traffic must not spend the valid QR's allowance.
    for(let i=0;i<121;i++)assert.equal((await publicCall('/submit',{})).status,400);

    const concurrent=await Promise.all([publicCall('/submit',fresh),publicCall('/submit',{...fresh,requestId:randomUUID()}),publicCall('/submit',fresh)]);
    // Identical, generic responses must not disclose whether the ID is known.
    assert.equal(concurrent[0].status,202);
    assert.deepEqual(Object.keys(concurrent[0].value),['message']);
    assert.equal(typeof concurrent[0].value.message,'string');
    assert.ok(concurrent[0].value.message.trim());
    for(const result of concurrent)assert.deepEqual(result,concurrent[0]);
    assert.equal((await publicCall('/submit',{...drafts[0],externalId:null,token,requestId:randomUUID()})).status,400);
    // An unverified QR link cannot create an active student. Concurrent
    // identical submissions collapse into one review.
    assert.equal((await db.orm.public.Student.where({externalId:ids[0]}).all()).length,0);
    const newPending=(await admin('/sessions')).value.pending.filter(s=>s.sessionId===sessionId);
    assert.equal(newPending.length,1);
    assert.equal(newPending[0].reason,'new');
    assert.equal((await admin('/sessions/open')).value.sessions.find(s=>s.id===sessionId).enrolledCount,0);
    assert.equal((await admin('/submissions/'+newPending[0].id+'/review',{decision:'approve',...drafts[0],expectedStudentId:null,expectedUpdatedAt:null})).status,200);
    assert.deepEqual(await publicCall('/submit',{...fresh,requestId:randomUUID()}),concurrent[0]);

    for(const payload of [drafts[1],{...drafts[0],externalId:ids[2]}]){
      assert.deepEqual(await publicCall('/submit',{...payload,token,requestId:randomUUID()}),concurrent[0]);
    }
    const pending=(await admin('/sessions')).value.pending.filter(s=>s.sessionId===sessionId);
    assert.deepEqual(pending.map(s=>s.reason).sort(),['possible_duplicate','provisional']);
    assert.equal((await admin('/sessions/open')).value.sessions.find(s=>s.id===sessionId).enrolledCount,1,'Duplicate submissions and pending reviews must not increase the count');
    const item=pending.find(s=>s.reason==='provisional');
    assert.ok((await admin('/sessions')).value.activity.some(x=>x.status==='unchanged'));
    assert.equal(item.current.id,provisional.id);
    assert.equal(item.current.firstName,null);
    const replace=await admin('/sessions/'+sessionId+'/replace-link',{});
    assert.equal(replace.status,200);
    assert.equal((await publicCall('/session',{token})).status,404);
    assert.deepEqual((await publicCall('/session',{token:replace.value.token})).value,{name:'Synthetic January',expiresAt:create.value.session.expiresAt});
    assert.equal((await admin('/sessions/'+sessionId+'/close',{})).status,200);
    assert.ok(!(await admin('/sessions/open')).value.sessions.some(s=>s.id===sessionId));
    assert.equal((await admin('/sessions/open')).value.pendingReviewCount,pendingBaseline+2,'Reviews remain visible after closure');
    assert.equal((await publicCall('/submit',{...drafts[0],token:replace.value.token,requestId:randomUUID()})).status,404);
    const decision={decision:'approve',...drafts[1],expectedStudentId:provisional.id,expectedUpdatedAt:item.current.updatedAt};
    const stale=await admin('/submissions/'+item.id+'/review',{...decision,expectedUpdatedAt:'2025-01-01T00:00:00.000Z'});
    assert.equal(stale.status,409);
    assert.equal((await admin('/submissions/'+item.id+'/review',decision)).status,200);
    const updated=await db.orm.public.Student.where({externalId:ids[1]}).first();
    assert.equal(updated.id,provisional.id);
    assert.equal(updated.firstName,'Casey');
    assert.equal((await admin('/submissions/'+item.id+'/review',decision)).status,409);
    assert.ok(await db.orm.public.StudentAudit.where({studentId:provisional.id,action:'ENROLLMENT_UPDATED'}).first());
    const duplicate=pending.find(s=>s.reason==='possible_duplicate');
    assert.equal((await admin('/submissions/'+duplicate.id+'/review',{decision:'reject'})).status,200);
    assert.equal((await admin('/sessions')).value.sessions.find(s=>s.id===sessionId).enrolledCount,2,'Approved distinct students count; rejected submissions do not');
    assert.equal((await admin('/sessions/open')).value.pendingReviewCount,pendingBaseline);
    assert.equal((await db.orm.public.Student.where({externalId:ids[0]}).all()).length,1);
    // Reused school ID: distinct name and class, explicit mentor approval,
    // active owner must first be made inactive. Prior attendance stays put.
    const original=await db.orm.public.Student.where({externalId:ids[0],idSlot:'assigned'}).first();
    const originalSession=await db.orm.public.AttendanceSession.create({studentId:original.id,meetingDay:'2027-01-02',
      checkInAt:new Date('2027-01-02T18:00:00Z'),checkOutAt:new Date('2027-01-02T19:00:00Z'),creditedMs:3600000n});
    const reuse=await admin('/sessions',{name:'Synthetic ID reuse',expiresInHours:24});
    reuseSessionId=reuse.value.session.id;
    const successor={externalId:ids[0],firstName:'Different',lastName:'Student',preferredName:null,graduationYear:2035};
    assert.equal((await publicCall('/submit',{...successor,graduationYear:null,token:reuse.value.token,requestId:randomUUID()})).status,400);
    assert.equal((await publicCall('/submit',{...successor,token:reuse.value.token,requestId:randomUUID()})).status,202);
    let collision=(await admin('/sessions')).value.pending.find(s=>s.sessionId===reuseSessionId);
    assert.equal(collision.reason,'id_conflict');
    const approve=()=>({decision:'approve',...successor,expectedStudentId:original.id,expectedUpdatedAt:collision.current.updatedAt});
    assert.equal((await admin('/submissions/'+collision.id+'/review',approve())).value.error,'active_id_conflict');
    assert.equal((await db.orm.public.Student.where({externalId:ids[0]}).all()).length,1);
    await db.orm.public.Student.where({id:original.id}).updateFirst({active:false});
    assert.equal((await admin('/submissions/'+collision.id+'/review',approve())).value.error,'stale_student');
    collision=(await admin('/sessions')).value.pending.find(s=>s.sessionId===reuseSessionId);
    assert.equal((await admin('/submissions/'+collision.id+'/review',approve())).status,200);
    const old=await db.orm.public.Student.where({id:original.id}).first();
    const newStudent=await db.orm.public.Student.where({externalId:ids[0],idSlot:'assigned'}).first();
    assert.equal(old.idSlot,null);assert.equal(old.active,false);assert.equal(old.firstName,drafts[0].firstName);
    assert.notEqual(newStudent.id,old.id);assert.equal(newStudent.graduationYear,2035);
    assert.equal((await db.orm.public.AttendanceSession.where({id:originalSession.id}).first()).studentId,original.id);
    assert.equal((await db.orm.public.AttendanceSession.where({studentId:newStudent.id}).all()).length,0);
    assert.ok(await db.orm.public.StudentAudit.where({studentId:old.id,action:'ID_RELEASED'}).first());
    assert.ok(await db.orm.public.StudentAudit.where({studentId:newStudent.id,action:'ENROLLMENT_APPROVED'}).first());
    const {loadSeasonalSnapshot}=await import('../apps/server/dist/sheets-snapshot.js');
    const seasonal=await loadSeasonalSnapshot(db,'2027-01-01','2027-02-01');
    const pair=seasonal.roster.filter(s=>s.studentId===ids[0]);assert.equal(pair.length,2);
    assert.notEqual(pair[0].recordKey,pair[1].recordKey);
    assert.equal(seasonal.daily.find(d=>d.studentId===ids[0]).recordKey,pair.find(s=>!s.active).recordKey);
    await admin('/sessions/'+reuseSessionId+'/close',{});

    assert.equal((await call('/admin/enrollment/history?page=1')).status,401);
    assert.equal((await admin('/history?page=100001')).status,400);
    // Older pages extend beyond the old 150-record cap, retaining the
    // original session's name even when it isn't in the recent sessions list.
    for(let i=0;i<151;i++)await db.orm.public.EnrollmentSubmission.create({
      sessionId,requestId:randomUUID(),firstName:'History',lastName:'Fixture',
      reason:'paging_fixture',status:'rejected',submittedAt:new Date('2025-01-01T00:00:00Z'),
    });
    const idsSeen=[];
    let more=true;
    for(let page=1;more&&page<=20;page++){
      const response=await admin('/history?page='+page);
      assert.equal(response.status,200,JSON.stringify(response.value));
      assert.ok(response.value.logs.length<=25);
      for(const row of response.value.logs)if(row.sessionId===sessionId){
        assert.equal(row.sessionName,'Synthetic January');
        assert.ok(!('externalId' in row));
        idsSeen.push(row.id);
      }
      more=response.value.hasMore;
    }
    assert.equal(more,false);
    assert.equal(new Set(idsSeen).size,idsSeen.length);
    assert.ok(idsSeen.length>150);

    assert.equal(await db.orm.public.Student.where({externalId:ids[2]}).first(),null);
  }finally{
    await new Promise(resolve=>server.close(resolve));
    try{
      for(const id of [sessionId,reuseSessionId,maxSessionId].filter(Boolean)){
        await db.orm.public.EnrollmentSubmission.where({sessionId:id}).deleteAll();
        await db.orm.public.EnrollmentSession.where({id}).deleteFirst();
      }
      for(const externalId of ids){
        for(const student of await db.orm.public.Student.where({externalId}).all()){
          await db.orm.public.AttendanceSession.where({studentId:student.id}).deleteAll();
          await db.orm.public.StudentAudit.where({studentId:student.id}).deleteAll();
          await db.orm.public.Student.where({id:student.id}).deleteFirst();
        }
      }
      await db.orm.public.User.where({id:who.id}).deleteFirst();
    }finally{await db.close();}
  }
});
