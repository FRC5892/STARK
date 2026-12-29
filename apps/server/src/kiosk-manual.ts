import {displayStudentName,pilotStudentName} from '@stark/shared';
import {recordBarcode} from './attendance.js';
import {meetingDay,nextAttendanceAction} from './attendance-scan.js';
import type { createDatabase } from './database.js';
import { currentKioskTest, latestTestEvent, recordKioskTest, testLastAttendance } from './kiosk-test.js';
import { manualConfirmationInput, manualFallbackKey, manualInput, makeManualProof, studentIdentityRef } from './kiosk-manual-proof.js';
import { activationLock, rosterLock } from './transaction-locks.js';

type DB=ReturnType<typeof createDatabase>;
const reviewLifetime=15_000;

// One identity-review contract; only the live scope may query the exact
// entered ID in the roster. Neither branch creates a record. newStudent says
// only that no record of any kind uses this ID, so confirming would create a
// provisional one; it reveals nothing a confirmation would not.
export async function previewKioskManual(db:DB,credentialHash:string,input:unknown,liveEnabled:boolean,
  clock=()=>new Date(),key:string|Buffer=manualFallbackKey,legacyTest=false){
  const parsed=manualInput.safeParse(input);
  if(!parsed.success)return {error:'invalid_input'} as const;
  const scope=parsed.data;
  const test='testId' in scope;
  if(legacyTest&&!test)return {error:'invalid_input'} as const;
  if(!test&&!liveEnabled)return {error:'forbidden'} as const;
  return db.transaction(async tx=>{
    if(!test)await rosterLock(tx);
    await activationLock(tx);
    const {KioskDevice,KioskActivation,Student}=tx.orm.public;
    const device=await KioskDevice.where({credentialHash}).first();
    if(!device||device.revokedAt)return {error:'not_authenticated'} as const;
    const now=clock(), current=currentKioskTest(device,now);
    const identity={deviceId:device.id,externalId:scope.externalId,day:meetingDay(now)};
    if(test){
      if(current?.id!==scope.testId)return {error:'test_ended'} as const;
      // Test never reads the roster: non-sample IDs rehearse the new-student label.
      const studentName=pilotStudentName(scope.externalId), newStudent=studentName===null;
      const proof={...identity,testId:scope.testId,expiresAt:Math.min(now.getTime()+reviewLifetime,current.expiresAt.getTime())};
      if(legacyTest){
        // Compatibility for cached bundles; the current UI never requests a predicted action.
        const last=await latestTestEvent(tx,device.id,scope.testId,scope.externalId);
        const action=nextAttendanceAction(testLastAttendance(last),now);
        return {...makeManualProof({...proof,previousId:last?.id??null,action},key),studentName,newStudent,action};
      }
      return {...makeManualProof(proof,key),studentName,newStudent};
    }
    if(current)return {error:'test_mode_active'} as const;
    const active=await KioskActivation.where({id:scope.activationId,deviceId:device.id,openSlot:'active'}).first();
    if(!active||active.closedAt)return {error:'activation_mismatch'} as const;
    const record=await Student.where({externalId:scope.externalId}).select('id','active','firstName','lastName','preferredName').first();
    const student=record?.active?record:null;
    const studentName=student?displayStudentName(student)||null:null;
    // An inactive record is not new: confirming it is rejected, as for a barcode.
    return {...makeManualProof({...identity,activationId:scope.activationId,expiresAt:now.getTime()+reviewLifetime,
      identityRef:student?studentIdentityRef(student.id,key):null},key),studentName,newStudent:!record};
  });
}

// A confirmed keypad entry uses the exact same transaction as a barcode.
// The proof binds identity and scope; the transaction determines the toggle.
export async function recordKioskManual(db:DB,credentialHash:string,input:unknown,liveEnabled:boolean,
  clock=()=>new Date(),key:string|Buffer=manualFallbackKey,legacyTest=false){
  const parsed=manualConfirmationInput.safeParse(input);
  if(!parsed.success)return {error:'invalid_input'} as const;
  const {confirmation,...payload}=parsed.data;
  if('testId' in payload)return recordKioskTest(db,credentialHash,payload,clock,{token:confirmation,key});
  if(legacyTest)return {error:'invalid_input'} as const;
  if(!liveEnabled)return {error:'forbidden'} as const;
  const result=await recordBarcode(db,credentialHash,payload,clock,{token:confirmation,key});
  switch(result.outcome){
    case 'invalid_input':case 'not_authenticated':case 'activation_mismatch':case 'request_mismatch':case 'test_mode_active':
      return {error:result.outcome};
    default:return result;
  }
}
