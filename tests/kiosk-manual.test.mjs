import assert from 'node:assert/strict';
import test from 'node:test';
import { decideAttendanceToggle } from '../apps/server/dist/attendance.js';
import { scanTimeIssue } from '../apps/server/dist/attendance-scan.js';
import { studentIdSchema, studentIdFormSchema } from '../apps/server/dist/student-id-schema.js';
import { isStudentId,isTestStudentId,pilotIds,maskStudentId,kioskStudentLabel,displayStudentName,officialStudentName,adminStudentLabel,createServerClock } from '../packages/shared/dist/index.js';
import { makeManualProof, verifyManualProof, studentIdentityRef } from '../apps/server/dist/kiosk-manual-proof.js';
import { manualProofPlaintextBytes } from '../apps/server/dist/kiosk-manual-proof.js';

const base=new Date('2026-12-22T18:00:00Z'), at=n=>new Date(base.getTime()+n*1000);
test('the shared toggle decision suppresses duplicates and derives the action at commit',()=>{
  assert.equal(decideAttendanceToggle(null,at(0),at(0)),'checked_in');
  const open={at:at(1),open:true};
  assert.equal(decideAttendanceToggle(open,at(4),at(4)),'duplicate_scan');
  assert.equal(decideAttendanceToggle(open,at(7),at(7)),'checked_out');
  const closed={at:at(8),open:false};
  assert.equal(decideAttendanceToggle(closed,at(14),at(14)),'checked_in');
  assert.equal(decideAttendanceToggle(closed,at(7),at(14)),'state_changed');
  assert.equal(decideAttendanceToggle({at:at(-86400),open:true},at(0),at(0)),'checked_in');
});

test('the confirmation is opaque, tamper-evident and the same size whether or not a roster record exists',()=>{
  const key='synthetic-test-key', deviceId='3857e21b-97ba-4aca-b522-f10724aec698';
  const scopeId='72010de8-9229-4a82-9ab2-ee90c14a5f40', day='2026-12-22';
  const fields={deviceId,day,expiresAt:at(15).getTime()};
  const longest='9'.repeat(64);
  const variants=[
    {activationId:scopeId,externalId:'1234567',identityRef:null},
    {activationId:scopeId,externalId:'1234567',identityRef:studentIdentityRef('student-fixture-id',key)},
    {activationId:scopeId,externalId:longest,identityRef:studentIdentityRef('student-fixture-id',key)},
    {testId:scopeId,externalId:'1234567'},
    {testId:scopeId,externalId:longest,previousId:scopeId,action:'checked_out'},
  ];
  const reviews=variants.map(scope=>makeManualProof({...fields,...scope},key));
  const lengths=new Set(reviews.map(r=>r.confirmation.length));
  assert.equal(lengths.size,1,'every confirmation has one fixed length');
  for(const [i,review] of reviews.entries()){
    assert.match(review.confirmation,/^v2\.[A-Za-z0-9_-]+$/);
    const raw=Buffer.from(review.confirmation.slice(3),'base64url');
    assert.equal(raw.length,12+manualProofPlaintextBytes+16);
    for(const secret of [deviceId,scopeId,variants[i].externalId,day,'identityRef','null'])
      assert.ok(!raw.toString('latin1').includes(secret),'no readable payload');
    assert.ok(review.confirmation.length<=768);
    // The 64-digit IDs only show that the longest payload still fits the fixed size.
    if(variants[i].externalId===longest)continue;
    const expected={deviceId,externalId:variants[i].externalId,requestId:review.requestId,
      ...('testId' in variants[i]?{testId:scopeId}:{activationId:scopeId})};
    assert.ok(verifyManualProof({token:review.confirmation,key},expected,at(1),day).proof);
    // A different server key, a flipped byte or a truncated value cannot be read or forged.
    assert.deepEqual(verifyManualProof({token:review.confirmation,key:'other-synthetic-key'},expected,at(1),day),{error:'manual_expired'});
    const flipped=Buffer.from(raw);flipped[20]^=1;
    assert.deepEqual(verifyManualProof({token:'v2.'+flipped.toString('base64url'),key},expected,at(1),day),{error:'manual_expired'});
    assert.deepEqual(verifyManualProof({token:review.confirmation.slice(0,-4),key},expected,at(1),day),{error:'manual_expired'});
  }
  // Two reviews of the same input never repeat a value.
  const again=makeManualProof({...fields,...variants[0]},key);
  assert.notEqual(again.confirmation,reviews[0].confirmation);
});


test('one identity proof format binds the exact kiosk and mode without prescribing an action',()=>{
  const key='synthetic-test-key', deviceId='3857e21b-97ba-4aca-b522-f10724aec698';
  const scopeId='72010de8-9229-4a82-9ab2-ee90c14a5f40';
  const externalId='00000000001234', day='2026-12-22';
  const fields={deviceId,externalId,day,expiresAt:at(15).getTime()};
  const identityRef=studentIdentityRef('student-fixture-id',key);
  for(const scope of [{testId:scopeId},{activationId:scopeId,identityRef}]){
    const review=makeManualProof({...fields,...scope},key);
    const manual={token:review.confirmation,key};
    const expected={deviceId,externalId,requestId:review.requestId,...('testId' in scope?{testId:scopeId}:{activationId:scopeId})};
    const result=verifyManualProof(manual,expected,at(1),day);
    assert.ok(result.proof);
    assert.equal(result.proof.action,undefined);
    assert.deepEqual(verifyManualProof(manual,{...expected,externalId:'001'},at(1),day),{error:'manual_changed'});
    assert.deepEqual(verifyManualProof(manual,{deviceId,externalId,requestId:review.requestId,
      ...('testId' in scope?{activationId:scopeId}:{testId:scopeId})},at(1),day),{error:'manual_changed'});
    assert.deepEqual(verifyManualProof(manual,expected,at(15),day),{error:'manual_expired'});
    assert.deepEqual(verifyManualProof({...manual,token:'invalid'},expected,at(1),day),{error:'manual_expired'});
  }
});


