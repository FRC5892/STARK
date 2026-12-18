import express from 'express';
import helmet from 'helmet';
import { resolve } from 'node:path';
import { readinessSchema } from '@stark/shared';
import { createReadinessCheck } from './readiness.js';

export interface AppOptions {
  checkDatabase: () => Promise<void>;
  version: string;
  assetsRoot: string;
  humanAuth?: express.Router;
}

export function createApp({ checkDatabase, version, assetsRoot, humanAuth }: AppOptions) {
  const app = express();
  const checkReadiness = createReadinessCheck(checkDatabase);
  app.disable('x-powered-by');
  app.use(helmet());
  app.use('/api/v1', (_req, res, next) => { res.set('X-STARK-Version', version); next(); });
  // Lightweight release probe: no session, no database query.
  app.get('/api/v1/version', (_req, res) => res.set('Cache-Control', 'no-store').json({ version }));
  app.get('/api/v1/health', async (_req, res) => {
    res.set('Cache-Control', 'no-store');
    const ready = await checkReadiness();
    const body = readinessSchema.parse({ service: 'stark', status: ready ? 'ready' : 'unavailable', version });
    res.status(ready ? 200 : 503).json(body);
  });
  if (humanAuth) app.use('/api/v1', humanAuth);
  else app.use(['/api/v1/auth','/api/v1/admin','/api/v1/kiosk/status','/api/v1/kiosk/pair/start','/api/v1/kiosk/pair/claim'], (_req, res) => res.set('Cache-Control', 'no-store').status(503).json({ error: 'authentication_unavailable' }));
  app.use('/api', (_req, res) => {
    res.set('Cache-Control', 'no-store').status(404).json({ error: 'not_found' });
  });
  // A form submission to STARK can navigate to Google via its OAuth redirect.
  // Only the Admin document needs this additional destination.
  app.get(['/admin/', '/admin/index.html'], helmet.contentSecurityPolicy({
    directives: { 'form-action': ["'self'", 'https://accounts.google.com'] },
  }));
  for (const name of ['kiosk', 'enrollment', 'admin']) {
    const dir = resolve(assetsRoot, name, 'dist');
    app.use('/' + name, express.static(dir, {
      index: 'index.html',
      // A deploy can preserve timestamps and the HTML byte length even when its
      // hashed asset references change. Do not let a stale validator produce 304.
      etag: false,
      lastModified: false,
      setHeaders(res, path) {
        // Keep the Origin header on the Admin sign-in form's same-origin POST.
        // Unlike no-referrer, same-origin preserves it without sending a referrer to Google.
        if (name === 'admin' && path === resolve(dir, 'index.html')) res.setHeader('Referrer-Policy', 'same-origin');
        res.setHeader('Cache-Control', path.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-store');
      },
    }));
  }
  app.get('/', (_req, res) => res.redirect(302, '/kiosk/'));
  app.use((_req, res) => res.status(404).type('text').send('Not found'));
  return app;
}
