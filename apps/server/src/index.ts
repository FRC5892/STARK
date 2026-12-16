import { createDatabase } from './database.js';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error('DATABASE_URL is required');
const port = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');

const db = createDatabase(connectionString);
const app = createApp({
  checkDatabase: async () => { await db.orm.public.Student.select("id").first(); },
  version: process.env.STARK_VERSION ?? 'local',
  assetsRoot: fileURLToPath(new URL('../../', import.meta.url)),
});
const server = app.listen(port, '0.0.0.0', () => console.log('STARK listening on port ' + port));
let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  server.close(() => { void db.close().catch(() => { process.exitCode = 1; }); });
  setTimeout(() => process.exit(1), 10000).unref();
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
