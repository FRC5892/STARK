import { Pool } from 'pg';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error('DATABASE_URL is required');
const port = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');

const pool = new Pool({ connectionString, max: 4, connectionTimeoutMillis: 2000, query_timeout: 2000, statement_timeout: 2000 });
pool.on('error', () => console.error('Idle database connection failed'));
const app = createApp({
  checkDatabase: async () => { await pool.query('SELECT 1'); },
  version: process.env.STARK_VERSION ?? 'local',
  assetsRoot: fileURLToPath(new URL('../../', import.meta.url)),
});
const server = app.listen(port, '0.0.0.0', () => console.log('STARK listening on port ' + port));
let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  server.close(() => { void pool.end().catch(() => { process.exitCode = 1; }); });
  setTimeout(() => process.exit(1), 10000).unref();
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
