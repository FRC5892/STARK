import { randomUUID } from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import {adminStudentLabel} from '@stark/shared';
import { meetingDay } from './attendance.js';
import { nonDismissedAttendance } from './attendance-credit.js';
import type { createDatabase } from './database.js';
import { hasPermission, loadHumanPrincipal, type HumanPrincipal } from './human-identity.js';
import { rosterLock } from './transaction-locks.js';

type Database = ReturnType<typeof createDatabase>;
const pageSize = 25;
const listing = z.object({
  state: z.enum(['pending', 'resolved']).default('pending'),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
});
// Kiosk scans the server could not apply safely (attendance.ts review()).
// Read-only visibility for mentors; v1 has no way to credit them from Admin.
export const reviewScanWindowDays = 14;
const scanListing = z.object({page: z.coerce.number().int().min(1).max(100_000).default(1)});
const decision = z.strictObject({
  sessionIds: z.array(z.uuid().transform(id => id.toLowerCase())).min(1).max(100),
  hours: z.number().int().min(0).max(8),
  kind: z.enum(['individual', 'bulk', 'stray_scan']),
}).refine(({sessionIds, hours, kind}) =>
  new Set(sessionIds).size === sessionIds.length &&
  (kind === 'bulk' ? hours > 0 : sessionIds.length === 1 && (kind === 'stray_scan' ? hours === 0 : hours > 0)));

