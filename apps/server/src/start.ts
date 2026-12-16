import { createDatabase } from './database.js';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { createApp } from './app.js';

export function startServer(connectionString: string, port: number) {
  if (!connectionString) throw new Error('DATABASE_URL is required');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');

  const db = createDatabase(connectionString);
  const version = process.env.STARK_VERSION ??
    readFileSync(new URL('./version.txt', import.meta.url), 'utf8').trim();
  const app = createApp({
    checkDatabase: async () => { await db.orm.public.Student.select('id').first(); },
    version,
    assetsRoot: fileURLToPath(new URL('./web/', import.meta.url)),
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
}
