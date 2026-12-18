import type { createDatabase } from './database.js';

type DB = ReturnType<typeof createDatabase>;
export type Transaction = Parameters<Parameters<DB['transaction']>[0]>[0];

// Writers which acquire both locks must take the roster/staff lock first.
// Attendance and kiosk lifecycle changes share this order.
export async function rosterLock(tx: Transaction) {
  await tx.query(tx.raw.sql`SELECT pg_advisory_xact_lock(5892, 6245)::text AS locked`.returnsRow({locked:'pg/text@1'}).build());
}

export async function activationLock(tx: Transaction) {
  await tx.query(tx.raw.sql`SELECT pg_advisory_xact_lock(5892, 6244)::text AS locked`.returnsRow({locked:'pg/text@1'}).build());
}
