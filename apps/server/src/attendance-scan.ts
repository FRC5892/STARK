import {z} from 'zod';
import {testStudentIdSchema} from './student-id-schema.js';

// Accepts a student ID or a sample badge; the official barcode route admits
// only student IDs (or only sample badges in the legacy pilot).
export const scanInputFields={
  requestId:z.uuid().transform(s=>s.toLowerCase()),
  externalId:testStudentIdSchema,
  capturedAt:z.iso.datetime({precision:3}),
};

export const duplicateScanMs = 5_000;
const staleMs = 60_000;
export const futureToleranceMs = 5_000;
const dayFormat = new Intl.DateTimeFormat('en-US', {
  timeZone:'America/Chicago', year:'numeric', month:'2-digit', day:'2-digit',
});

export function meetingDay(at: Date) {
  const parts = dayFormat.formatToParts(at);
  const part = (kind: Intl.DateTimeFormatPartTypes) => parts.find(x=>x.type===kind)!.value;
  return [part('year'),part('month'),part('day')].join('-');
}

// Live passes the pre-lock receipt time; Test uses the decision time.
export function scanTimeIssue(capturedAt:Date,receivedAt:Date,now:Date){
  const day=meetingDay(now);
  if(meetingDay(capturedAt)!==day||meetingDay(receivedAt)!==day)return 'meeting_day_changed' as const;
  if(now.getTime()-capturedAt.getTime()>staleMs||
    capturedAt.getTime()-receivedAt.getTime()>futureToleranceMs)return 'scan_time' as const;
  return null;
}

type Action='checked_in'|'checked_out';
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
