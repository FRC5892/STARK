import assert from 'node:assert/strict';
import test from 'node:test';
import { decideAttendanceToggle } from '../apps/server/dist/attendance.js';
import { makeManualProof, verifyManualProof, studentIdentityRef } from '../apps/server/dist/kiosk-manual-proof.js';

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
    assert.ok(!Buffer.from(review.confirmation.split('.')[0],'base64url').toString().includes('student-fixture-id'));
  }
});
