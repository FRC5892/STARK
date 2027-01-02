import express from 'express';
import { z } from 'zod';
import {adminStudentLabel,isCalendarMonth,calendarMonthBounds,reportSorts,dayReportSorts,reportSearchMaxLength,reportHoursPattern,reportHoursToMs,type ReportSort} from '@stark/shared';
import { meetingDay } from './attendance.js';
import type { createDatabase } from './database.js';
import { hasPermission, type HumanPrincipal } from './human-identity.js';
import { csvTextCell } from './csv.js';
import {historyPageSize,pageResult} from './history-pagination.js';
import {creditedSessions} from './attendance-credit.js';

type Database = ReturnType<typeof createDatabase>;
const pageSize = 25;
const reportQueryFields={
  from:z.iso.date(),
  to:z.iso.date(),
  page:z.string().regex(/^[1-9]\d{0,4}$/).transform(Number).optional(),
};
const reportQuery=z.strictObject(reportQueryFields).refine(({from,to})=>from<=to);
const dayReportQuery=z.strictObject({...reportQueryFields,sort:z.enum(dayReportSorts).optional()}).refine(({from,to})=>from<=to);
const adminReportQuery=z.strictObject({...reportQueryFields,
  search:z.string().max(reportSearchMaxLength).trim().optional(),
  sort:z.enum(reportSorts).optional(),
  minHours:z.string().regex(reportHoursPattern).transform(reportHoursToMs).optional(),
  maxHours:z.string().regex(reportHoursPattern).transform(reportHoursToMs).optional(),
}).refine(({from,to,minHours,maxHours})=>from<=to&&(minHours===undefined||maxHours===undefined||minHours<=maxHours));

type ReportFilters={search?:string;sort?:ReportSort;minHours?:number;maxHours?:number};

