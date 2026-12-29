import { z } from 'zod';
import type { createDatabase } from './database.js';
import { activationLock } from './transaction-locks.js';
import { decideAttendanceToggle, meetingDay, nextAttendanceAction, scanInputFields,scanTimeIssue,type LastAttendance } from './attendance-scan.js';
import { verifyManualProof, type ManualProof } from './kiosk-manual-proof.js';

type DB=ReturnType<typeof createDatabase>;
type TestSettings={testId:string|null;testExpiresAt:Date|null};
export const testDurationMs=30*60_000;
export function currentKioskTest(device:TestSettings,now=new Date()){
  return device.testId&&device.testExpiresAt&&device.testExpiresAt>now?
    {id:device.testId,expiresAt:device.testExpiresAt}:null;
}

const testBarcode=z.strictObject({
  ...scanInputFields,testId:z.uuid().transform(s=>s.toLowerCase()),
});
type RecordedOutcome='checked_in'|'checked_out'|'duplicate_scan';
type Result={outcome:RecordedOutcome|'test_ended'|'test_scan_expired'|'manual_expired'|'manual_changed';creditedTodayMs?:number}|
  {error:'invalid_input'|'not_authenticated'|'request_mismatch'};

type Tx=Parameters<Parameters<DB['transaction']>[0]>[0];
export async function latestTestEvent(tx:Tx,deviceId:string,testId:string,badge:string){
  const events=await tx.query(tx.raw.sql`
    SELECT id::text AS id, outcome, (extract(epoch from processed_at)*1000)::text AS ms FROM kiosk_test_scans
    WHERE device_id=${deviceId}::uuid AND test_id=${testId}::uuid AND badge=${badge}
      AND outcome IN ('checked_in','checked_out')
    ORDER BY processed_at DESC,id DESC LIMIT 1
  `.returnsRow({id:'pg/text@1',outcome:'pg/text@1',ms:'pg/text@1'}).build());
  return events[0];
}
export function testLastAttendance(last:Awaited<ReturnType<typeof latestTestEvent>>):LastAttendance|null{
  return last?{at:new Date(Number(last.ms)),open:last.outcome==='checked_in'}:null;
}

// Test receipts use only this device's isolated synthetic ledger. Do not read
// official sessions or expose any total after the test scope ends.
async function testCheckoutCredit(tx:Tx,deviceId:string,testId:string,badge:string,through:Date){
  const records=await tx.query(tx.raw.sql`
    SELECT outcome,(extract(epoch FROM processed_at)*1000)::text AS ms
    FROM kiosk_test_scans
    WHERE device_id=${deviceId}::uuid AND test_id=${testId}::uuid AND badge=${badge}
      AND outcome IN ('checked_in','checked_out') AND processed_at<=${through.toISOString()}::timestamptz
    ORDER BY processed_at,id
  `.returnsRow({outcome:'pg/text@1',ms:'pg/text@1'}).build());
  let total=0,started:number|null=null;
  for(const record of records){
    const at=new Date(Number(record.ms));
    if(record.outcome==='checked_in')started=at.getTime();
    else if(started!==null){
      if(meetingDay(new Date(started))===meetingDay(at)&&meetingDay(at)===meetingDay(through))total+=at.getTime()-started;
      started=null;
    }
  }
  return total;
}

export async function recordKioskTest(db:DB,credentialHash:string,input:unknown,clock=()=>new Date(),manual?:ManualProof):Promise<Result>{
  const parsed=testBarcode.safeParse(input);
  if(!parsed.success)return {error:'invalid_input'};
  const {requestId,testId,externalId:badge}=parsed.data;
  const capturedAt=new Date(parsed.data.capturedAt);
  return db.transaction(async tx=>{
    // Serialize with test start/end, revocation and other scans. This path
    // never uses roster, official attendance, or the singleton active slot.
    await activationLock(tx);
    const {KioskDevice,KioskTestScan}=tx.orm.public;
    const device=await KioskDevice.where({credentialHash}).first();
    if(!device||device.revokedAt)return {error:'not_authenticated'};
    const prior=await KioskTestScan.where({id:requestId}).first();
    if(prior){
      if(prior.deviceId!==device.id||prior.testId!==testId||prior.badge!==badge||
        prior.capturedAt.getTime()!==capturedAt.getTime())return {error:'request_mismatch'};
      const replayAt=clock();
      const creditedTodayMs=prior.outcome==='checked_out'&&currentKioskTest(device,replayAt)?.id===testId&&
        meetingDay(prior.processedAt)===meetingDay(replayAt)?
        await testCheckoutCredit(tx,device.id,testId,badge,prior.processedAt):undefined;
      return {outcome:prior.outcome as RecordedOutcome,...(creditedTodayMs===undefined?{}:{creditedTodayMs})};
    }

    const now=clock(), current=currentKioskTest(device,now);
    if(current?.id!==testId)return {outcome:'test_ended'};
    if(scanTimeIssue(capturedAt,now,now))return {outcome:'test_scan_expired'};
    const last=await latestTestEvent(tx,device.id,testId,badge);
    const priorAttendance=testLastAttendance(last);
    if(manual){
      const verified=verifyManualProof(manual,{deviceId:device.id,testId,externalId:badge,requestId},now,meetingDay(now));
      if('error' in verified)return {outcome:verified.error};
      const proof=verified.proof;
      // A cached pre-upgrade UI explicitly displayed an action. Honor that
      // old proof until it expires; new identity-only reviews never bind it.
      if('testId' in proof&&proof.action!==undefined&&
        (proof.previousId!==(last?.id??null)||proof.action!==nextAttendanceAction(priorAttendance,now)))
        return {outcome:'manual_changed'};
    }
    const outcome=decideAttendanceToggle(priorAttendance,capturedAt,now);
    if(outcome==='state_changed')return {outcome:'test_scan_expired'};
    await KioskTestScan.create({id:requestId,deviceId:device.id,testId,badge,capturedAt,processedAt:now,outcome});
    const creditedTodayMs=outcome==='checked_out'?await testCheckoutCredit(tx,device.id,testId,badge,now):undefined;
    return {outcome,...(creditedTodayMs===undefined?{}:{creditedTodayMs})};
  });
}
