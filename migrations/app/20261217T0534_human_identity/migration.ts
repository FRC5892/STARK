#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/26944bf18f9ff6cd1dd7f946445e4b008f56a69e644c0528ab6eef5273c194a5/contract';
import startContract from '../../snapshots/26944bf18f9ff6cd1dd7f946445e4b008f56a69e644c0528ab6eef5273c194a5/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/c0fa9f21822e3c2d9f67283886a23478f413ad69646c04919f1fe08f426504fc/contract';
import endContract from '../../snapshots/c0fa9f21822e3c2d9f67283886a23478f413ad69646c04919f1fe08f426504fc/contract.json' with { type: 'json' };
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
        table: 'auth_bootstrap',
        columns: [
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('auth_bootstrap_singleton_cf43d6e3', sql`id = 'initial-admin'`),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'security_audit',
        columns: [
          col('action', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('actor_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('occurred_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('target_user_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'users',
        columns: [
          col('active', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('display_name', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('email', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('google_subject', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('role', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('users_fixed_role_e83de646', sql`role IN ('MENTOR', 'SYSTEM_ADMIN')`),
          checkExpression(
            'users_normalized_email_7d9533be',
            sql`email = lower(btrim(email)) AND length(email) > 0`,
          ),
        ],
      }),
      this.addUnique({
        schema: 'public',
        table: 'users',
        constraint: 'users_email_key',
        columns: ['email'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'users',
        constraint: 'users_google_subject_key',
        columns: ['google_subject'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'security_audit',
        index: 'security_audit_actor_id_idx_69a2164d',
        columns: ['actor_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'security_audit',
        index: 'security_audit_target_user_id_idx_cc615011',
        columns: ['target_user_id'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'security_audit',
        foreignKey: {
          name: 'security_audit_actor_id_fkey',
          columns: ['actor_id'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'security_audit',
        foreignKey: {
          name: 'security_audit_target_user_id_fkey',
          columns: ['target_user_id'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
