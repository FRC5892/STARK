import test from 'node:test';
import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import { createDatabase } from '../apps/server/dist/database.js';

test('Prisma migration supports numeric string IDs and unique constraint', async () => {
  assert.ok(process.env.DATABASE_URL, 'Set DATABASE_URL to a disposable test database');
  const db = createDatabase(process.env.DATABASE_URL);
  const externalId = '000' + randomInt(1, 999999999).toString().padStart(9, '0');
  let created;
  try {
    created = await db.orm.public.Student.create({ externalId, firstName: 'Synthetic', lastName: 'Test' });
    assert.equal(created.externalId, externalId);
    assert.equal(created.active, true);
    assert.equal((await db.orm.public.Student.where({ externalId }).first()).id, created.id);
    await assert.rejects(db.orm.public.Student.create({ externalId, firstName: 'Duplicate', lastName: 'Test' }));
    await assert.rejects(db.orm.public.Student.create({ externalId: 'NOT-NUMERIC', firstName: 'Synthetic', lastName: 'Test' }));
  } finally {
    if (created) await db.orm.public.Student.where({ id: created.id }).deleteFirst();
    await db.close();
  }
});

test('Prisma interactive transactions maintain advisory locks and atomically roll back writes', async () => {
  assert.ok(process.env.DATABASE_URL, 'Set DATABASE_URL to a disposable test database');
  const db = createDatabase(process.env.DATABASE_URL);
  const other = createDatabase(process.env.DATABASE_URL);
  const externalId = '001' + randomInt(1, 999999999).toString().padStart(9, '0');
  try {
    await assert.rejects(db.transaction(async tx => {
      // Cast the PostgreSQL void result to text so Prisma can decode it.
      await tx.query(tx.raw.sql`SELECT pg_advisory_xact_lock(5892, 6244)::text AS locked`.returnsRow({ locked: "pg/text@1" }).build());
      const [lock] = await other.query(other.raw.sql`SELECT pg_try_advisory_xact_lock(5892, 6244) AS acquired`.returnsRow({ acquired: "pg/bool@1" }).build());
      assert.equal(lock.acquired, false);
      await tx.orm.public.Student.create({ externalId, firstName: 'Synthetic', lastName: 'Rollback' });
      throw new Error('intentional rollback');
    }), /intentional rollback/);
    assert.equal(await db.orm.public.Student.where({ externalId }).first(), null);
    const [lock] = await other.query(other.raw.sql`SELECT pg_try_advisory_xact_lock(5892, 6244) AS acquired`.returnsRow({ acquired: "pg/bool@1" }).build());
    assert.equal(lock.acquired, true);
  } finally {
    await db.close();
    await other.close();
  }
});
