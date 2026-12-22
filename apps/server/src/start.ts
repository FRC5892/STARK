import { createDatabase } from './database.js';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { createApp } from './app.js';
import { logServerError } from './server-log.js';
import { authConfigFromEnv, createHumanAuth, type HumanAuthConfig } from './human-auth.js';

export function startServer(connectionString: string, port: number, authConfig: HumanAuthConfig | undefined = authConfigFromEnv(process.env)) {
  if (!connectionString) throw new Error('DATABASE_URL is required');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');

  const db = createDatabase(connectionString);
  const humanAuth = authConfig ? createHumanAuth(db, connectionString, authConfig) : undefined;
  const version = process.env.STARK_VERSION ??
    readFileSync(new URL('./version.txt', import.meta.url), 'utf8').trim();
  const app = createApp({
    checkDatabase: async () => { await db.orm.public.Student.select('id').first(); },
    version,
    humanAuth: humanAuth?.router,
    assetsRoot: fileURLToPath(new URL('./web/', import.meta.url)),
  });
  const server = app.listen(port, '0.0.0.0', () => console.log('STARK listening on port ' + port));
  let stopping = false;
  function stop() {
    if (stopping) return;
    stopping = true;
    server.close(() => { void Promise.all([db.close(), humanAuth?.close()]).catch(error => { logServerError('shutdown_failed', error); process.exitCode = 1; }); });
    setTimeout(() => process.exit(1), 10000).unref();
  }
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}
