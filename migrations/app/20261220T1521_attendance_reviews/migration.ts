#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/9475bd0b6d122babca4470a57ae1fe2495eb36440efd3678bab6c83750ca3243/contract';
import startContract from '../../snapshots/9475bd0b6d122babca4470a57ae1fe2495eb36440efd3678bab6c83750ca3243/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/c778a11847d36f51de8dce789997f0993d4d5a077b62b235de230e1ff15cf34e/contract';
import endContract from '../../snapshots/c778a11847d36f51de8dce789997f0993d4d5a077b62b235de230e1ff15cf34e/contract.json' with { type: 'json' };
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
        table: 'attendance_reviews',
        columns: [
          col('actor_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('batch_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('hours', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('kind', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('reviewed_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('session_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [
          primaryKey(['session_id']),
          checkExpression(
            'attendance_review_decision_9370ced9',
            sql`hours BETWEEN 0 AND 8 AND ((kind = 'bulk' AND batch_id IS NOT NULL AND hours > 0) OR (kind = 'individual' AND batch_id IS NULL AND hours > 0) OR (kind = 'stray_scan' AND batch_id IS NULL AND hours = 0))`,
          ),
        ],
      }),
      this.createIndex({
        schema: 'public',
        table: 'attendance_reviews',
        index: 'attendance_reviews_actor_id_idx_69a2164d',
        columns: ['actor_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'attendance_reviews',
        index: 'attendance_reviews_reviewed_at_idx_e7d365c6',
        columns: ['reviewed_at'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'attendance_reviews',
        foreignKey: {
          name: 'attendance_reviews_actor_id_fkey',
          columns: ['actor_id'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'attendance_reviews',
        foreignKey: {
          name: 'attendance_reviews_session_id_fkey',
          columns: ['session_id'],
          references: { schema: 'public', table: 'attendance_sessions', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
