import { z } from 'zod';
import type { createDatabase } from './database.js';
import { activationLock, rosterLock } from './transaction-locks.js';
import { studentIdentityRef, verifyManualProof, type ManualProof } from './kiosk-manual-proof.js';

type Database = ReturnType<typeof createDatabase>;

const scanInput = z.strictObject({
  requestId: z.uuid().transform(s=>s.toLowerCase()),
  activationId: z.uuid().transform(s=>s.toLowerCase()),
  externalId: z.string().regex(/^[0-9]{1,64}$/),
  capturedAt: z.iso.datetime({precision:3}),
});

export const duplicateScanMs = 5_000;
const staleMs = 60_000;
const futureToleranceMs = 5_000;
const dayFormat = new Intl.DateTimeFormat('en-US', {
  timeZone:'America/Chicago', year:'numeric', month:'2-digit', day:'2-digit',
});

export function meetingDay(at: Date) {
  const parts = dayFormat.formatToParts(at);
  const part = (kind: Intl.DateTimeFormatPartTypes) => parts.find(x=>x.type===kind)!.value;
  return [part('year'),part('month'),part('day')].join('-');
}

type Action = 'checked_in' | 'checked_out';
type ReviewReason = 'activation_closed' | 'scan_time' | 'meeting_day_changed' | 'state_changed';
type Rejection = 'duplicate_scan' | 'inactive_student';
type Outcome = {outcome:Action; detailsPending:boolean; occurredAt:Date; studentName?:string} |
  {outcome:'review_required'; reason:string} | {outcome:Rejection};
export function displayName(student:{firstName:string|null;preferredName:string|null;lastName:string|null}) {
  return [student.preferredName??student.firstName,student.lastName].filter(Boolean).join(' ').trim();
}
type AttendanceResult = Outcome | {outcome:'invalid_input'|'not_authenticated'|'activation_mismatch'|'request_mismatch'|'test_mode_active'|'manual_expired'|'manual_changed'};

// Both ledgers use the same decision for a new scan, independent of input method.
// The caller supplies only the most recent event, not a proposed action.
export type LastAttendance={at:Date;open:boolean};
export function nextAttendanceAction(last:LastAttendance|null,now:Date):Action {
  return last&&meetingDay(last.at)===meetingDay(now)&&last.open?'checked_out':'checked_in';
}
export function decideAttendanceToggle(last:LastAttendance|null,capturedAt:Date,now:Date){
  if(last&&meetingDay(last.at)===meetingDay(now)&&now.getTime()-last.at.getTime()<duplicateScanMs)return 'duplicate_scan' as const;
  if(last&&last.at>capturedAt)return 'state_changed' as const;
  return nextAttendanceAction(last,now);
}

/**
 * Shared attendance transaction. The HTTP adapter supplies the hash of the
 * authenticated kiosk cookie and enforces Origin, request limits, and the
 * deployment's attendance policy.
 */