export function createAttendanceReviews(db: Database, origin: string, clock = () => new Date()) {
  const router = express.Router();
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!req.user) { res.status(401).json({error:'not_authenticated'}); return; }
    if (!hasPermission(req.user as HumanPrincipal, 'attendance.manage')) { res.status(403).json({error:'forbidden'}); return; }
    if (req.method !== 'GET' && req.get('origin') !== origin) { res.status(403).json({error:'invalid_origin'}); return; }
    next();
  });
  router.use(express.json({limit:'8kb'}));

  router.get('/count', async (_req, res) => {
    const [row] = await db.query(db.raw.sql`
      SELECT count(*)::text AS count
      FROM attendance_sessions s
      WHERE s.open_slot = 'open' AND s.meeting_day < ${meetingDay(clock())}
        AND NOT EXISTS (SELECT 1 FROM attendance_reviews r WHERE r.session_id = s.id)
    `.returnsRow({count:'pg/text@1'}).build());
    res.json({count:Number(row?.count ?? 0)});
  });

  router.get('/scans', async (req, res) => {
    const parsed = scanListing.safeParse(req.query);
    if (!parsed.success) { res.status(400).json({error:'invalid_input'}); return; }
    const {page} = parsed.data;
    const since = new Date(clock().getTime() - reviewScanWindowDays * 86_400_000).toISOString();
    // attendance_requests is small (one row per scan); measure before adding an index.
    const rows = await db.query(db.raw.sql`
      SELECT jsonb_build_object(
        'id', r.id, 'reason', r.review_reason, 'kiosk', d.label,
        'capturedAt', to_char(r.captured_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'receivedAt', to_char(r.received_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'identity', jsonb_build_object('externalId',CASE WHEN uncertain.value OR student.first_name IS NULL THEN r.external_id ELSE '' END,
          'firstName',CASE WHEN NOT uncertain.value THEN student.first_name END,
          'lastName',CASE WHEN NOT uncertain.value THEN student.last_name END,
          'preferredName',CASE WHEN NOT uncertain.value THEN student.preferred_name END),
        'attendedThatDay', CASE WHEN uncertain.value THEN NULL ELSE EXISTS (
          SELECT 1 FROM (${nonDismissedAttendance(db)}) s
          WHERE s.student_id = student.id
            AND s.meeting_day = to_char(r.captured_at AT TIME ZONE 'America/Chicago', 'YYYY-MM-DD')
        ) END
      )::text AS entry
      FROM attendance_requests r
      JOIN kiosk_devices d ON d.id = r.device_id
      LEFT JOIN students student ON student.external_id = r.external_id AND student.id_slot = 'assigned'
      -- A request records the scanned ID, not a permanent student identity.
      -- Do not guess a name or attendance if that ID changed hands since capture.
      CROSS JOIN LATERAL (
        SELECT (r.review_reason = 'id_retired' OR EXISTS (
          SELECT 1 FROM student_audit a
          WHERE a.occurred_at > r.captured_at
            AND (a."before"->>'externalId' = r.external_id OR a."after"->>'externalId' = r.external_id)
            AND a."before"->>'externalId' IS NOT NULL
            AND ((a."before"->>'externalId') IS DISTINCT FROM (a."after"->>'externalId') OR a.action='ID_RELEASED')
        )) AS value
      ) uncertain
      WHERE r.outcome = 'review_required' AND r.received_at >= ${since}::timestamptz
      ORDER BY r.received_at DESC, r.id
      LIMIT ${pageSize + 1} OFFSET ${(page - 1) * pageSize}
    `.returnsRow({entry:'pg/text@1'}).build());
    const [total] = await db.query(db.raw.sql`
      SELECT count(*)::text AS count FROM attendance_requests
      WHERE outcome = 'review_required' AND received_at >= ${since}::timestamptz
    `.returnsRow({count:'pg/text@1'}).build());
    res.json({scans:rows.slice(0, pageSize).map(row => {
      const {identity,...scan}=JSON.parse(row.entry);
      return {...scan,studentName:adminStudentLabel(identity)};
    }), hasMore:rows.length > pageSize, total:Number(total?.count ?? 0), windowDays:reviewScanWindowDays});
  });

  router.get('/', async (req, res) => {
    const parsed = listing.safeParse(req.query);
    if (!parsed.success) { res.status(400).json({error:'invalid_input'}); return; }
    const {state, page} = parsed.data;
    const rows = await db.query(db.raw.sql`
      SELECT jsonb_build_object(
        'id', s.id, 'studentId', s.student_id, 'meetingDay', s.meeting_day,
        'checkInAt', to_char(s.check_in_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'identity', jsonb_build_object('externalId',CASE WHEN student.first_name IS NULL THEN student.external_id ELSE '' END,
          'firstName',student.first_name,
          'lastName',student.last_name,'preferredName',student.preferred_name),
        'earlier', coalesce((
          SELECT jsonb_agg(jsonb_build_object(
            'checkInAt', to_char(p.check_in_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
            'checkOutAt', to_char(p.check_out_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
          ) ORDER BY p.check_in_at)
          FROM attendance_sessions p
          WHERE p.student_id = s.student_id AND p.meeting_day = s.meeting_day
            AND p.check_out_at <= s.check_in_at
        ), '[]'::jsonb),
        'decision', CASE WHEN r.session_id IS NOT NULL THEN jsonb_build_object(
          'hours', r.hours, 'kind', r.kind,
          'reviewedAt', to_char(r.reviewed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
          'actor', coalesce(u.display_name, u.email)
        ) END
      )::text AS entry
      FROM attendance_sessions s
      JOIN students student ON student.id = s.student_id
      LEFT JOIN attendance_reviews r ON r.session_id = s.id
      LEFT JOIN users u ON u.id = r.actor_id
      WHERE s.open_slot = 'open' AND s.meeting_day < ${meetingDay(clock())}
        AND (r.session_id IS NOT NULL) = ${state === 'resolved'}
      ORDER BY r.reviewed_at DESC NULLS LAST, s.check_in_at DESC, s.id
      LIMIT ${pageSize + 1} OFFSET ${(page - 1) * pageSize}
    `.returnsRow({entry:'pg/text@1'}).build());
    res.json({reviews:rows.slice(0, pageSize).map(row => {
      const {identity,...review}=JSON.parse(row.entry);
      return {...review,studentName:adminStudentLabel(identity)};
    }), hasMore:rows.length > pageSize});
  });

  router.post('/', async (req, res) => {
    const parsed = decision.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({error:'invalid_input'}); return; }
    const {sessionIds, hours, kind} = parsed.data;
    const actorId = (req.user as HumanPrincipal).id;
    const result = await db.transaction(async tx => {
      // Match the attendance writer and staff authorization lock. Check every
      // selected row before writing any decisions, so bulk conflicts are atomic.
      await rosterLock(tx);
      const actor = await loadHumanPrincipal(tx, actorId);
      if (!hasPermission(actor, 'attendance.manage')) return 403;
      const reviewedAt = clock();
      const today = meetingDay(reviewedAt);
      const batchId = kind === 'bulk' ? randomUUID() : null;
      // A single set-based statement checks the entire selection and inserts
      // only if all rows remain eligible. The roster lock still serializes
      // with attendance and other reviewers; no partially approved batch.
      const [row] = await tx.query(tx.raw.sql`
        WITH selected AS (
          SELECT value::uuid AS id FROM jsonb_array_elements_text(${JSON.stringify(sessionIds)}::jsonb)
        ), eligible AS (
          SELECT s.id FROM selected JOIN attendance_sessions s USING (id)
          WHERE s.meeting_day < ${today} AND s.open_slot = 'open'
            AND NOT EXISTS (SELECT 1 FROM attendance_reviews r WHERE r.session_id = s.id)
        ), inserted AS (
          INSERT INTO attendance_reviews(session_id, actor_id, reviewed_at, hours, kind, batch_id)
          SELECT id, ${actorId}::uuid, ${reviewedAt.toISOString()}::timestamptz,
            ${hours}::int, ${kind}::text, NULLIF(${batchId??''},'')::uuid
          FROM eligible WHERE (SELECT count(*) FROM eligible) = ${sessionIds.length}
          RETURNING session_id
        )
        SELECT count(*)::text AS count FROM inserted
      `.returnsRow({count:'pg/text@1'}).build());
      if (Number(row?.count) !== sessionIds.length) return 409;
      return 200;
    });
    if (result !== 200) {
      res.status(result).json({error:result === 409 ? 'stale_reviews' : 'forbidden'});
      return;
    }
    res.json({resolved:sessionIds.length});
  });
  return router;
}
