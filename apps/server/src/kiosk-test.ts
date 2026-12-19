import { z } from 'zod';
import { isPilotId } from '@stark/shared';
import type { createDatabase } from './database.js';
import { activationLock } from './transaction-locks.js';
import { duplicateScanMs, meetingDay } from './attendance.js';

type DB=ReturnType<typeof createDatabase>;
type TestSettings={testId:string|null;testExpiresAt:Date|null};
export const testDurationMs=30*60_000;
export function currentKioskTest(device:TestSettings,now=new Date()){
  return device.testId&&device.testExpiresAt&&device.testExpiresAt>now?
    {id:device.testId,expiresAt:device.testExpiresAt}:null;
}

const testBarcode=z.strictObject({
  requestId:z.uuid().transform(s=>s.toLowerCase()),testId:z.uuid().transform(s=>s.toLowerCase()),
  externalId:z.string().refine(isPilotId),capturedAt:z.iso.datetime({precision:3}),
});
type RecordedOutcome='checked_in'|'checked_out'|'duplicate_scan';
type Result={outcome:RecordedOutcome|'test_ended'|'test_scan_expired'}|
  {error:'invalid_input'|'not_authenticated'|'request_mismatch'};

export async function recordKioskTest(db:DB,credentialHash:string,input:unknown,clock=()=>new Date()):Promise<Result>{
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
    const events=await tx.query(tx.raw.sql`
      SELECT outcome, (extract(epoch from processed_at)*1000)::text AS ms FROM kiosk_test_scans
      WHERE device_id=${device.id}::uuid AND test_id=${testId}::uuid AND badge=${badge}
        AND outcome IN ('checked_in','checked_out')
      ORDER BY processed_at DESC LIMIT 1
    `.returnsRow({outcome:'pg/text@1',ms:'pg/text@1'}).build());
    const last=events[0];
    const lastAt=last?new Date(Number(last.ms)):null;
    const sameDay=!!lastAt&&meetingDay(lastAt)===meetingDay(now);
    const outcome:RecordedOutcome=sameDay&&lastAt&&now.getTime()-lastAt.getTime()<duplicateScanMs?'duplicate_scan':
      sameDay&&last?.outcome==='checked_in'?'checked_out':'checked_in';
    if(outcome!=='duplicate_scan'&&lastAt&&lastAt>capturedAt)return {outcome:'test_scan_expired'};
    await KioskTestScan.create({id:requestId,deviceId:device.id,testId,badge,capturedAt,processedAt:now,outcome});
    return {outcome};
  });
}
