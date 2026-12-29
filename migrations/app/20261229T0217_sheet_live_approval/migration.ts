#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/19d4e8fc233e689d22e03c04b8a9f1874db9df1e3dcdc23d477754e055eff4e8/contract';
import endContract from '../../snapshots/19d4e8fc233e689d22e03c04b8a9f1874db9df1e3dcdc23d477754e055eff4e8/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/3898dc4ab6fb60d2972791cee2150e41f4371a14ed59e0c8fd1b97f38e3f824d/contract';
import startContract from '../../snapshots/3898dc4ab6fb60d2972791cee2150e41f4371a14ed59e0c8fd1b97f38e3f824d/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropCheckConstraint({
        schema: 'public',
        table: 'data_transfer_audit',
        constraint: 'data_transfer_audit_valid_d39f9de6',
      }),
      this.addColumn({
        schema: 'public',
        table: 'sheet_sync_connections',
        column: col('audience_approval', 'json', { codecRef: { codecId: 'pg/json@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'sheet_sync_connections',
        column: col('report_index_marker', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'data_transfer_audit',
        constraint: 'data_transfer_audit_valid_b806bdef',
        expression: sql`action IN ('ROSTER_CSV_EXPORT','ROSTER_CSV_PREVIEW','ROSTER_CSV_IMPORT','HOURS_CSV_EXPORT','SHEETS_DRAFT_SAVED','SHEETS_ACTIVATED','SHEETS_PAUSED','SHEETS_RESUMED') AND (row_count IS NULL OR row_count >= 0) AND (from_day IS NULL) = (to_day IS NULL) AND (from_day IS NULL OR from_day <= to_day)`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'sheet_sync_connections',
        constraint: 'sheet_sync_live_approval_f8f1c3eb',
        expression: sql`(NOT enabled OR audience_approval IS NOT NULL) AND (report_index_marker IS NULL OR report_index_marker ~ '^[0-9a-f]{64}$')`,
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
