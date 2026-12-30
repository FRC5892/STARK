#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/19d4e8fc233e689d22e03c04b8a9f1874db9df1e3dcdc23d477754e055eff4e8/contract';
import startContract from '../../snapshots/19d4e8fc233e689d22e03c04b8a9f1874db9df1e3dcdc23d477754e055eff4e8/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/22b249532f93fbc3a38534d6118c608b6fd00761be5b67b67e4e1e66ade7cfb9/contract';
import endContract from '../../snapshots/22b249532f93fbc3a38534d6118c608b6fd00761be5b67b67e4e1e66ade7cfb9/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropConstraint({
        schema: 'public',
        table: 'students',
        constraint: 'students_external_id_key',
      }),
      this.addColumn({
        schema: 'public',
        table: 'students',
        column: col('id_slot', 'text', {
          default: lit('assigned'),
          codecRef: { codecId: 'pg/text@1' },
        }),
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'students',
        constraint: 'students_id_assignment_fcc4e37e',
        expression: sql`(id_slot IS NULL AND NOT active) OR (id_slot IS NOT NULL AND id_slot = 'assigned')`,
      }),
      this.addUnique({
        schema: 'public',
        table: 'students',
        constraint: 'students_external_id_id_slot_key',
        columns: ['external_id', 'id_slot'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
