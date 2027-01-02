import type {createDatabase} from './database.js';

type Database=Pick<ReturnType<typeof createDatabase>,'raw'|'query'>;

// One definition of official credit, shared by Admin Hours, Pending and the
// Sheets snapshot. A reviewed session replaces raw credit; dismissed scans disappear.
export function nonDismissedAttendance(db:Database){
  return db.raw.sql`
    SELECT s.id,s.student_id,s.meeting_day,
      CASE WHEN r.session_id IS NULL AND s.check_out_at IS NOT NULL
        THEN s.credited_ms ELSE 0 END AS completed_ms,
      CASE WHEN r.session_id IS NOT NULL
        THEN r.hours::bigint * 3600000 ELSE 0 END AS approved_ms,
      (r.session_id IS NULL AND s.open_slot = 'open') AS pending
    FROM attendance_sessions s
    LEFT JOIN attendance_reviews r ON r.session_id=s.id
    WHERE r.kind IS DISTINCT FROM 'stray_scan'
  `.returnsRow({id:'pg/uuid@1',student_id:'pg/uuid@1',meeting_day:'pg/text@1',completed_ms:'pg/int8@1',
    approved_ms:'pg/int8@1',pending:{codecId:'pg/bool@1',nullable:true}});
}
export function creditedSessions(db:Database,from:string,to:string,studentId?:string){
  return db.raw.sql`
    SELECT s.* FROM (${nonDismissedAttendance(db)}) s
    WHERE s.meeting_day BETWEEN ${from} AND ${to}
      AND (${studentId===undefined}::boolean OR s.student_id=NULLIF(${studentId??''},'')::uuid)
  `.returnsRow({id:'pg/uuid@1',student_id:'pg/uuid@1',meeting_day:'pg/text@1',completed_ms:'pg/int8@1',
    approved_ms:'pg/int8@1',pending:{codecId:'pg/bool@1',nullable:true}});
}

// Aggregate the same official credit for the student roster and legacy report.
export function attendanceTotals(db:Database,from:string,to:string,today:string){
  return db.raw.sql`
    SELECT student_id,sum(completed_ms) AS completed_ms,sum(approved_ms) AS approved_ms,
      count(*) FILTER(WHERE pending AND meeting_day < ${today}) AS pending_count,
      count(DISTINCT meeting_day) AS meeting_count,count(*) AS session_count,max(meeting_day) AS last_attended_day
    FROM (${creditedSessions(db,from,to)}) credited GROUP BY student_id
  `.returnsRow({student_id:'pg/uuid@1',completed_ms:'pg/numeric@1',approved_ms:'pg/numeric@1',pending_count:'pg/int8@1',
    meeting_count:'pg/int8@1',session_count:'pg/int8@1',last_attended_day:'pg/text@1'});
}
