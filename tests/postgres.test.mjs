import test from 'node:test';
import assert from 'node:assert/strict';
import { Pool } from 'pg';
import { once } from 'node:events';
import { createApp } from '../apps/server/dist/app.js';

test('PostgreSQL readiness and transaction-scoped advisory locking', async () => {
  assert.ok(process.env.DATABASE_URL, 'Set DATABASE_URL to a disposable test database');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 3, connectionTimeoutMillis: 3000 });
  const server = createApp({ checkDatabase: async () => { await pool.query('SELECT 1'); }, version: 'integration', assetsRoot: '/nonexistent' }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  let a, b;
  try {
    const res = await fetch('http://127.0.0.1:' + server.address().port + '/api/v1/health');
    assert.equal(res.status, 200);
    a = await pool.connect();
    b = await pool.connect();
    await a.query('BEGIN');
    await a.query('SELECT pg_advisory_xact_lock(5892, 6243)');
    await b.query('BEGIN');
    assert.equal((await b.query('SELECT pg_try_advisory_xact_lock(5892, 6243) AS acquired')).rows[0].acquired, false);
    await a.query('ROLLBACK');
    assert.equal((await b.query('SELECT pg_try_advisory_xact_lock(5892, 6243) AS acquired')).rows[0].acquired, true);
  } finally {
    try { if (a) await a.query('ROLLBACK'); } finally { a?.release(); }
    try { if (b) await b.query('ROLLBACK'); } finally { b?.release(); }
    await new Promise(resolve => server.close(resolve));
    await pool.end();
  }
});
