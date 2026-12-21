#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/ad8182f0607fc187983d4b9b34bca0fb69783bdff0101783dbc9f5844eafcbde/contract';
import endContract from '../../snapshots/ad8182f0607fc187983d4b9b34bca0fb69783bdff0101783dbc9f5844eafcbde/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/c778a11847d36f51de8dce789997f0993d4d5a077b62b235de230e1ff15cf34e/contract';
import startContract from '../../snapshots/c778a11847d36f51de8dce789997f0993d4d5a077b62b235de230e1ff15cf34e/contract.json' with { type: 'json' };
import { Migration, MigrationCLI } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropConstraint({
        schema: 'public',
        table: 'kiosk_activations',
        constraint: 'kiosk_activations_open_slot_key',
      }),
      this.addUnique({
        schema: 'public',
        table: 'kiosk_activations',
        constraint: 'kiosk_activations_device_id_open_slot_key',
        columns: ['device_id', 'open_slot'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
