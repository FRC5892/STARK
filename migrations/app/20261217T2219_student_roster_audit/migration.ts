#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/6ed0d757213b53687a390b366ac32ddbfeaf740f50259e50122c1441c9c510db/contract';
import endContract from '../../snapshots/6ed0d757213b53687a390b366ac32ddbfeaf740f50259e50122c1441c9c510db/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/e3cb82f15124adb62ad33f172e9af8715962be9b63d502640cceef30a2f518d7/contract';
import startContract from '../../snapshots/e3cb82f15124adb62ad33f172e9af8715962be9b63d502640cceef30a2f518d7/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, fn, primaryKey, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        schema: 'public',
        table: 'student_audit',
        columns: [
          col('action', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('actor_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('after', 'json', { notNull: true, codecRef: { codecId: 'pg/json@1' } }),
          col('before', 'json', { codecRef: { codecId: 'pg/json@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('occurred_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('student_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createIndex({
        schema: 'public',
        table: 'student_audit',
        index: 'student_audit_actor_id_idx_69a2164d',
        columns: ['actor_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'student_audit',
        index: 'student_audit_student_id_idx_dcf4f5c9',
        columns: ['student_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'student_audit',
        index: 'student_audit_student_id_occurred_at_idx_df1e259a',
        columns: ['student_id', 'occurred_at'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'student_audit',
        foreignKey: {
          name: 'student_audit_actor_id_fkey',
          columns: ['actor_id'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'student_audit',
        foreignKey: {
          name: 'student_audit_student_id_fkey',
          columns: ['student_id'],
          references: { schema: 'public', table: 'students', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
