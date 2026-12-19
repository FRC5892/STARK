#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/1abffddc3de25c27fd1514afacd236f3f9910767569696c06dde419199e4b06c/contract';
import startContract from '../../snapshots/1abffddc3de25c27fd1514afacd236f3f9910767569696c06dde419199e4b06c/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/9475bd0b6d122babca4470a57ae1fe2495eb36440efd3678bab6c83750ca3243/contract';
import endContract from '../../snapshots/9475bd0b6d122babca4470a57ae1fe2495eb36440efd3678bab6c83750ca3243/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropCheckConstraint({
        schema: 'public',
        table: 'kiosk_test_scans',
        constraint: 'kiosk_test_synthetic_only_66736f13',
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'kiosk_test_scans',
        constraint: 'kiosk_test_valid_badge_and_outcome_f7864634',
        expression: sql`badge ~ '^[0-9]+$' AND char_length(badge) <= 64 AND outcome IN ('checked_in','checked_out','duplicate_scan')`,
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