async function loadAttendanceHours(db:Database,from:string,to:string,page:number|null,clock:()=>Date,filters:ReportFilters={}) {
  const {search='',sort='name',minHours=0,maxHours}=filters;
  const today=meetingDay(clock());
  const rows=await db.query(db.raw.sql`
    WITH credited AS (${creditedSessions(db,from,to)}), totals AS (
      SELECT student_id,sum(completed_ms) AS completed_ms,sum(approved_ms) AS approved_ms,
        count(*) FILTER(WHERE pending AND meeting_day < ${today}) AS pending_count,
        count(DISTINCT meeting_day) AS meeting_count,
        count(*) AS session_count,max(meeting_day) AS last_attended_day
      FROM credited GROUP BY student_id
    )
    SELECT u.id::text AS id,u.external_id AS "studentId",
      CASE WHEN u.first_name IS NULL THEN u.external_id ELSE '' END AS "externalId",
      coalesce(u.first_name,'') AS "firstName",
      coalesce(u.last_name,'') AS "lastName",coalesce(u.preferred_name,'') AS "preferredName",
      coalesce(t.completed_ms,0)::text AS "completedMs",
      coalesce(t.approved_ms,0)::text AS "approvedMs",
      coalesce(t.pending_count,0)::text AS "pendingCount",
      coalesce(t.meeting_count,0)::text AS "meetingCount",
      coalesce(t.session_count,0)::text AS "sessionCount",
      coalesce(t.last_attended_day,'') AS "lastAttendedDay",
      max(coalesce(t.completed_ms,0)+coalesce(t.approved_ms,0)) OVER ()::text AS "maxTotalMs"
    FROM students u
    LEFT JOIN totals t ON t.student_id = u.id
    WHERE (u.active OR t.student_id IS NOT NULL)
      AND (${search}::text = '' OR
        strpos(lower(u.external_id),lower(${search}::text))>0 OR
        strpos(lower(concat_ws(' ',u.first_name,u.last_name)),lower(${search}::text))>0 OR
        strpos(lower(concat_ws(' ',u.last_name,u.first_name)),lower(${search}::text))>0 OR
        strpos(lower(concat_ws(' ',coalesce(u.preferred_name,u.first_name),u.last_name)),lower(${search}::text))>0 OR
        (u.first_name IS NULL AND strpos(lower('ID '||u.external_id),lower(${search}::text))>0))
      AND coalesce(t.completed_ms,0)+coalesce(t.approved_ms,0)>=${minHours}::numeric
      AND (${maxHours===undefined}::boolean OR
        coalesce(t.completed_ms,0)+coalesce(t.approved_ms,0)<=${maxHours??0}::numeric)
    ORDER BY
      CASE WHEN ${sort}::text='name-desc' THEN lower(u.last_name) END DESC NULLS LAST,
      CASE WHEN ${sort}::text='name-desc' THEN lower(coalesce(u.preferred_name,u.first_name)) END DESC NULLS LAST,
      CASE WHEN ${sort}::text='recorded-desc' THEN coalesce(t.completed_ms,0) END DESC,
      CASE WHEN ${sort}::text='recorded-asc' THEN coalesce(t.completed_ms,0) END ASC,
      CASE WHEN ${sort}::text='approved-desc' THEN coalesce(t.approved_ms,0) END DESC,
      CASE WHEN ${sort}::text='approved-asc' THEN coalesce(t.approved_ms,0) END ASC,
      CASE WHEN ${sort}::text='pending-desc' THEN coalesce(t.pending_count,0) END DESC,
      CASE WHEN ${sort}::text='pending-asc' THEN coalesce(t.pending_count,0) END ASC,
      CASE WHEN ${sort}::text='total-desc' THEN coalesce(t.completed_ms,0)+coalesce(t.approved_ms,0) END DESC,
      CASE WHEN ${sort}::text='total-asc' THEN coalesce(t.completed_ms,0)+coalesce(t.approved_ms,0) END ASC,
      CASE WHEN ${sort}::text='participation-desc' THEN coalesce(t.meeting_count,0) END DESC,
      CASE WHEN ${sort}::text='participation-desc' THEN coalesce(t.session_count,0) END DESC,
      CASE WHEN ${sort}::text='participation-asc' THEN coalesce(t.meeting_count,0) END ASC,
      CASE WHEN ${sort}::text='participation-asc' THEN coalesce(t.session_count,0) END ASC,
      CASE WHEN ${sort}::text='date-desc' THEN t.last_attended_day END DESC NULLS LAST,
      CASE WHEN ${sort}::text='date-asc' THEN t.last_attended_day END ASC NULLS FIRST,
      lower(u.last_name) NULLS LAST,
      lower(coalesce(u.preferred_name,u.first_name)) NULLS LAST, u.external_id, u.id
    LIMIT NULLIF(${page===null?0:pageSize+1},0) OFFSET ${page===null?0:(page-1)*pageSize}
  `.returnsRow({id:'pg/text@1',studentId:'pg/text@1',externalId:'pg/text@1',firstName:'pg/text@1',lastName:'pg/text@1',preferredName:'pg/text@1',
    completedMs:'pg/text@1',approvedMs:'pg/text@1',pendingCount:'pg/text@1',
    meetingCount:'pg/text@1',sessionCount:'pg/text@1',lastAttendedDay:'pg/text@1',maxTotalMs:'pg/text@1'}).build());
  const students=(page===null?rows:rows.slice(0,pageSize)).map(row=>{
    const completedMs=Number(row.completedMs),approvedMs=Number(row.approvedMs);
    // The full Student ID is only for the System Admin CSV export (page===null);
    // paged Attendance responses keep showing it for ID-only students alone.
    return {id:row.id,studentName:adminStudentLabel(row),completedMs,approvedMs,
      pendingCount:Number(row.pendingCount),meetingCount:Number(row.meetingCount),
      sessionCount:Number(row.sessionCount),totalMs:completedMs+approvedMs,lastAttendedDay:row.lastAttendedDay||null,
      ...(page===null?{studentId:row.studentId}:{})};
  });
  // The window aggregate is evaluated after filters and before pagination.
  return {students,hasMore:page!==null&&rows.length>pageSize,maxTotalMs:Number(rows[0]?.maxTotalMs??0)};
}

function attendanceHoursHandler(db:Database,clock=()=>new Date()):express.RequestHandler {
  return async(req,res)=>{
    const query=adminReportQuery.safeParse(req.query);
    if(!query.success){res.status(400).json({error:'invalid_input'});return;}
    const {from,to,page=1,...filters}=query.data;
    res.json(await loadAttendanceHours(db,from,to,page,clock,filters));
  };
}

