#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/bd49fc211fe455305909bfc1287758bef41ca386fb3ec0cd6fc210aa2e7e3e31/contract';
import endContract from '../../snapshots/bd49fc211fe455305909bfc1287758bef41ca386fb3ec0cd6fc210aa2e7e3e31/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/c0fa9f21822e3c2d9f67283886a23478f413ad69646c04919f1fe08f426504fc/contract';
import startContract from '../../snapshots/c0fa9f21822e3c2d9f67283886a23478f413ad69646c04919f1fe08f426504fc/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, primaryKey } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        schema: 'public',
        table: 'human_sessions',
        columns: [
          col('expire', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('sess', 'json', { notNull: true, codecRef: { codecId: 'pg/json@1' } }),
          col('sid', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['sid'])],
      }),
      this.createIndex({
        schema: 'public',
        table: 'human_sessions',
        index: 'human_sessions_expire_idx_de184067',
        columns: ['expire'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
