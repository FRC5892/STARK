import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, randomUUID } from 'node:crypto';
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

// The kiosk only carries the confirmation back; it must not learn anything
// from it. The payload is encrypted and padded to one fixed size, so whether
// an active roster record exists (identityRef) changes neither its content
// nor its length. AES-256-GCM also authenticates it against forgery.
const version='v2';
const context=Buffer.from('stark:kiosk-manual-confirmation:'+version);
export const manualProofPlaintextBytes=448;
const ivBytes=12, tagBytes=16;
function encryptionKey(key:string|Buffer){
  return Buffer.from(hkdfSync('sha256',key,Buffer.alloc(0),context,32));
}
function seal(data:Proof,key:string|Buffer){
  const json=Buffer.from(JSON.stringify(data));
  // Pad with spaces after the JSON; JSON.parse ignores trailing whitespace.
  if(json.length>manualProofPlaintextBytes)throw new Error('Manual proof exceeds its fixed size');
  const plain=Buffer.alloc(manualProofPlaintextBytes,0x20);
  json.copy(plain);
  const iv=randomBytes(ivBytes), cipher=createCipheriv('aes-256-gcm',encryptionKey(key),iv);
  cipher.setAAD(context);
  const body=Buffer.concat([cipher.update(plain),cipher.final()]);
  return version+'.'+Buffer.concat([iv,body,cipher.getAuthTag()]).toString('base64url');
}
function read(value:string,key:string|Buffer){
  const parts=value.split('.');
  if(parts.length!==2||parts[0]!==version||!parts[1])return null;
  const raw=Buffer.from(parts[1],'base64url');
  if(raw.length!==ivBytes+manualProofPlaintextBytes+tagBytes)return null;
  try{
    const decipher=createDecipheriv('aes-256-gcm',encryptionKey(key),raw.subarray(0,ivBytes),{authTagLength:tagBytes});
    decipher.setAAD(context);
    decipher.setAuthTag(raw.subarray(raw.length-tagBytes));
    const plain=Buffer.concat([decipher.update(raw.subarray(ivBytes,raw.length-tagBytes)),decipher.final()]);
    const data=proofSchema.safeParse(JSON.parse(plain.toString()));
    return data.success?data.data:null;
  }catch{return null;}
}
export function makeManualProof(data:Omit<Extract<Proof,{testId:string}>,'requestId'>|
  Omit<Extract<Proof,{activationId:string}>,'requestId'>,key:string|Buffer){
  const requestId=randomUUID();
  return {requestId,expiresAt:new Date(data.expiresAt).toISOString(),confirmation:seal({...data,requestId},key)};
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
