#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/6ed0d757213b53687a390b366ac32ddbfeaf740f50259e50122c1441c9c510db/contract';
import startContract from '../../snapshots/6ed0d757213b53687a390b366ac32ddbfeaf740f50259e50122c1441c9c510db/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/dc88410623f5e33c67f72c964770aac7277bbad5493d4a327fe1a79c793441fb/contract';
import endContract from '../../snapshots/dc88410623f5e33c67f72c964770aac7277bbad5493d4a327fe1a79c793441fb/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  checkExpression,
  col,
  lit,
  primaryKey,
  sql,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        schema: 'public',
        table: 'attendance_events',
        columns: [
          col('action', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('occurred_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('request_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('session_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('source', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'attendance_original_event_14e83db0',
            sql`action IN ('checked_in', 'checked_out') AND source = 'kiosk_barcode'`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'attendance_requests',
        columns: [
          col('activation_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('captured_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('details_pending', 'bool', { codecRef: { codecId: 'pg/bool@1' } }),
          col('device_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('external_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('outcome', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('received_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('review_reason', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'attendance_request_id_numeric_d049957f',
            sql`external_id ~ '^[0-9]{1,64}$'`,
          ),
          checkExpression(
            'attendance_request_outcome_c9712335',
            sql`outcome IN ('checked_in', 'checked_out', 'duplicate_scan', 'inactive_student', 'review_required') AND (outcome IN ('checked_in', 'checked_out')) = (details_pending IS NOT NULL) AND (outcome = 'review_required') = (review_reason IS NOT NULL)`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'attendance_sessions',
        columns: [
          col('check_in_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('check_out_at', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('credited_ms', 'int8', {
            notNull: true,
            default: lit('0'),
            codecRef: { codecId: 'pg/int8@1' },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('meeting_day', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('open_slot', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('student_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'attendance_meeting_day_iso_cb1791d8',
            sql`meeting_day ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND meeting_day::date::text = meeting_day`,
          ),
          checkExpression(
            'attendance_session_state_70822eaf',
            sql`(check_out_at IS NULL AND open_slot IS NOT DISTINCT FROM 'open' AND credited_ms = 0) OR (check_out_at IS NOT NULL AND open_slot IS NULL AND check_out_at >= check_in_at AND credited_ms >= 0)`,
          ),
        ],
      }),
      this.dropNotNull({ schema: 'public', table: 'students', column: 'first_name' }),
      this.dropNotNull({ schema: 'public', table: 'students', column: 'last_name' }),
      this.addUnique({
        schema: 'public',
        table: 'attendance_events',
        constraint: 'attendance_events_request_id_key',
        columns: ['request_id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'attendance_events',
        constraint: 'attendance_events_session_id_action_key',
        columns: ['session_id', 'action'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'attendance_sessions',
        constraint: 'attendance_sessions_student_id_meeting_day_open_slot_key',
        columns: ['student_id', 'meeting_day', 'open_slot'],
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'students',
        constraint: 'students_roster_details_consistent_b1d315ed',
        expression: sql`(first_name IS NULL AND last_name IS NULL AND preferred_name IS NULL AND graduation_year IS NULL) OR (first_name IS NOT NULL AND last_name IS NOT NULL AND length(btrim(first_name)) > 0 AND length(btrim(last_name)) > 0)`,
      }),
      this.createIndex({
        schema: 'public',
        table: 'attendance_events',
        index: 'attendance_events_session_id_idx_00ba47bf',
        columns: ['session_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'attendance_requests',
        index: 'attendance_requests_activation_id_idx_032681c5',
        columns: ['activation_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'attendance_requests',
        index: 'attendance_requests_device_id_idx_8f329912',
        columns: ['device_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'attendance_sessions',
        index: 'attendance_sessions_student_id_idx_dcf4f5c9',
        columns: ['student_id'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'attendance_events',
        foreignKey: {
          name: 'attendance_events_session_id_fkey',
          columns: ['session_id'],
          references: { schema: 'public', table: 'attendance_sessions', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'attendance_events',
        foreignKey: {
          name: 'attendance_events_request_id_fkey',
          columns: ['request_id'],
          references: { schema: 'public', table: 'attendance_requests', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'attendance_requests',
        foreignKey: {
          name: 'attendance_requests_activation_id_fkey',
          columns: ['activation_id'],
          references: { schema: 'public', table: 'kiosk_activations', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'attendance_requests',
        foreignKey: {
          name: 'attendance_requests_device_id_fkey',
          columns: ['device_id'],
          references: { schema: 'public', table: 'kiosk_devices', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'attendance_sessions',
        foreignKey: {
          name: 'attendance_sessions_student_id_fkey',
          columns: ['student_id'],
          references: { schema: 'public', table: 'students', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
