import {createHash} from 'node:crypto';
import {z} from 'zod';
import type {createDatabase} from './database.js';
import {creditedSessions} from './attendance-credit.js';

type Database=Pick<ReturnType<typeof createDatabase>,'raw'|'query'>;
export type SnapshotRosterRow={
  studentId:string; recordKey?:string; firstName:string; lastName:string; preferredName:string;
  graduationYear:number|null; active:boolean;
};
export type SnapshotDailyRow={studentId:string; recordKey?:string; day:string; totalMs:number};
export type SeasonalSnapshot={from:string;to:string;roster:SnapshotRosterRow[];daily:SnapshotDailyRow[]};

const rangeSchema=z.object({from:z.iso.date(),to:z.iso.date()})
  .refine(({from,to})=>from<=to&&!from.startsWith('0000-')&&!to.startsWith('0000-'));

// Both datasets are read in one statement/snapshot. No session IDs, timestamps,
// users, test scans, or unrelated columns leave the query.
export async function loadSeasonalSnapshot(db:Database,from:string,to:string):Promise<SeasonalSnapshot>{
  rangeSchema.parse({from,to});
  const rows=await db.query(db.raw.sql`
    WITH credited AS (${creditedSessions(db,from,to)}), daily AS (
      SELECT student_id,meeting_day,sum(completed_ms+approved_ms)::text AS total_ms
      FROM credited GROUP BY student_id,meeting_day
    )
    SELECT u.id::text AS "recordId",u.external_id AS "studentId",coalesce(u.first_name,'') AS "firstName",
      coalesce(u.last_name,'') AS "lastName",coalesce(u.preferred_name,'') AS "preferredName",
      u.graduation_year AS "graduationYear",u.active AS active,
      coalesce(d.meeting_day,'') AS day,coalesce(d.total_ms,'0') AS "totalMs"
    FROM students u LEFT JOIN daily d ON d.student_id=u.id
    WHERE u.active OR d.student_id IS NOT NULL
    ORDER BY lower(u.last_name) NULLS LAST,lower(coalesce(u.preferred_name,u.first_name)) NULLS LAST,
      u.external_id,u.id,d.meeting_day
  `.returnsRow({recordId:'pg/text@1',studentId:'pg/text@1',firstName:'pg/text@1',lastName:'pg/text@1',preferredName:'pg/text@1',
    graduationYear:{codecId:'pg/int4@1',nullable:true},active:'pg/bool@1',day:'pg/text@1',totalMs:'pg/text@1'}).build());
  const roster=new Map<string,SnapshotRosterRow>();
  const daily:SnapshotDailyRow[]=[];
  for(const {recordId,day,totalMs,...student} of rows){
    // A season-scoped opaque key distinguishes students who used the same school ID.
    const recordKey=createHash('sha256').update(from+':'+to+':'+recordId).digest('hex').slice(0,32);
    roster.set(recordKey,{...student,recordKey});
    if(day){
      const ms=Number(totalMs);
      if(!Number.isSafeInteger(ms)||ms<0)throw new Error('Invalid snapshot credit');
      daily.push({studentId:student.studentId,recordKey,day,totalMs:ms});
    }
  }
  // Order is stable regardless of database join plans, with roster in name order.
  daily.sort((a,b)=>a.day.localeCompare(b.day)||a.studentId.localeCompare(b.studentId,'en')||(a.recordKey??'').localeCompare(b.recordKey??'','en'));
  return {from,to,roster:[...roster.values()],daily};
}
