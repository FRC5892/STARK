import assert from 'node:assert/strict';
import test from 'node:test';
import {once} from 'node:events';
import {request} from 'node:http';
import express from 'express';
import {createApp} from '../apps/server/dist/app.js';
import {createDatabase} from '../apps/server/dist/database.js';
import {createStudentAdmin} from '../apps/server/dist/student-admin.js';

const origin='http://localhost:3000';

test('student roster CSV requires confirmation, preserves IDs, and audits additive changes', async()=>{
  assert.ok(process.env.DATABASE_URL,'Use a disposable test database');
  const db=createDatabase(process.env.DATABASE_URL);
  const who=await db.orm.public.User.create({email:'roster-import-admin@example.test',role:'SYSTEM_ADMIN',
    googleSubject:'synthetic-roster-import-admin',displayName:'Sample Admin',active:true});
  const ids=['0074101','0074102','0074103'];
  const principal={id:who.id,email:who.email,displayName:who.displayName,role:who.role};
  const router=express.Router();
  router.use('/admin',(req,_res,next)=>{if(req.get('x-test-role')==='admin')req.user=principal;else if(req.get('x-test-role')==='mentor')req.user={...principal,role:'MENTOR'};next();});
  router.use('/admin/students',createStudentAdmin(db,origin));
  const server=createApp({checkDatabase:async()=>{},version:'test',assetsRoot:'/not-used',humanAuth:router}).listen(0,'127.0.0.1');
  await once(server,'listening');
  function call(path,{role,body,requestOrigin=origin,method=body===undefined?'GET':'POST'}={}){
    return new Promise((resolve,reject)=>{
      const headers={host:'localhost:3000',...(role?{'x-test-role':role}:{}),
        ...(method==='GET'?{}:{Origin:requestOrigin}),...(body===undefined?{}:{'Content-Type':'application/json'})};
      const req=request({host:'127.0.0.1',port:server.address().port,path:'/api/v1'+path,
        headers,method},r=>{
        let received='';r.setEncoding('utf8');r.on('data',chunk=>{received+=chunk;});
        r.on('end',()=>{
          try{assert.equal(r.headers['cache-control'],'no-store');resolve({status:r.statusCode,value:r.headers['content-type']?.startsWith('text/csv')?received:JSON.parse(received)});}
          catch(error){reject(error);}
        });
      });
      req.on('error',reject);req.end(body===undefined?undefined:JSON.stringify(body));
    });
  }
  const root='/admin/students';
  const admin=(path,body)=>call(root+path,{role:'admin',body});
  const header='Student ID,First name,Last name,Preferred name,Graduation year,Active\r\n';
  const fresh=ids[0]+',"Casey, Junior",Sample,\'=Synthetic,2030,true\r\n';
  const csv=header+fresh+ids[1]+',Provisional,Fixture,,2031,true\r\n'+ids[2]+',Don’t,Overwrite,,2032,true\r\n';
  try{
    assert.equal((await call(root+'/export.csv',{method:'POST'})).status,401);
    assert.equal((await call(root+'/export.csv',{role:'mentor',method:'POST'})).status,403);
    // A cross-site link (GET) or another origin cannot export or write an audit row.
    // GET now reaches the student-by-ID route, which rejects the path as an ID.
    assert.equal((await call(root+'/export.csv',{role:'admin'})).status,400);
    assert.equal((await call(root+'/export.csv',{role:'admin',method:'POST',requestOrigin:'https://wrong.test'})).status,403);
    assert.equal((await db.orm.public.DataTransferAudit.where({actorId:who.id,action:'ROSTER_CSV_EXPORT'}).all()).length,0);
    assert.equal((await call(root+'/import/preview',{role:'mentor',body:{csv}})).status,403);
    assert.equal((await call(root+'/import/confirm',{role:'mentor',body:{csv,revision:'a'.repeat(64),completeProvisional:true}})).status,403);
    assert.equal((await call(root,{role:'mentor'})).status,200);
    assert.equal((await call(root+'/import/preview',{role:'admin',body:{csv},requestOrigin:'https://wrong.test'})).status,403);
    const provisional=await db.orm.public.Student.create({externalId:ids[1],firstName:null,lastName:null,preferredName:null,graduationYear:null,active:true});
    const existing=await db.orm.public.Student.create({externalId:ids[2],firstName:'Existing',lastName:'Student',preferredName:null,graduationYear:2028,active:false});
    const missingYear=await admin('/import/preview',{csv:header+ids[0]+',Missing,Year,,,true\r\n'});
    assert.equal(missingYear.value.rows[0].action,'invalid');
    assert.match(missingYear.value.rows[0].detail,/required Graduation year/);
    assert.equal((await admin('/import/confirm',{csv:header+ids[0]+',Missing,Year,,,true\r\n',revision:missingYear.value.revision,completeProvisional:true})).status,400);
    assert.equal((await admin('/import/preview',{csv:'Student ID,First name,Last name\r\n'+ids[0]+',Missing,Year\r\n'})).status,400);
    const form={externalId:ids[0],firstName:'Missing',lastName:'Year',preferredName:null,active:true};
    assert.equal((await admin('',{...form,graduationYear:null})).status,400);
    assert.equal((await admin('',form)).status,400);
    assert.equal(await db.orm.public.Student.where({externalId:ids[0]}).first(),null);
    const preview=(await admin('/import/preview',{csv})).value;
    assert.deepEqual(preview.rows.map(r=>r.action),['add','complete','conflict']);
    assert.equal(await db.orm.public.Student.where({externalId:ids[0]}).first(),null);
    const duplicates=await admin('/import/preview',{csv:header+fresh+fresh});
    assert.deepEqual(duplicates.value.rows.map(r=>r.action),['invalid','invalid']);
    assert.equal((await admin('/import/confirm',{csv:header+fresh+fresh,revision:duplicates.value.revision,completeProvisional:false})).status,400);
    assert.equal((await admin('/import/preview',{csv:header+ids[0]+',"unterminated'})).status,400);
    // Student IDs are exactly seven digits, so an Excel-stripped leading zero or an extra digit is invalid.
    const wrongLength=await admin('/import/preview',{csv:header+ids[0].slice(1)+',Short,Fixture,,2030,true\r\n'+ids[0]+'9,Long,Fixture,,2030,true\r\n'});
    assert.deepEqual(wrongLength.value.rows.map(r=>r.action),['invalid','invalid']);
    assert.match(wrongLength.value.rows[0].detail,/^Check Student ID \(7 digits\)/);
    // A stripped ID that matches another row in the same file names that ID.
    const sameFile=await admin('/import/preview',{csv:header+fresh+ids[0].replace(/^0+/,'')+',Short,Fixture,,2030,true\r\n'});
    assert.deepEqual(sameFile.value.rows.map(r=>[r.action,r.detail]),[['add','Add new student'],['invalid','Check Student ID (7 digits) · Use '+ids[0]]]);
    const payload={csv,revision:preview.revision,completeProvisional:true};
    assert.equal((await admin('/import/confirm',{...payload,csv:csv.replace('Fixture','Changed')})).status,409);
    const concurrent=await Promise.all([admin('/import/confirm',payload),admin('/import/confirm',payload)]);
    assert.deepEqual(concurrent.map(r=>r.status).sort(),[200,409]);
    assert.deepEqual(concurrent.find(r=>r.status===200).value,{added:1,completed:1,skipped:1});
    const added=await db.orm.public.Student.where({externalId:ids[0]}).first();
    const updated=await db.orm.public.Student.where({externalId:ids[1]}).first();
    assert.equal(added.firstName,'Casey, Junior');
    assert.equal(added.preferredName,'=Synthetic');
    assert.equal(updated.id,provisional.id);
    assert.equal(updated.firstName,'Provisional');
    assert.equal((await db.orm.public.Student.where({id:existing.id}).first()).firstName,'Existing');
    assert.equal((await db.orm.public.StudentAudit.where({actorId:who.id}).all()).length,2);
    const archived=await db.orm.public.Student.create({externalId:ids[0],idSlot:null,firstName:'Former',lastName:'Student',graduationYear:2020,active:false});
    const oldEdit={externalId:ids[0],firstName:'Former',lastName:'Student',preferredName:null,graduationYear:2020,active:true,expectedUpdatedAt:archived.updatedAt.toISOString()};
    assert.equal((await call(root+'/'+archived.id,{role:'admin',method:'PATCH',body:oldEdit})).value.error,'id_released');
    assert.equal((await call(root+'/search',{role:'mentor',body:{search:ids[0],status:'all'}})).value.matched,2);
    const exported=await call(root+'/export.csv',{role:'admin',method:'POST'});
    assert.equal(exported.status,200);
    assert.ok(!exported.value.includes('Former'));
    const audit=await db.orm.public.DataTransferAudit.where({actorId:who.id}).all();
    assert.ok(audit.some(a=>a.action==='ROSTER_CSV_EXPORT'));
    assert.equal(audit.filter(a=>a.action==='ROSTER_CSV_IMPORT').length,1);
    assert.equal(audit.find(a=>a.action==='ROSTER_CSV_IMPORT').rowCount,2);
    assert.ok(exported.value.includes('"'+ids[0]+'","Casey, Junior","Sample","\'=Synthetic","2030","true"'));
    const roundTrip=await admin('/import/preview',{csv:exported.value});
    assert.deepEqual(roundTrip.value.rows.filter(row=>ids.includes(row.externalId)).map(row=>row.action),['unchanged','unchanged','unchanged']);
    // Opening the export in Excel and saving it strips leading zeros. Those IDs
    // are too short, so the rows are invalid, name the roster ID they match, and add no student.
    const stripped=ids.map(id=>id.replace(/^0+/,''));
    const excel=header+stripped[0]+',"Casey, Junior",Sample,,2030,true\r\n'+stripped[2]+',Existing,Student,,,false\r\n';
    const excelPreview=(await admin('/import/preview',{csv:excel})).value;
    assert.deepEqual(excelPreview.rows.map(r=>[r.action,r.detail]),[['invalid','Check Student ID (7 digits) · Use '+ids[0]],['invalid','Check Student ID (7 digits) · Use '+ids[2]]]);
    assert.equal((await admin('/import/confirm',{csv:excel,revision:excelPreview.revision,completeProvisional:false})).status,400);
    assert.equal(await db.orm.public.Student.where({externalId:stripped[0]}).first(),null);
    // The normal mentor roster is a bounded view, not a bulk transfer.
    const rosterIds=Array.from({length:30},(_,i)=>'009'+String(i).padStart(4,'0'));
    ids.push(...rosterIds);
    for(let i=0;i<rosterIds.length;i++)await db.orm.public.Student.create({externalId:rosterIds[i],firstName:'Paged',lastName:'Fixture '+String(i).padStart(2,'0'),active:true});
    const search=body=>call(root+'/search',{role:'mentor',body});
    const page1=await search({search:'Paged Fixture',status:'active',page:1,sort:'name'});
    assert.equal(page1.status,200,JSON.stringify(page1.value));
    assert.equal(page1.value.matched,30);assert.equal(page1.value.students.length,25);assert.equal(page1.value.hasMore,true);
    assert.equal(page1.value.students[0].lastName,'Fixture 00');
    assert.equal(page1.value.students[0].externalId,'••••0000');
    assert.ok(!JSON.stringify(page1.value).includes(rosterIds[0]));
    const page2=await search({search:'Paged Fixture',status:'active',page:2,sort:'name'});
    assert.equal(page2.value.students.length,5);assert.equal(page2.value.hasMore,false);
    for(const sort of ['name-desc','id-desc']){
      const reverse=await search({search:'Paged Fixture',status:'active',page:1,sort});
      assert.equal(reverse.status,200);
      assert.equal(reverse.value.students[0].lastName,'Fixture 29');
      assert.equal(reverse.value.students[0].externalId,'••••0029');
      const following=await search({search:'Paged Fixture',status:'active',page:2,sort});
      assert.equal(following.value.students.at(-1).lastName,'Fixture 00');
      assert.equal(new Set([...reverse.value.students,...following.value.students].map(s=>s.id)).size,30);
    }
    const exact=await search({search:rosterIds[29],status:'all',page:1,sort:'id'});
    assert.equal(exact.value.matched,1);assert.equal(exact.value.students[0].externalId,'••••0029');
    const detail=await call(root+'/'+exact.value.students[0].id,{role:'mentor'});
    assert.equal(detail.value.student.externalId,rosterIds[29]);
    assert.equal((await search({page:0})).status,400);

  }finally{
    await new Promise(resolve=>server.close(resolve));
    try{
      for(const externalId of ids){
        for(const student of await db.orm.public.Student.where({externalId}).all()){
          await db.orm.public.StudentAudit.where({studentId:student.id}).deleteAll();await db.orm.public.Student.where({id:student.id}).deleteFirst();
        }
      }
      await db.orm.public.DataTransferAudit.where({actorId:who.id}).deleteAll();
      await db.orm.public.User.where({id:who.id}).deleteFirst();
    }finally{await db.close();}
  }
});
