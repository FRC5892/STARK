#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/5f358c3f35beb473c5ff2495ac0f904a7c74bf416f6f4112295e3768efb0f7da/contract';
import startContract from '../../snapshots/5f358c3f35beb473c5ff2495ac0f904a7c74bf416f6f4112295e3768efb0f7da/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/95310daf5446615aeb46158bed47653a3fe3bf0074be313f7c45478cfb7dc945/contract';
import endContract from '../../snapshots/95310daf5446615aeb46158bed47653a3fe3bf0074be313f7c45478cfb7dc945/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'sheet_sync_runs',
        column: col('daily_hours_tab_id', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'sheet_sync_runs',
        column: col('mode', 'text', {
          notNull: true,
          default: lit('live'),
          codecRef: { codecId: 'pg/text@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'sheet_sync_runs',
        column: col('roster_tab_id', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'sheet_sync_runs',
        constraint: 'sheet_sync_run_mode_2b67b3aa',
        expression: sql`mode IN ('live','sample') AND (mode <> 'sample' OR (trigger = 'manual' AND roster_tab_id IS NOT NULL AND daily_hours_tab_id IS NOT NULL AND roster_tab_id > 0 AND daily_hours_tab_id > 0 AND roster_tab_id <> daily_hours_tab_id))`,
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
