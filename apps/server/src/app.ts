import express from 'express';
import helmet from 'helmet';
import { resolve } from 'node:path';
import { createApiRouter } from './api.js';
import { requestErrors } from './server-log.js';

export interface AppOptions {
  checkDatabase: () => Promise<void>;
  version: string;
  assetsRoot: string;
  humanAuth?: express.Router;
  /** Reverse proxies whose X-Forwarded-For entry sets req.ip; 0 trusts none. */
  trustedProxyHops?: number;
}

export function createApp({ checkDatabase, version, assetsRoot, humanAuth, trustedProxyHops = 0 }: AppOptions) {
  const app = express();
  app.disable('x-powered-by');
  // Only rate-limit keys read req.ip. Trust a fixed number of proxy hops, never
  // the whole header, so a client cannot choose its own address.
  app.set('trust proxy', trustedProxyHops);
  app.use(helmet());
  app.use('/api', createApiRouter({ checkDatabase, version, humanAuth }));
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
  app.get(['/enroll','/enroll/'], (_req,res)=>res.redirect(302,'/enrollment/'));
  app.get('/', (_req, res) => res.redirect(302, '/kiosk/'));
  app.use((_req, res) => res.status(404).type('text').send('Not found'));
  app.use(requestErrors(500));
  return app;
}
