#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/5f358c3f35beb473c5ff2495ac0f904a7c74bf416f6f4112295e3768efb0f7da/contract';
import endContract from '../../snapshots/5f358c3f35beb473c5ff2495ac0f904a7c74bf416f6f4112295e3768efb0f7da/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/84132fe36efbe123cae0dac541260e7a0b0b968a58182eead8a08272646eea3a/contract';
import startContract from '../../snapshots/84132fe36efbe123cae0dac541260e7a0b0b968a58182eead8a08272646eea3a/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  checkExpression,
  col,
  fn,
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
        table: 'data_transfer_audit',
        columns: [
          col('action', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('actor_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('from_day', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('occurred_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('row_count', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('to_day', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'data_transfer_audit_valid_d39f9de6',
            sql`action IN ('ROSTER_CSV_EXPORT','ROSTER_CSV_PREVIEW','ROSTER_CSV_IMPORT','HOURS_CSV_EXPORT','SHEETS_DRAFT_SAVED') AND (row_count IS NULL OR row_count >= 0) AND (from_day IS NULL) = (to_day IS NULL) AND (from_day IS NULL OR from_day <= to_day)`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'sheet_sync_connections',
        columns: [
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('created_by_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('credential_ref', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('enabled', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('label', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('revision', 'int4', {
            notNull: true,
            default: lit(1),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('updated_by_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('workbook_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'sheet_sync_connection_valid_b5d05154',
            sql`workbook_id ~ '^[A-Za-z0-9_-]{1,200}$' AND revision > 0 AND (NOT enabled OR credential_ref IS NOT NULL)`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'sheet_sync_runs',
        columns: [
          col('actor_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('attempt', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('connection_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('connection_revision', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('daily_hours_count', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('error_code', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('finished_at', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('lease_until', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('queued_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('roster_count', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('season_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('season_revision', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('snapshot_marker', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('started_at', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('state', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('trigger', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'sheet_sync_run_valid_914c0bc8',
            sql`state IN ('queued','running','succeeded','failed','cancelled') AND ((trigger = 'manual' AND actor_id IS NOT NULL) OR (trigger = 'scheduled' AND actor_id IS NULL)) AND connection_revision > 0 AND season_revision > 0 AND attempt >= 0 AND (roster_count IS NULL OR roster_count >= 0) AND (daily_hours_count IS NULL OR daily_hours_count >= 0)`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'sheet_sync_seasons',
        columns: [
          col('connection_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('daily_hours_tab_id', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('from_day', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('label', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('last_published_at', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('revision', 'int4', {
            notNull: true,
            default: lit(1),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('roster_tab_id', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('slot', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('snapshot_marker', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('state', 'text', {
            notNull: true,
            default: lit('draft'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('to_day', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'sheet_sync_season_dates_11e7a5ea',
            sql`from_day ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND from_day::date::text = from_day AND to_day ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND to_day::date::text = to_day AND from_day <= to_day`,
          ),
          checkExpression(
            'sheet_sync_season_metadata_074a9524',
            sql`revision > 0 AND (roster_tab_id IS NULL OR roster_tab_id >= 0) AND (daily_hours_tab_id IS NULL OR daily_hours_tab_id >= 0) AND (roster_tab_id IS NULL OR daily_hours_tab_id IS NULL OR roster_tab_id <> daily_hours_tab_id) AND (last_published_at IS NULL) = (snapshot_marker IS NULL)`,
          ),
          checkExpression(
            'sheet_sync_season_slot_b22cc74f',
            sql`(state = 'draft' AND slot IS NOT DISTINCT FROM 'draft') OR (state = 'active' AND slot IS NOT DISTINCT FROM 'active' AND roster_tab_id IS NOT NULL AND daily_hours_tab_id IS NOT NULL) OR (state = 'frozen' AND slot IS NULL)`,
          ),
        ],
      }),
      this.addUnique({
        schema: 'public',
        table: 'sheet_sync_connections',
        constraint: 'sheet_sync_connections_workbook_id_key',
        columns: ['workbook_id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'sheet_sync_seasons',
        constraint: 'sheet_sync_seasons_connection_id_label_key',
        columns: ['connection_id', 'label'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'sheet_sync_seasons',
        constraint: 'sheet_sync_seasons_slot_key',
        columns: ['slot'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'data_transfer_audit',
        index: 'data_transfer_audit_actor_id_idx_69a2164d',
        columns: ['actor_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'data_transfer_audit',
        index: 'data_transfer_audit_occurred_at_idx_6e70913f',
        columns: ['occurred_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'sheet_sync_connections',
        index: 'sheet_sync_connections_created_by_id_idx_2b1d9a03',
        columns: ['created_by_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'sheet_sync_connections',
        index: 'sheet_sync_connections_updated_by_id_idx_436647f7',
        columns: ['updated_by_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'sheet_sync_runs',
        index: 'sheet_sync_runs_actor_id_idx_69a2164d',
        columns: ['actor_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'sheet_sync_runs',
        index: 'sheet_sync_runs_connection_id_idx_6326007a',
        columns: ['connection_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'sheet_sync_runs',
        index: 'sheet_sync_runs_season_id_idx_b4a5a2c6',
        columns: ['season_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'sheet_sync_runs',
        index: 'sheet_sync_runs_season_id_queued_at_idx_f99dbf89',
        columns: ['season_id', 'queued_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'sheet_sync_runs',
        index: 'sheet_sync_runs_state_queued_at_idx_5eb57fee',
        columns: ['state', 'queued_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'sheet_sync_seasons',
        index: 'sheet_sync_seasons_connection_id_idx_6326007a',
        columns: ['connection_id'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'data_transfer_audit',
        foreignKey: {
          name: 'data_transfer_audit_actor_id_fkey',
          columns: ['actor_id'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'sheet_sync_connections',
        foreignKey: {
          name: 'sheet_sync_connections_created_by_id_fkey',
          columns: ['created_by_id'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'sheet_sync_connections',
        foreignKey: {
          name: 'sheet_sync_connections_updated_by_id_fkey',
          columns: ['updated_by_id'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'sheet_sync_runs',
        foreignKey: {
          name: 'sheet_sync_runs_actor_id_fkey',
          columns: ['actor_id'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'sheet_sync_runs',
        foreignKey: {
          name: 'sheet_sync_runs_connection_id_fkey',
          columns: ['connection_id'],
          references: { schema: 'public', table: 'sheet_sync_connections', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'sheet_sync_runs',
        foreignKey: {
          name: 'sheet_sync_runs_season_id_fkey',
          columns: ['season_id'],
          references: { schema: 'public', table: 'sheet_sync_seasons', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'sheet_sync_seasons',
        foreignKey: {
          name: 'sheet_sync_seasons_connection_id_fkey',
          columns: ['connection_id'],
          references: { schema: 'public', table: 'sheet_sync_connections', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