test('student identity helpers preserve seven-digit strings and the display/privacy boundary',()=>{
  const student={externalId:'0012345',firstName:'Casey',preferredName:'CJ',lastName:'Sample'};
  assert.equal(displayStudentName(student),'CJ Sample');
  assert.equal(officialStudentName(student),'Casey Sample');
  assert.equal(displayStudentName({...student,preferredName:'   '}),'Casey Sample');
  const provisional={externalId:student.externalId,firstName:null,lastName:null,preferredName:null};
  assert.equal(adminStudentLabel(provisional),'ID 0012345');
  assert.equal(kioskStudentLabel(null,maskStudentId(provisional.externalId)),'ID ••••2345');
  assert.equal(kioskStudentLabel(null,provisional.externalId),'Name pending');
  // Masking still hides at least two digits of any stored ID.
  for(const [id,mask] of [['0','••••'],['09','••••'],['012','••••2'],['0123','••••23'],['01234','••••234'],['012345','••••2345'],['0012345','••••2345']])
    assert.equal(maskStudentId(id),mask);
  for(const id of ['0000000','0012345','9999999']){
    assert.equal(isStudentId(id),true);
    assert.equal(studentIdSchema.parse(id),id);
  }
  // Exactly seven ASCII digits: shorter, longer (including an Excel-stripped
  // leading zero) and non-digit values are rejected.
  for(const id of ['',123,1234567,'012345','00123456','１２３４５６７','[123456]','123 456','0'.repeat(64)]){
    assert.equal(isStudentId(id),false,String(id));
    assert.equal(studentIdSchema.safeParse(id).success,false);
  }
  // Sample badges are valid only in Test mode and the legacy pilot.
  assert.equal(isStudentId(pilotIds[0]),false);
  assert.equal(isTestStudentId(pilotIds[0]),true);
  assert.equal(isTestStudentId('0012345'),true);
  assert.equal(isTestStudentId('00000000009999'),false);
  assert.equal(studentIdSchema.safeParse(' 0012345 ').success,false);
  assert.equal(studentIdFormSchema.parse(' 0012345 '),'0012345');
});

test('scan freshness shares exact day and age boundaries without imposing live receipt time on Test',()=>{
  assert.equal(scanTimeIssue(at(-60),at(0),at(0)),null);
  assert.equal(scanTimeIssue(at(-60.001),at(0),at(0)),'scan_time');
  assert.equal(scanTimeIssue(at(5),at(0),at(0)),null);
  assert.equal(scanTimeIssue(at(5.001),at(0),at(0)),'scan_time');
  assert.equal(scanTimeIssue(at(6),at(0),at(8)),'scan_time');
  assert.equal(scanTimeIssue(at(6),at(8),at(8)),null);
  const tomorrow=new Date('2026-12-23T06:00:00Z');
  const yesterday=new Date(tomorrow.getTime()-1);
  assert.equal(scanTimeIssue(yesterday,yesterday,tomorrow),'meeting_day_changed');
  assert.equal(scanTimeIssue(tomorrow,yesterday,tomorrow),'meeting_day_changed');
});

test('kiosk scan time follows monotonic server clock and rejects unreliable initial samples',()=>{
  let elapsed=0;
  const server=Date.parse('2026-12-22T18:00:00.000Z');
  const clock=createServerClock(()=>elapsed);
  assert.equal(clock.now(),null,'no unsynchronized wall-clock fallback');
  assert.equal(clock.synced(),false);
  assert.equal(clock.observe(0,3500,String(server)),false);
  assert.equal(clock.now(),null);
  assert.equal(clock.observe(4000,4400,String(server+200)),true);
  elapsed=4400;
  assert.equal(clock.synced(),true);
  assert.equal(clock.now(),server+400);
  elapsed+=1000;
  assert.equal(clock.now(),server+1400);
  const received=new Date(clock.now()+300);
  assert.equal(scanTimeIssue(new Date(clock.now()),received,received),null);
  // Later slow, malformed and out-of-order samples cannot replace the anchor.
  assert.equal(clock.observe(elapsed,elapsed+3001,String(server+99999)),false);
  assert.equal(clock.observe(elapsed,elapsed+10,null),false);
  assert.equal(clock.observe(elapsed,elapsed+10,'not-time'),false);
  assert.equal(clock.observe(elapsed,elapsed-1,String(server)),false);
  assert.equal(clock.observe(3900,4200,String(server)),false);
  assert.equal(clock.now(),server+1400);
  assert.equal(clock.observe(elapsed,elapsed,String(server+1450)),true);
  assert.equal(clock.now(),server+1450);
});
