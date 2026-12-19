import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { isTestStudentId } from '@stark/shared';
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
  externalId:z.string().refine(isTestStudentId),capturedAt:z.iso.datetime({precision:3}),
});
const manualInput=testBarcode.pick({testId:true,externalId:true});
const manualConfirm=testBarcode.extend({confirmation:z.string().max(768)});
const confirmationMs=15_000;
const fallbackKey=randomBytes(32);
const confirmationData=z.strictObject({
  deviceId:z.uuid(),testId:z.uuid(),requestId:z.uuid(),externalId:z.string().refine(isTestStudentId),
  previousId:z.uuid().nullable(),action:z.enum(['checked_in','checked_out']),day:z.string(),expiresAt:z.number().int(),
});
type Confirmation=z.infer<typeof confirmationData>;
type RecordedOutcome='checked_in'|'checked_out'|'duplicate_scan';
type Result={outcome:RecordedOutcome|'test_ended'|'test_scan_expired'|'test_manual_expired'|'test_manual_changed'}|
  {error:'invalid_input'|'not_authenticated'|'request_mismatch'};

function sign(value:string,key:string|Buffer){
  return createHmac('sha256',key).update('stark:kiosk-test-confirmation:v1:').update(value).digest();
}
function issue(data:Confirmation,key:string|Buffer){
  const value=Buffer.from(JSON.stringify(data)).toString('base64url');
  return value+'.'+sign(value,key).toString('base64url');
}
function read(value:string,key:string|Buffer){
  const parts=value.split('.');
  if(parts.length!==2||!parts[0]||!parts[1])return null;
  const actual=Buffer.from(parts[1],'base64url'), expected=sign(parts[0],key);
  if(actual.length!==expected.length||!timingSafeEqual(actual,expected))return null;
  try{
    const data=confirmationData.safeParse(JSON.parse(Buffer.from(parts[0],'base64url').toString()));
    return data.success?data.data:null;
  }catch{return null;}
}

type Tx=Parameters<Parameters<DB['transaction']>[0]>[0];
async function latestTestEvent(tx:Tx,deviceId:string,testId:string,badge:string){
  const events=await tx.query(tx.raw.sql`
    SELECT id::text AS id, outcome, (extract(epoch from processed_at)*1000)::text AS ms FROM kiosk_test_scans
    WHERE device_id=${deviceId}::uuid AND test_id=${testId}::uuid AND badge=${badge}
      AND outcome IN ('checked_in','checked_out')
    ORDER BY processed_at DESC,id DESC LIMIT 1
  `.returnsRow({id:'pg/text@1',outcome:'pg/text@1',ms:'pg/text@1'}).build());
  return events[0];
}
function proposed(last:Awaited<ReturnType<typeof latestTestEvent>>,now:Date){
  const sameDay=!!last&&meetingDay(new Date(Number(last.ms)))===meetingDay(now);
  return sameDay&&last?.outcome==='checked_in'?'checked_out' as const:'checked_in' as const;
}

export async function previewKioskTestManual(db:DB,credentialHash:string,input:unknown,clock=()=>new Date(),key:string|Buffer=fallbackKey){
  const parsed=manualInput.safeParse(input);
  if(!parsed.success)return {error:'invalid_input'} as const;
  const {testId,externalId}=parsed.data;
  return db.transaction(async tx=>{
    await activationLock(tx);
    const device=await tx.orm.public.KioskDevice.where({credentialHash}).first();
    if(!device||device.revokedAt)return {error:'not_authenticated'} as const;
    const now=clock(), current=currentKioskTest(device,now);
    if(current?.id!==testId)return {error:'test_ended'} as const;
    const last=await latestTestEvent(tx,device.id,testId,externalId);
    const requestId=randomUUID(), action=proposed(last,now);
    const expiresAt=Math.min(now.getTime()+confirmationMs,current.expiresAt.getTime());
    return {requestId,action,expiresAt:new Date(expiresAt).toISOString(),confirmation:issue({
      deviceId:device.id,testId,requestId,externalId,action,previousId:last?.id??null,day:meetingDay(now),expiresAt,
    },key)};
  });
}

export function recordKioskTestManual(db:DB,credentialHash:string,input:unknown,clock=()=>new Date(),key:string|Buffer=fallbackKey){
  const parsed=manualConfirm.safeParse(input);
  if(!parsed.success)return Promise.resolve({error:'invalid_input'} as const);
  const {confirmation,...payload}=parsed.data;
  return recordKioskTest(db,credentialHash,payload,clock,{token:confirmation,key});
}

export async function recordKioskTest(db:DB,credentialHash:string,input:unknown,clock=()=>new Date(),manual?:{token:string;key:string|Buffer}):Promise<Result>{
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
    const lastAt=last?new Date(Number(last.ms)):null;
    const action=proposed(last,now);
    if(manual){
      const confirmation=read(manual.token,manual.key);
      if(!confirmation||confirmation.expiresAt<=now.getTime()||confirmation.day!==meetingDay(now))
        return {outcome:'test_manual_expired'};
      if(confirmation.deviceId!==device.id||confirmation.testId!==testId||confirmation.requestId!==requestId||
        confirmation.externalId!==badge||confirmation.previousId!==(last?.id??null)||confirmation.action!==action)
        return {outcome:'test_manual_changed'};
    }
    const outcome:RecordedOutcome=lastAt&&meetingDay(lastAt)===meetingDay(now)&&now.getTime()-lastAt.getTime()<duplicateScanMs?
      'duplicate_scan':action;
    if(outcome!=='duplicate_scan'&&lastAt&&lastAt>capturedAt)return {outcome:'test_scan_expired'};
    await KioskTestScan.create({id:requestId,deviceId:device.id,testId,badge,capturedAt,processedAt:now,outcome});
    return {outcome};
  });
}
