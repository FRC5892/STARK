#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/3898dc4ab6fb60d2972791cee2150e41f4371a14ed59e0c8fd1b97f38e3f824d/contract';
import endContract from '../../snapshots/3898dc4ab6fb60d2972791cee2150e41f4371a14ed59e0c8fd1b97f38e3f824d/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/95310daf5446615aeb46158bed47653a3fe3bf0074be313f7c45478cfb7dc945/contract';
import startContract from '../../snapshots/95310daf5446615aeb46158bed47653a3fe3bf0074be313f7c45478cfb7dc945/contract.json' with { type: 'json' };
import { Migration, MigrationCLI } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createIndex({
        schema: 'public',
        table: 'attendance_sessions',
        index: 'attendance_sessions_meeting_day_idx_8f90a263',
        columns: ['meeting_day'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'attendance_sessions',
        index: 'attendance_sessions_open_slot_meeting_day_idx_2a12173d',
        columns: ['open_slot', 'meeting_day'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