export function createAttendanceReports(db:Database,origin:string,clock=()=>new Date()) {
  const router=express.Router();
  router.use((req,res,next)=>{
    res.set('Cache-Control','no-store');
    if(!req.user){res.status(401).json({error:'not_authenticated'});return;}
    if(!hasPermission(req.user as HumanPrincipal,'reports.read')){
      res.status(403).json({error:'forbidden'});return;
    }
    next();
  });
  router.get('/',attendanceHoursHandler(db,clock));
  // One student/day row, rather than one row per scan or session. The
  // underlying official credit query excludes dismissed scans and Test mode.
  router.get('/days/calendar',async(req,res)=>{
    const query=z.strictObject({month:z.string().refine(isCalendarMonth)}).safeParse(req.query);
    if(!query.success){res.status(400).json({error:'invalid_input'});return;}
    const {from,to}=calendarMonthBounds(query.data.month);
    const rows=await db.query(db.raw.sql`
      SELECT DISTINCT meeting_day AS day FROM (${creditedSessions(db,from,to)}) AS credited
      ORDER BY meeting_day
    `.returnsRow({day:'pg/text@1'}).build());
    res.json({days:rows.map(row=>({id:row.day,day:row.day}))});
  });
  router.get('/days',async(req,res)=>{
    const query=dayReportQuery.safeParse(req.query);
    if(!query.success){res.status(400).json({error:'invalid_input'});return;}
    const {from,to,page=1,sort='name'}=query.data;
    const today=meetingDay(clock());
    const rows=await db.query(db.raw.sql`
      WITH credited AS (${creditedSessions(db,from,to)}), daily AS (
        SELECT student_id,meeting_day,sum(completed_ms+approved_ms) AS total_ms,
          count(*) AS session_count,bool_or(pending) AS pending,
          CASE WHEN bool_or(pending) AND meeting_day < ${today} THEN 2
            WHEN bool_or(pending) THEN 0 ELSE 1 END AS status_order
        FROM credited GROUP BY student_id,meeting_day
      )
      SELECT u.id::text AS "studentId",d.meeting_day AS "meetingDay",
        CASE WHEN u.first_name IS NULL THEN u.external_id ELSE '' END AS "externalId",
        coalesce(u.first_name,'') AS "firstName",coalesce(u.last_name,'') AS "lastName",
        coalesce(u.preferred_name,'') AS "preferredName",d.total_ms::text AS "totalMs",
        d.session_count::text AS "sessionCount",
        max(d.total_ms) OVER (PARTITION BY d.meeting_day)::text AS "maxTotalMs",
        count(*) OVER (PARTITION BY d.meeting_day)::text AS "attendeeCount",
        count(*) FILTER (WHERE d.pending AND d.meeting_day=${today})
          OVER (PARTITION BY d.meeting_day)::text AS "checkedInCount",
        CASE WHEN d.pending AND d.meeting_day < ${today} THEN 'missed_checkout'
          WHEN d.pending THEN 'checked_in' ELSE 'recorded' END AS status
      FROM daily d JOIN students u ON u.id=d.student_id
      ORDER BY d.meeting_day DESC,
        CASE WHEN ${sort}::text='name-desc' THEN lower(u.last_name) END DESC NULLS LAST,
        CASE WHEN ${sort}::text='name-desc' THEN lower(coalesce(u.preferred_name,u.first_name)) END DESC NULLS LAST,
        CASE WHEN ${sort}::text='status-asc' THEN d.status_order END ASC,
        CASE WHEN ${sort}::text='status-desc' THEN d.status_order END DESC,
        CASE WHEN ${sort}::text='hours-asc' THEN d.total_ms END ASC,
        CASE WHEN ${sort}::text='hours-desc' THEN d.total_ms END DESC,
        CASE WHEN ${sort}::text='sessions-asc' THEN d.session_count END ASC,
        CASE WHEN ${sort}::text='sessions-desc' THEN d.session_count END DESC,
        lower(u.last_name) NULLS LAST,
        lower(coalesce(u.preferred_name,u.first_name)) NULLS LAST,u.external_id,u.id
      LIMIT ${pageSize+1} OFFSET ${(page-1)*pageSize}
    `.returnsRow({studentId:'pg/text@1',meetingDay:'pg/text@1',externalId:'pg/text@1',firstName:'pg/text@1',
      lastName:'pg/text@1',preferredName:'pg/text@1',totalMs:'pg/text@1',sessionCount:'pg/text@1',attendeeCount:'pg/text@1',checkedInCount:'pg/text@1',status:'pg/text@1',maxTotalMs:'pg/text@1'}).build());
    res.json({entries:rows.slice(0,pageSize).map(row=>({
      id:row.meetingDay+':'+row.studentId,studentId:row.studentId,
      studentName:adminStudentLabel(row),meetingDay:row.meetingDay,totalMs:Number(row.totalMs),maxTotalMs:Number(row.maxTotalMs),
      sessionCount:Number(row.sessionCount),attendeeCount:Number(row.attendeeCount),checkedInCount:Number(row.checkedInCount),status:row.status,
    })),hasMore:rows.length>pageSize});
  });
  router.get('/students/:id/history',async(req,res)=>{
    const id=z.uuid().safeParse(req.params.id);
    const query=reportQuery.safeParse(req.query);
    if(!id.success||!query.success){res.status(400).json({error:'invalid_input'});return;}
    const {from,to,page=1}=query.data;
    const today=meetingDay(clock());
    const rows=await db.query(db.raw.sql`
      WITH credited AS (${creditedSessions(db,from,to,id.data)})
      SELECT jsonb_build_object(
        'id',s.id,'meetingDay',s.meeting_day,
        'checkInAt',to_char(s.check_in_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'checkOutAt',to_char(s.check_out_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'totalMs',coalesce(c.completed_ms,0)+coalesce(c.approved_ms,0),
        'status',CASE WHEN r.kind='stray_scan' THEN 'dismissed'
          WHEN r.session_id IS NOT NULL THEN 'approved'
          WHEN s.check_out_at IS NOT NULL THEN 'completed'
          WHEN s.meeting_day < ${today} THEN 'missed_checkout' ELSE 'checked_in' END
      )::text AS entry
      FROM attendance_sessions s
      LEFT JOIN attendance_reviews r ON r.session_id=s.id
      LEFT JOIN credited c ON c.id=s.id
      WHERE s.student_id=${id.data}::uuid AND s.meeting_day BETWEEN ${from} AND ${to}
      ORDER BY s.check_in_at DESC,s.id
      LIMIT ${historyPageSize+1} OFFSET ${(page-1)*historyPageSize}
    `.returnsRow({entry:'pg/text@1'}).build());
    res.json(pageResult(rows.map(row=>JSON.parse(row.entry)),historyPageSize));
  });
  // The export writes a transfer audit row, so it is a POST behind the exact
  // Origin check: a cross-site link cannot trigger it with the Lax session cookie.
  router.post('/export',async(req,res)=>{
    if(!hasPermission(req.user as HumanPrincipal,'reports.export')){res.status(403).json({error:'forbidden'});return;}
    if(req.get('origin')!==origin){res.status(403).json({error:'invalid_origin'});return;}
    const query=reportQuery.safeParse(req.query);
    if(!query.success||query.data.page!==undefined){res.status(400).json({error:'invalid_input'});return;}
    const {from,to}=query.data;
    // One database snapshot of the entire applied range, not a loop over mutable pages.
    const {students}=await loadAttendanceHours(db,from,to,null,clock);
    const decimalHours=new Intl.NumberFormat('en-US',{useGrouping:false,minimumFractionDigits:2,maximumFractionDigits:2});
    const hours=(ms:number)=>decimalHours.format(ms/3_600_000);
    // Student ID is a quoted text cell, like the roster export, so it can be
    // matched back to the roster; it keeps its leading zeros in the file.
    const lines=['Student,Student ID,Hours,Approved,Total,Pending checkouts,Meetings,Sessions',
      ...students.map(row=>[csvTextCell(row.studentName),csvTextCell(row.studentId??''),hours(row.completedMs),hours(row.approvedMs),
        hours(row.totalMs),row.pendingCount,row.meetingCount,row.sessionCount].join(','))];
    await db.orm.public.DataTransferAudit.create({actorId:(req.user as HumanPrincipal).id,action:'HOURS_CSV_EXPORT',rowCount:students.length,fromDay:from,toDay:to});
    res.set('Content-Disposition',`attachment; filename="stark-hours-${from}-to-${to}.csv"`);
    res.type('text/csv; charset=utf-8').send('\uFEFF'+lines.join('\r\n')+'\r\n');
  });
  return router;
}
