import { z } from 'zod';
import type { createDatabase } from './database.js';
import { activationLock, rosterLock } from './transaction-locks.js';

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
type Outcome = {outcome:Action; detailsPending:boolean; occurredAt:Date} |
  {outcome:'review_required'; reason:string} | {outcome:Rejection};
type AttendanceResult = Outcome | {outcome:'invalid_input'|'not_authenticated'|'activation_mismatch'|'request_mismatch'|'test_mode_active'};

/**
 * Barcode transaction only. A future HTTP adapter must supply the hash of the
 * authenticated device cookie (never a client-supplied hash) and enforce Origin
 * and rate limits. This is not a route and cannot be called from the kiosk yet.
 */
export async function recordBarcode(
  db: Database, credentialHash: string, input: unknown, clock = () => new Date(),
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
        return {outcome:existing.outcome,detailsPending:existing.detailsPending,occurredAt:event.occurredAt};
      }
      if(existing.outcome==='review_required'&&existing.reviewReason!==null)
        return {outcome:'review_required',reason:existing.reviewReason};
      if(existing.outcome==='duplicate_scan'||existing.outcome==='inactive_student') return {outcome:existing.outcome};
      throw new Error('Unexpected attendance outcome');
    }

    if(device.testId && device.testExpiresAt && device.testExpiresAt>receivedAt) return {outcome:'test_mode_active'};
    const activation = await KioskActivation.where({id:activationId,deviceId:device.id}).first();
    if(!activation) return {outcome:'activation_mismatch'};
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
    const now = clock();
    const day = meetingDay(now);
    if(meetingDay(capturedAt)!==day || meetingDay(receivedAt)!==day) return review('meeting_day_changed');
    if(now.getTime()-capturedAt.getTime()>staleMs || capturedAt.getTime()-receivedAt.getTime()>futureToleranceMs ||
       capturedAt.getTime()<activation.openedAt.getTime()-futureToleranceMs) return review('scan_time');

    let student = await Student.where({externalId}).first();
    if(student && !student.active) return reject('inactive_student');
    const last=student ? await AttendanceSession.where({studentId:student.id,meetingDay:day})
      .orderBy(s=>s.checkInAt.desc()).first() : null;
    const lastAt=last?.checkOutAt??last?.checkInAt;
    if(lastAt && now.getTime()-lastAt.getTime()<duplicateScanMs) return reject('duplicate_scan');
    if((lastAt && lastAt>capturedAt) || (student && student.updatedAt>capturedAt)) return review('state_changed');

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
    const outcome: Action=open?'checked_out':'checked_in';
    let sessionId: string;
    if(open){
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
    return {outcome,detailsPending,occurredAt:now};
  });
}
