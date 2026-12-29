import { createDatabase } from './database.js';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { createApp } from './app.js';
import { trustedProxyHops } from './client-rate-key.js';
import { startTestReceiptRetention } from './kiosk-test-retention.js';
import { logServerError } from './server-log.js';
import { authConfigFromEnv, createHumanAuth, type HumanAuthConfig } from './human-auth.js';

export function startServer(connectionString: string, port: number, authConfig: HumanAuthConfig | undefined = authConfigFromEnv(process.env)) {
  if (!connectionString) throw new Error('DATABASE_URL is required');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');
  const proxyHops = trustedProxyHops(process.env.STARK_TRUSTED_PROXY_HOPS);

  const db = createDatabase(connectionString);
  const humanAuth = authConfig ? createHumanAuth(db, connectionString, authConfig) : undefined;
  const version = process.env.STARK_VERSION ??
    readFileSync(new URL('./version.txt', import.meta.url), 'utf8').trim();
  const app = createApp({
    checkDatabase: async () => { await db.orm.public.Student.select('id').first(); },
    version,
    humanAuth: humanAuth?.router,
    assetsRoot: fileURLToPath(new URL('./web/', import.meta.url)),
    trustedProxyHops: proxyHops,
  });
  const retention=startTestReceiptRetention(db);
  // Resume an overdue sweep on incoming traffic even if the platform paused
  // this process and its interval while it was idle. Do not block requests.
  const server = app.listen(port, '0.0.0.0', () => console.log('STARK listening on port ' + port));
  server.on('request',()=>retention.check());
  let stopping = false;
  function stop() {
    if (stopping) return;
    stopping = true;
    server.close(() => { void retention.close().then(()=>Promise.all([db.close(), humanAuth?.close()])).catch(error => { logServerError('shutdown_failed', error); process.exitCode = 1; }); });
    setTimeout(() => process.exit(1), 10000).unref();
  }
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}
