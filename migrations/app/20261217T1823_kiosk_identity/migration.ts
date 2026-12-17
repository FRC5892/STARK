#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/bd49fc211fe455305909bfc1287758bef41ca386fb3ec0cd6fc210aa2e7e3e31/contract';
import startContract from '../../snapshots/bd49fc211fe455305909bfc1287758bef41ca386fb3ec0cd6fc210aa2e7e3e31/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/e3cb82f15124adb62ad33f172e9af8715962be9b63d502640cceef30a2f518d7/contract';
import endContract from '../../snapshots/e3cb82f15124adb62ad33f172e9af8715962be9b63d502640cceef30a2f518d7/contract.json' with { type: 'json' };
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
        table: 'kiosk_activations',
        columns: [
          col('close_reason', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('closed_at', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('closed_by_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('device_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('open_slot', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('opened_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('opened_by_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'kiosk_activation_slot_consistent_2d505d07',
            sql`(closed_at IS NULL AND open_slot IS NOT DISTINCT FROM 'active' AND closed_by_id IS NULL AND close_reason IS NULL) OR (closed_at IS NOT NULL AND open_slot IS NULL AND closed_by_id IS NOT NULL AND close_reason IS NOT NULL)`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'kiosk_audit',
        columns: [
          col('action', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('actor_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('detail', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('device_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('occurred_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'kiosk_devices',
        columns: [
          col('credential_hash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('label', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('last_seen_at', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('registered_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('registered_by_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('revoked_at', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('revoked_by_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'kiosk_revocation_consistent_e38d8245',
            sql`(revoked_at IS NULL) = (revoked_by_id IS NULL)`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'kiosk_pairings',
        columns: [
          col('browser_hash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('code_hash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('device_id', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('expires_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addUnique({
        schema: 'public',
        table: 'kiosk_activations',
        constraint: 'kiosk_activations_open_slot_key',
        columns: ['open_slot'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'kiosk_devices',
        constraint: 'kiosk_devices_credential_hash_key',
        columns: ['credential_hash'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'kiosk_pairings',
        constraint: 'kiosk_pairings_browser_hash_key',
        columns: ['browser_hash'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'kiosk_pairings',
        constraint: 'kiosk_pairings_code_hash_key',
        columns: ['code_hash'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'kiosk_pairings',
        constraint: 'kiosk_pairings_device_id_key',
        columns: ['device_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'kiosk_activations',
        index: 'kiosk_activations_closed_by_id_idx_faa103f9',
        columns: ['closed_by_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'kiosk_activations',
        index: 'kiosk_activations_device_id_idx_8f329912',
        columns: ['device_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'kiosk_activations',
        index: 'kiosk_activations_opened_by_id_idx_90017434',
        columns: ['opened_by_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'kiosk_audit',
        index: 'kiosk_audit_actor_id_idx_69a2164d',
        columns: ['actor_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'kiosk_audit',
        index: 'kiosk_audit_device_id_idx_8f329912',
        columns: ['device_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'kiosk_devices',
        index: 'kiosk_devices_registered_by_id_idx_73f1fe46',
        columns: ['registered_by_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'kiosk_devices',
        index: 'kiosk_devices_revoked_by_id_idx_d9d7429a',
        columns: ['revoked_by_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'kiosk_pairings',
        index: 'kiosk_pairings_expires_at_idx_35365ada',
        columns: ['expires_at'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'kiosk_activations',
        foreignKey: {
          name: 'kiosk_activations_closed_by_id_fkey',
          columns: ['closed_by_id'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'kiosk_activations',
        foreignKey: {
          name: 'kiosk_activations_device_id_fkey',
          columns: ['device_id'],
          references: { schema: 'public', table: 'kiosk_devices', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'kiosk_activations',
        foreignKey: {
          name: 'kiosk_activations_opened_by_id_fkey',
          columns: ['opened_by_id'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'kiosk_audit',
        foreignKey: {
          name: 'kiosk_audit_actor_id_fkey',
          columns: ['actor_id'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'kiosk_audit',
        foreignKey: {
          name: 'kiosk_audit_device_id_fkey',
          columns: ['device_id'],
          references: { schema: 'public', table: 'kiosk_devices', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'kiosk_devices',
        foreignKey: {
          name: 'kiosk_devices_registered_by_id_fkey',
          columns: ['registered_by_id'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'kiosk_devices',
        foreignKey: {
          name: 'kiosk_devices_revoked_by_id_fkey',
          columns: ['revoked_by_id'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'kiosk_pairings',
        foreignKey: {
          name: 'kiosk_pairings_device_id_fkey',
          columns: ['device_id'],
          references: { schema: 'public', table: 'kiosk_devices', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
