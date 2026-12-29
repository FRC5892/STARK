import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { studentIdSchema, testStudentIdSchema } from './student-id-schema.js';

const uuid=z.uuid().transform(s=>s.toLowerCase());
// Official entry takes only student IDs; Test also accepts the sample badges.
const testScope=z.strictObject({testId:uuid,externalId:testStudentIdSchema});
const liveScope=z.strictObject({activationId:uuid,externalId:studentIdSchema});
export const manualInput=z.union([testScope,liveScope]);
const fields={requestId:uuid,capturedAt:z.iso.datetime({precision:3}),confirmation:z.string().max(768)};
export const manualConfirmationInput=z.union([testScope.extend(fields),liveScope.extend(fields)]);
export type ManualScope=z.infer<typeof manualInput>;
export type ManualProof={token:string;key:string|Buffer};
export const manualFallbackKey=randomBytes(32);
const proofFields={deviceId:z.uuid(),requestId:z.uuid(),externalId:testStudentIdSchema,day:z.string(),expiresAt:z.number().int()};
const proofSchema=z.union([
  z.strictObject({...proofFields,testId:z.uuid(),
    // Only a pre-upgrade Test review includes an anticipated action.
    previousId:z.uuid().nullable().optional(),action:z.enum(['checked_in','checked_out']).optional()}),
  z.strictObject({...proofFields,activationId:z.uuid(),identityRef:z.string().nullable()}),
]);
type Proof=z.infer<typeof proofSchema>;

function sign(value:string,key:string|Buffer){
  // Keep the existing signed envelope compatible with the saved Test requests.
  // The strict, mutually exclusive scopes prevent a Test proof from authorizing live attendance.
  return createHmac('sha256',key).update('stark:kiosk-test-confirmation:v1:').update(value).digest();
}
function read(value:string,key:string|Buffer){
  const parts=value.split('.');
  if(parts.length!==2||!parts[0]||!parts[1])return null;
  const actual=Buffer.from(parts[1],'base64url'),expected=sign(parts[0],key);
  if(actual.length!==expected.length||!timingSafeEqual(actual,expected))return null;
  try{
    const data=proofSchema.safeParse(JSON.parse(Buffer.from(parts[0],'base64url').toString()));
    return data.success?data.data:null;
  }catch{return null;}
}
export function makeManualProof(data:Omit<Extract<Proof,{testId:string}>,'requestId'>|
  Omit<Extract<Proof,{activationId:string}>,'requestId'>,key:string|Buffer){
  const requestId=randomUUID();
  const value=Buffer.from(JSON.stringify({...data,requestId})).toString('base64url');
  return {requestId,expiresAt:new Date(data.expiresAt).toISOString(),confirmation:value+'.'+sign(value,key).toString('base64url')};
}
export function studentIdentityRef(id:string,key:string|Buffer){
  return createHmac('sha256',key).update('stark:kiosk-manual-identity:v1:').update(id).digest('base64url');
}
export function verifyManualProof(manual:ManualProof,expected:ManualScope&{deviceId:string;requestId:string},now:Date,day:string):{error:'manual_expired'|'manual_changed'}|{proof:Proof}{
  const proof=read(manual.token,manual.key);
  if(!proof||proof.expiresAt<=now.getTime()||proof.day!==day)return {error:'manual_expired'} as const;
  const sameScope='testId' in expected?'testId' in proof&&proof.testId===expected.testId:
    'activationId' in proof&&proof.activationId===expected.activationId;
  if(!sameScope||proof.deviceId!==expected.deviceId||proof.requestId!==expected.requestId||proof.externalId!==expected.externalId)
    return {error:'manual_changed'} as const;
  return {proof} as const;
}