export async function recordBarcode(
  db: Database, credentialHash: string, input: unknown, clock = () => new Date(), manual?:ManualProof,
): Promise<AttendanceResult> {
  const parsed = scanInput.safeParse(input);
  if(!parsed.success) return {outcome:'invalid_input'};
  const {requestId,activationId,externalId} = parsed.data;
  const capturedAt = new Date(parsed.data.capturedAt);
  const receivedAt = clock();

  return db.transaction(async tx=>{
    await rosterLock(tx);
    await activationLock(tx);
    const {KioskDevice,KioskActivation,AttendanceRequest,AttendanceSession,AttendanceEvent,Student} = tx.orm.public;
    const device = await KioskDevice.where({credentialHash}).first();
    if(!device || device.revokedAt) return {outcome:'not_authenticated'};

    const existing = await AttendanceRequest.where({id:requestId}).first();
    if(existing){
      if(existing.deviceId!==device.id || existing.activationId!==activationId ||
        existing.externalId!==externalId || existing.capturedAt.getTime()!==capturedAt.getTime()){
        return {outcome:'request_mismatch'};
      }
      if(existing.outcome==='checked_in'||existing.outcome==='checked_out'){
        const event=await AttendanceEvent.where({requestId}).first();
        if(!event||existing.detailsPending===null) throw new Error('Incomplete attendance outcome');
        // A late retry still acknowledges the event, but only an active kiosk sees names.
        const active=await KioskActivation.where({id:activationId,deviceId:device.id,openSlot:'active'}).first();
        const session=active&&!active.closedAt&&!(device.testId&&device.testExpiresAt&&device.testExpiresAt>receivedAt)?
          await AttendanceSession.where({id:event.sessionId}).first():null;
        const student=session?await Student.where({id:session.studentId,active:true}).first():null;
        const studentName=student?displayName(student):'';
        return {outcome:existing.outcome,detailsPending:existing.detailsPending,occurredAt:event.occurredAt,...(studentName?{studentName}:{})};
      }
      if(existing.outcome==='review_required'&&existing.reviewReason!==null)
        return {outcome:'review_required',reason:existing.reviewReason};
      if(existing.outcome==='duplicate_scan'||existing.outcome==='inactive_student') return {outcome:existing.outcome};
      throw new Error('Unexpected attendance outcome');
    }

    if(device.testId && device.testExpiresAt && device.testExpiresAt>receivedAt) return {outcome:'test_mode_active'};
    const activation = await KioskActivation.where({id:activationId,deviceId:device.id}).first();
    if(!activation) return {outcome:'activation_mismatch'};
    const now=clock(), day=meetingDay(now);
    let student = await Student.where({externalId}).first();
    if(manual){
      const verified=verifyManualProof(manual,{deviceId:device.id,activationId,externalId,requestId},now,day);
      if('error' in verified)return {outcome:verified.error};
      const proof=verified.proof;
      if(!('activationId' in proof)||(proof.identityRef!==null&&(!student||studentIdentityRef(student.id,manual.key)!==proof.identityRef)))
        return {outcome:'manual_changed'};
    }
    const request = {id:requestId,deviceId:device.id,activationId,externalId,capturedAt,receivedAt};
    async function review(reason: ReviewReason): Promise<Outcome> {
      await AttendanceRequest.create({...request,outcome:'review_required',reviewReason:reason});
      return {outcome:'review_required',reason};
    }
    async function reject(outcome: Rejection): Promise<Outcome> {
      await AttendanceRequest.create({...request,outcome});
      return {outcome};
    }

    if(activation.closedAt || activation.openSlot!=='active') return review('activation_closed');
    if(meetingDay(capturedAt)!==day || meetingDay(receivedAt)!==day) return review('meeting_day_changed');
    if(now.getTime()-capturedAt.getTime()>staleMs || capturedAt.getTime()-receivedAt.getTime()>futureToleranceMs ||
       capturedAt.getTime()<activation.openedAt.getTime()-futureToleranceMs) return review('scan_time');

    if(student && !student.active) return reject('inactive_student');
    const last=student ? await AttendanceSession.where({studentId:student.id,meetingDay:day})
      .orderBy(s=>s.checkInAt.desc()).first() : null;
    const decision=decideAttendanceToggle(last?{at:last.checkOutAt??last.checkInAt,open:last.openSlot==='open'}:null,capturedAt,now);
    if(decision==='duplicate_scan')return reject(decision);
    if(decision==='state_changed'||(student&&student.updatedAt>capturedAt))return review('state_changed');

    // An ID renamed after capture is not a new identity just because it no
    // longer matches the roster. Check this uncommon path only on a miss.
    if(!student){
      const changed=await tx.query(tx.raw.sql`
        SELECT id::text AS id FROM student_audit
        WHERE occurred_at > ${capturedAt.toISOString()}::timestamptz AND "before"->>'externalId' = ${externalId} LIMIT 1
      `.returnsRow({id:'pg/text@1'}).build());
      if(changed.length) return review('state_changed');
      student = await Student.create({externalId,createdAt:now,updatedAt:now});
    }

    const detailsPending=student.firstName===null;
    const open=last?.openSlot==='open'?last:null;
    const outcome: Action=decision;
    let sessionId: string;
    if(outcome==='checked_out'){
      if(!open)throw new Error('Missing open attendance session');
      sessionId=open.id;
      await AttendanceSession.where({id:sessionId}).updateFirst({
        checkOutAt:now,openSlot:null,creditedMs:BigInt(now.getTime()-open.checkInAt.getTime()),
      });
    }else{
      const created=await AttendanceSession.create({studentId:student.id,meetingDay:day,checkInAt:now,openSlot:'open'});
      sessionId=created.id;
    }
    await AttendanceRequest.create({...request,outcome,detailsPending});
    await AttendanceEvent.create({requestId,sessionId,action:outcome,occurredAt:now,source:'kiosk_barcode'});
    const studentName=displayName(student);
    return {outcome,detailsPending,occurredAt:now,...(studentName?{studentName}:{})};
  });
}
