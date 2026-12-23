import express from 'express';
import { z } from 'zod';
import {adminStudentLabel} from '@stark/shared';
import { meetingDay } from './attendance.js';
import type { createDatabase } from './database.js';
import { hasPermission, type HumanPrincipal } from './human-identity.js';
import { csvTextCell } from './csv.js';

type Database = ReturnType<typeof createDatabase>;
const pageSize = 25;
const reportQuery = z.strictObject({
  from:z.iso.date(),
  to:z.iso.date(),
  page:z.string().regex(/^[1-9]\d{0,4}$/).transform(Number).optional(),
}).refine(({from,to})=>from<=to);

async function loadAttendanceHours(db:Database,from:string,to:string,page:number|null,clock:()=>Date) {
  const today=meetingDay(clock());
  const rows=await db.query(db.raw.sql`
    WITH totals AS (
      SELECT s.student_id,
        sum(CASE WHEN r.session_id IS NULL AND s.check_out_at IS NOT NULL
          THEN s.credited_ms ELSE 0 END) AS completed_ms,
        sum(CASE WHEN r.session_id IS NOT NULL
          THEN r.hours::bigint * 3600000 ELSE 0 END) AS approved_ms,
        count(*) FILTER(WHERE r.session_id IS NULL AND s.open_slot = 'open' AND s.meeting_day < ${today}) AS pending_count,
        count(DISTINCT s.meeting_day) AS meeting_count,
        count(*) AS session_count
      FROM attendance_sessions s
      LEFT JOIN attendance_reviews r ON r.session_id = s.id
      WHERE s.meeting_day BETWEEN ${from} AND ${to}
        AND r.kind IS DISTINCT FROM 'stray_scan'
      GROUP BY s.student_id
    )
    SELECT u.id::text AS id,
      CASE WHEN u.first_name IS NULL THEN u.external_id ELSE '' END AS "externalId",
      coalesce(u.first_name,'') AS "firstName",
      coalesce(u.last_name,'') AS "lastName",coalesce(u.preferred_name,'') AS "preferredName",
      coalesce(t.completed_ms,0)::text AS "completedMs",
      coalesce(t.approved_ms,0)::text AS "approvedMs",
      coalesce(t.pending_count,0)::text AS "pendingCount",
      coalesce(t.meeting_count,0)::text AS "meetingCount",
      coalesce(t.session_count,0)::text AS "sessionCount"
    FROM students u
    LEFT JOIN totals t ON t.student_id = u.id
    WHERE u.active OR t.student_id IS NOT NULL
    ORDER BY lower(u.last_name) NULLS LAST,
      lower(coalesce(u.preferred_name,u.first_name)) NULLS LAST, u.external_id, u.id
    LIMIT NULLIF(${page===null?0:pageSize+1},0) OFFSET ${page===null?0:(page-1)*pageSize}
  `.returnsRow({id:'pg/text@1',externalId:'pg/text@1',firstName:'pg/text@1',lastName:'pg/text@1',preferredName:'pg/text@1',
    completedMs:'pg/text@1',approvedMs:'pg/text@1',pendingCount:'pg/text@1',
    meetingCount:'pg/text@1',sessionCount:'pg/text@1'}).build());
  const students=(page===null?rows:rows.slice(0,pageSize)).map(row=>{
    const completedMs=Number(row.completedMs),approvedMs=Number(row.approvedMs);
    return {id:row.id,studentName:adminStudentLabel(row),completedMs,approvedMs,
      pendingCount:Number(row.pendingCount),meetingCount:Number(row.meetingCount),
      sessionCount:Number(row.sessionCount),totalMs:completedMs+approvedMs};
  });
  return {students,hasMore:page!==null&&rows.length>pageSize};
}

export function attendanceHoursHandler(db:Database, view:'admin'|'integration', clock=()=>new Date()):express.RequestHandler {
  return async(req,res)=>{
    const query=reportQuery.safeParse(req.query);
    if(!query.success){res.status(400).json({error:'invalid_input'});return;}
    const {from,to,page=1}=query.data;
    const {students,hasMore}=await loadAttendanceHours(db,from,to,page,clock);
    if(view==='admin'){res.json({students,hasMore});return;}
    // Allowlist the integration payload. Admin names may fall back to a badge ID.
    const rows=students.map(({id,completedMs,approvedMs,totalMs,pendingCount,meetingCount,sessionCount})=>({
      studentKey:id,completedMs,approvedMs,totalMs,pendingCount,meetingCount,sessionCount,
    }));
    res.json({from,to,page,rows,hasMore});
  };
}

export function createAttendanceReports(db:Database,clock=()=>new Date()) {
  const router=express.Router();
  router.use((req,res,next)=>{
    res.set('Cache-Control','no-store');
    if(!req.user){res.status(401).json({error:'not_authenticated'});return;}
    if(!hasPermission(req.user as HumanPrincipal,'reports.read')){
      res.status(403).json({error:'forbidden'});return;
    }
    next();
  });
  router.get('/',attendanceHoursHandler(db,'admin',clock));
  router.get('/export',async(req,res)=>{
    const query=reportQuery.safeParse(req.query);
    if(!query.success||query.data.page!==undefined){res.status(400).json({error:'invalid_input'});return;}
    const {from,to}=query.data;
    // One database snapshot of the entire applied range, not a loop over mutable pages.
    const {students}=await loadAttendanceHours(db,from,to,null,clock);
    const decimalHours=new Intl.NumberFormat('en-US',{useGrouping:false,minimumFractionDigits:2,maximumFractionDigits:2});
    const hours=(ms:number)=>decimalHours.format(ms/3_600_000);
    const lines=['Student,Hours,Approved,Total,Pending checkouts,Meetings,Sessions',
      ...students.map(row=>[csvTextCell(row.studentName),hours(row.completedMs),hours(row.approvedMs),
        hours(row.totalMs),row.pendingCount,row.meetingCount,row.sessionCount].join(','))];
    res.set('Content-Disposition',`attachment; filename="stark-hours-${from}-to-${to}.csv"`);
    res.type('text/csv; charset=utf-8').send('\uFEFF'+lines.join('\r\n')+'\r\n');
  });
  return router;
}
