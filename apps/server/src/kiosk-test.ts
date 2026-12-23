import { z } from 'zod';
import { isTestStudentId } from '@stark/shared';
import type { createDatabase } from './database.js';
import { activationLock } from './transaction-locks.js';
import { decideAttendanceToggle, meetingDay, nextAttendanceAction, type LastAttendance } from './attendance.js';
import { verifyManualProof, type ManualProof } from './kiosk-manual-proof.js';

type DB=ReturnType<typeof createDatabase>;
type TestSettings={testId:string|null;testExpiresAt:Date|null};
export const testDurationMs=30*60_000;
export function currentKioskTest(device:TestSettings,now=new Date()){
  return device.testId&&device.testExpiresAt&&device.testExpiresAt>now?
    {id:device.testId,expiresAt:device.testExpiresAt}:null;
}

const testBarcode=z.strictObject({
  requestId:z.uuid().transform(s=>s.toLowerCase()),testId:z.uuid().transform(s=>s.toLowerCase()),
  externalId:z.string().refine(isTestStudentId),capturedAt:z.iso.datetime({precision:3}),
});
type RecordedOutcome='checked_in'|'checked_out'|'duplicate_scan';
type Result={outcome:RecordedOutcome|'test_ended'|'test_scan_expired'|'manual_expired'|'manual_changed'}|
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
      return {outcome:prior.outcome as RecordedOutcome};
    }

    const now=clock(), current=currentKioskTest(device,now);
    if(current?.id!==testId)return {outcome:'test_ended'};
    const age=now.getTime()-capturedAt.getTime();
    if(age>60_000||age< -5_000||meetingDay(now)!==meetingDay(capturedAt))return {outcome:'test_scan_expired'};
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
    return {outcome};
  });
}
