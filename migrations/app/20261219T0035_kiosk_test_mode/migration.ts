#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/1abffddc3de25c27fd1514afacd236f3f9910767569696c06dde419199e4b06c/contract';
import endContract from '../../snapshots/1abffddc3de25c27fd1514afacd236f3f9910767569696c06dde419199e4b06c/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/dc88410623f5e33c67f72c964770aac7277bbad5493d4a327fe1a79c793441fb/contract';
import startContract from '../../snapshots/dc88410623f5e33c67f72c964770aac7277bbad5493d4a327fe1a79c793441fb/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  checkExpression,
  col,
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
        table: 'kiosk_test_scans',
        columns: [
          col('badge', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('captured_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('device_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('outcome', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('processed_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('test_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'kiosk_test_synthetic_only_66736f13',
            sql`badge IN ('00000000001234','00000000001235') AND outcome IN ('checked_in','checked_out','duplicate_scan')`,
          ),
        ],
      }),
      this.addColumn({
        schema: 'public',
        table: 'kiosk_devices',
        column: col('test_expires_at', 'timestamptz(3)', {
          codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'kiosk_devices',
        column: col('test_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'kiosk_devices',
        constraint: 'kiosk_test_settings_consistent_cecc6b60',
        expression: sql`(test_id IS NULL) = (test_expires_at IS NULL) AND (revoked_at IS NULL OR test_id IS NULL)`,
      }),
      this.createIndex({
        schema: 'public',
        table: 'kiosk_test_scans',
        index: 'kiosk_test_scans_device_id_idx_8f329912',
        columns: ['device_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'kiosk_test_scans',
        index: 'kiosk_test_scans_device_id_processed_at_idx_4d3e6445',
        columns: ['device_id', 'processed_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'kiosk_test_scans',
        index: 'kiosk_test_scans_test_id_badge_processed_at_idx_bebf9c52',
        columns: ['test_id', 'badge', 'processed_at'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'kiosk_test_scans',
        foreignKey: {
          name: 'kiosk_test_scans_device_id_fkey',
          columns: ['device_id'],
          references: { schema: 'public', table: 'kiosk_devices', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
