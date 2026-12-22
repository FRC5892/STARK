#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/84132fe36efbe123cae0dac541260e7a0b0b968a58182eead8a08272646eea3a/contract';
import endContract from '../../snapshots/84132fe36efbe123cae0dac541260e7a0b0b968a58182eead8a08272646eea3a/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/ad8182f0607fc187983d4b9b34bca0fb69783bdff0101783dbc9f5844eafcbde/contract';
import startContract from '../../snapshots/ad8182f0607fc187983d4b9b34bca0fb69783bdff0101783dbc9f5844eafcbde/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  checkExpression,
  col,
  fn,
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
        table: 'enrollment_sessions',
        columns: [
          col('closed_at', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('closed_by_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('created_by_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('expires_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('token_hash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'enrollment_submissions',
        columns: [
          col('external_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('first_name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('graduation_year', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('last_name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('preferred_name', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('reason', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('request_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('reviewed_at', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('reviewed_by_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('session_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('status', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('student_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('submitted_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'enrollment_submission_status_74ad226c',
            sql`status IN ('pending', 'enrolled', 'unchanged', 'approved', 'rejected')`,
          ),
        ],
      }),
      this.addUnique({
        schema: 'public',
        table: 'enrollment_sessions',
        constraint: 'enrollment_sessions_token_hash_key',
        columns: ['token_hash'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'enrollment_submissions',
        constraint: 'enrollment_submissions_session_id_request_id_key',
        columns: ['session_id', 'request_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'enrollment_sessions',
        index: 'enrollment_sessions_closed_by_id_idx_faa103f9',
        columns: ['closed_by_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'enrollment_sessions',
        index: 'enrollment_sessions_created_by_id_idx_2b1d9a03',
        columns: ['created_by_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'enrollment_sessions',
        index: 'enrollment_sessions_expires_at_idx_35365ada',
        columns: ['expires_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'enrollment_submissions',
        index: 'enrollment_submissions_reviewed_by_id_idx_660e1779',
        columns: ['reviewed_by_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'enrollment_submissions',
        index: 'enrollment_submissions_session_id_idx_00ba47bf',
        columns: ['session_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'enrollment_submissions',
        index: 'enrollment_submissions_status_submitted_at_idx_653d2607',
        columns: ['status', 'submitted_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'enrollment_submissions',
        index: 'enrollment_submissions_student_id_idx_dcf4f5c9',
        columns: ['student_id'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'enrollment_sessions',
        foreignKey: {
          name: 'enrollment_sessions_closed_by_id_fkey',
          columns: ['closed_by_id'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'enrollment_sessions',
        foreignKey: {
          name: 'enrollment_sessions_created_by_id_fkey',
          columns: ['created_by_id'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'enrollment_submissions',
        foreignKey: {
          name: 'enrollment_submissions_reviewed_by_id_fkey',
          columns: ['reviewed_by_id'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'enrollment_submissions',
        foreignKey: {
          name: 'enrollment_submissions_session_id_fkey',
          columns: ['session_id'],
          references: { schema: 'public', table: 'enrollment_sessions', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'enrollment_submissions',
        foreignKey: {
          name: 'enrollment_submissions_student_id_fkey',
          columns: ['student_id'],
          references: { schema: 'public', table: 'students', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
