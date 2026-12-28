import { pilotIds, pilotStudentName,studentIdMaskPrefix,studentIdVisibleDigits,studentIdHiddenMinimum } from '@stark/shared';
import { meetingDay } from './attendance.js';
import { currentKioskTest } from './kiosk-test.js';
import { activationLock } from './transaction-locks.js';
import type { createDatabase } from './database.js';

type DB=ReturnType<typeof createDatabase>;
type Entry={name:string|null;maskedId?:string;state:'in'|'out';changedAt:string};
type Result={scope:'test'|'live';scopeId:string;entries:Entry[]}|{status:401|403};

export async function readKioskRoster(db:DB,credentialHash:string,liveEnabled:boolean,clock=()=>new Date()):Promise<Result>{
  return db.transaction(async tx=>{
    await activationLock(tx);
    const device=await tx.orm.public.KioskDevice.where({credentialHash}).first();
    if(!device||device.revokedAt)return {status:401};
    const now=clock(),day=meetingDay(now),test=currentKioskTest(device,now);
    if(test){
      const rows=await tx.query(tx.raw.sql`
        SELECT DISTINCT ON (badge)
          CASE WHEN badge IN (${pilotIds[0]},${pilotIds[1]}) THEN badge ELSE '' END AS sample_id,
          ${studentIdMaskPrefix}::text || right(badge, least(${studentIdVisibleDigits}::int, greatest(0, char_length(badge)-${studentIdHiddenMinimum}::int))) AS masked_id,
          outcome, (extract(epoch from processed_at)*1000)::text AS ms
        FROM kiosk_test_scans
        WHERE device_id=${device.id}::uuid AND test_id=${test.id}::uuid
          AND outcome IN ('checked_in','checked_out')
          AND processed_at >= (${day}::date::timestamp AT TIME ZONE 'America/Chicago')
          AND processed_at < ((${day}::date+1)::timestamp AT TIME ZONE 'America/Chicago')
        ORDER BY badge,processed_at DESC,id DESC
      `.returnsRow({sample_id:'pg/text@1',masked_id:'pg/text@1',outcome:'pg/text@1',ms:'pg/text@1'}).build());
      const entries:Entry[]=rows.map(row=>{
        const name=pilotStudentName(row.sample_id);
        return {name,...(name===null?{maskedId:row.masked_id}:{}),
          state:row.outcome==='checked_in'?'in':'out',changedAt:new Date(Number(row.ms)).toISOString()};
      });
      return {scope:'test',scopeId:test.id,entries};
    }
    if(!liveEnabled)return {status:403};
    const active=await tx.orm.public.KioskActivation.where({deviceId:device.id,openSlot:'active'}).first();
    if(!active)return {status:403};
    // Mask in SQL so a full student ID never leaves the database here.
    // Keep the name projection aligned with displayStudentName for validated roster fields.
    const rows=await tx.query(tx.raw.sql`
      WITH latest AS (
        SELECT DISTINCT ON (student_id) student_id,check_in_at,check_out_at
        FROM attendance_sessions
        WHERE meeting_day=${day}
        ORDER BY student_id, check_in_at DESC, id DESC
      )
      SELECT display.name,
        CASE WHEN display.name='' THEN ${studentIdMaskPrefix}::text ||
          right(s.external_id, least(${studentIdVisibleDigits}::int, greatest(0, char_length(s.external_id)-${studentIdHiddenMinimum}::int)))
          ELSE '' END AS masked_id,
        CASE WHEN a.check_out_at IS NULL THEN 'in' ELSE 'out' END AS state,
        (extract(epoch from COALESCE(a.check_out_at,a.check_in_at))*1000)::text AS ms
      FROM latest a JOIN students s ON s.id=a.student_id
      CROSS JOIN LATERAL (
        SELECT trim(concat_ws(' ',COALESCE(s.preferred_name,s.first_name),s.last_name)) AS name
      ) display
      WHERE s.active
      ORDER BY s.last_name ASC NULLS LAST, COALESCE(s.preferred_name,s.first_name), a.student_id
    `.returnsRow({name:'pg/text@1',masked_id:'pg/text@1',state:'pg/text@1',ms:'pg/text@1'}).build());
    return {scope:'live',scopeId:active.id,entries:rows.map(row=>({
      name:row.name||null,...(row.masked_id?{maskedId:row.masked_id}:{}),state:row.state==='in'?'in':'out',changedAt:new Date(Number(row.ms)).toISOString(),
    }))};
  });
}
