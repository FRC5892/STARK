import { z } from 'zod';
import {displayStudentName} from '@stark/shared';
import {decideAttendanceToggle,meetingDay,scanInputFields,scanTimeIssue,futureToleranceMs} from './attendance-scan.js';

// Existing imports of these pure helpers remain valid.
export {decideAttendanceToggle,duplicateScanMs,meetingDay,nextAttendanceAction,type LastAttendance} from './attendance-scan.js';
import type { createDatabase } from './database.js';
import { activationLock, rosterLock, type Transaction } from './transaction-locks.js';
import { studentIdentityRef, verifyManualProof, type ManualProof } from './kiosk-manual-proof.js';

type Database = ReturnType<typeof createDatabase>;

const scanInput = z.strictObject({
  ...scanInputFields,
  activationId: z.uuid().transform(s=>s.toLowerCase()),
});

type Action = 'checked_in' | 'checked_out';
type ReviewReason = 'activation_closed' | 'scan_time' | 'meeting_day_changed' | 'state_changed' | 'id_retired';
type Rejection = 'duplicate_scan' | 'inactive_student';
type Outcome = {outcome:Action; detailsPending:boolean; occurredAt:Date; studentName?:string; creditedTodayMs?:number; missedCheckoutDay?:string} |
  {outcome:'review_required'; reason:string} | {outcome:Rejection};
type AttendanceResult = Outcome | {outcome:'invalid_input'|'not_authenticated'|'activation_mismatch'|'request_mismatch'|'test_mode_active'|'manual_expired'|'manual_changed'};

// Only closed sessions from the student's current Central meeting day can
// contribute here. Reviews are allowed only on prior days. The cutoff is the
// recorded checkout, so a replay cannot disclose a later session's hours.
async function checkoutCredit(tx:Transaction,studentId:string,day:string,through:Date){
  const [row]=await tx.query(tx.raw.sql`
    SELECT coalesce(sum(credited_ms),0)::text AS total
    FROM attendance_sessions
    WHERE student_id=${studentId}::uuid AND meeting_day=${day}
      AND check_out_at <= ${through.toISOString()}::timestamptz
  `.returnsRow({total:'pg/text@1'}).build());
  return Number(row?.total??0);
}

// The newest earlier-day check-in still waiting for review (Pending's missed
// checkouts). Checkout shows it so the student knows hours are pending;
// check-in stays as fast as before.
async function missedCheckoutDay(tx:Transaction,studentId:string,day:string){
  const [row]=await tx.query(tx.raw.sql`
    SELECT max(s.meeting_day) AS day
    FROM attendance_sessions s
    WHERE s.student_id=${studentId}::uuid AND s.open_slot='open' AND s.meeting_day < ${day}
      AND NOT EXISTS (SELECT 1 FROM attendance_reviews r WHERE r.session_id = s.id)
  `.returnsRow({day:{codecId:'pg/text@1',nullable:true}}).build());
  return row?.day??undefined;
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
        const student=session?await Student.where({id:session.studentId,externalId:existing.externalId,idSlot:'assigned',active:true}).first():null;
        const studentName=student?displayStudentName(student):'';
        const creditedTodayMs=existing.outcome==='checked_out'&&student&&session&&session.meetingDay===meetingDay(receivedAt)?
          await checkoutCredit(tx,student.id,session.meetingDay,event.occurredAt):undefined;
        const missedDay=creditedTodayMs!==undefined&&student&&session?await missedCheckoutDay(tx,student.id,session.meetingDay):undefined;
        return {outcome:existing.outcome,detailsPending:existing.detailsPending,occurredAt:event.occurredAt,
          ...(studentName?{studentName}:{}),...(creditedTodayMs===undefined?{}:{creditedTodayMs}),
          ...(missedDay===undefined?{}:{missedCheckoutDay:missedDay})};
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
    let student = await Student.where({externalId,idSlot: 'assigned'}).first();
    if(manual){
      const verified=verifyManualProof(manual,{deviceId:device.id,activationId,externalId,requestId},now,day);
      if('error' in verified)return {outcome:verified.error};
      const proof=verified.proof;
      if(!('activationId' in proof)||proof.identityRef!==(student?.active?studentIdentityRef(student.id,manual.key):null))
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
    const timeIssue=scanTimeIssue(capturedAt,receivedAt,now);
    if(timeIssue)return review(timeIssue);
    if(capturedAt.getTime()<activation.openedAt.getTime()-futureToleranceMs)return review('scan_time');

    if(student && !student.active) return reject('inactive_student');
    const last=student ? await AttendanceSession.where({studentId:student.id,meetingDay:day})
      .orderBy(s=>s.checkInAt.desc()).first() : null;
    const decision=decideAttendanceToggle(last?{at:last.checkOutAt??last.checkInAt,open:last.openSlot==='open'}:null,capturedAt,now);
    if(decision==='duplicate_scan')return reject(decision);
    if(decision==='state_changed'||(student&&student.updatedAt>capturedAt))return review('state_changed');

    // Do not silently create a new identity from a retired badge. A known
    // former ID must be explicitly assigned to a student in the roster first.
    // A scan captured before the change remains an intervening-state review.
    if(!student){
      const [changed]=await tx.query(tx.raw.sql`
        SELECT CASE WHEN occurred_at > ${capturedAt.toISOString()}::timestamptz
          THEN 'state_changed' ELSE 'id_retired' END AS reason
        FROM student_audit
        WHERE "before"->>'externalId' = ${externalId}
          AND (("before"->>'externalId') IS DISTINCT FROM ("after"->>'externalId') OR action='ID_RELEASED')
        ORDER BY occurred_at DESC,id LIMIT 1
      `.returnsRow({reason:'pg/text@1'}).build());
      if(changed) return review(changed.reason==='state_changed'?'state_changed':'id_retired');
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
    const studentName=displayStudentName(student);
    const creditedTodayMs=outcome==='checked_out'?await checkoutCredit(tx,student.id,day,now):undefined;
    const missedDay=outcome==='checked_out'?await missedCheckoutDay(tx,student.id,day):undefined;
    return {outcome,detailsPending,occurredAt:now,...(studentName?{studentName}:{}),
      ...(creditedTodayMs===undefined?{}:{creditedTodayMs}),...(missedDay===undefined?{}:{missedCheckoutDay:missedDay})};
  });
}
