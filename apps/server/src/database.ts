import postgres from '@prisma/orm-postgres/runtime';
import { contractFromJson } from '@prisma/orm-postgres/static';
import type { Contract } from './prisma/contract.js';
import contractJson from './prisma/contract.json' with { type: 'json' };

const contract = contractFromJson<Contract>(contractJson);

export function createDatabase(url: string) {
  return postgres({ contract, url, poolOptions: { max: 4, connectionTimeoutMillis: 2000 }, transactionOptions: { timeout: 5000 } });
}
