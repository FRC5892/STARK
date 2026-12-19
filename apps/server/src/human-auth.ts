import { Router, type ErrorRequestHandler, type RequestHandler } from 'express';
import session from 'express-session';
import { rateLimit } from 'express-rate-limit';
import connectPgSimple from 'connect-pg-simple';
import passport from 'passport';
import { Strategy as GoogleStrategy, type Profile } from 'passport-google-oauth20';
import { Pool } from 'pg';
import { z } from 'zod';
import { loadHumanPrincipal, resolveGoogleIdentity, type GoogleIdentity, type HumanPrincipal } from './human-identity.js';
import { createKioskAdmin, createKioskAuth } from './kiosk-auth.js';
import { createStaffAdmin } from './staff-admin.js';
import { createStudentAdmin } from './student-admin.js';
import type { createDatabase } from './database.js';

const sessionLifetime = 24 * 60 * 60 * 1000;
const rememberedSessionLifetime = 7 * sessionLifetime;

declare module 'express-session' {
  interface SessionData {
    rememberHumanSignIn?: boolean;
  }
}
const oauthStateLifetime = 8 * 60 * 60 * 1000;
const localOrigin = 'http://localhost:3000';
const canonicalOrigin = 'https://app.energy-stark.com';

const configSchema = z.object({
  origin: z.enum([canonicalOrigin, localOrigin]),
  clientId: z.string().min(1).optional(),
  clientSecret: z.string().min(1).optional(),
  sessionSecret: z.string().min(43), // at least 32 random bytes encoded as base64url
  bootstrapEmail: z.email(),
  barcodePilot: z.boolean().optional(),
  liveKioskRoster: z.boolean().optional(),
  // Local development only: sign in as an approved account without Google.
  devAuthBypass: z.boolean().optional(),
  devAuthEmail: z.email().optional(),
}).refine(config => config.devAuthBypass
  ? config.origin === localOrigin
  : Boolean(config.clientId && config.clientSecret) && !config.devAuthEmail);

export type HumanAuthConfig = z.infer<typeof configSchema>;

export function authConfigFromEnv(env: NodeJS.ProcessEnv): HumanAuthConfig | undefined {
  const devAuthBypass = env.STARK_DEV_AUTH_BYPASS === 'true';
  const values = {
    origin: env.STARK_ORIGIN,
    clientId: env.GOOGLE_CLIENT_ID || undefined,
    clientSecret: env.GOOGLE_CLIENT_SECRET || undefined,
    sessionSecret: env.STARK_SESSION_SECRET,
    bootstrapEmail: env.STARK_BOOTSTRAP_EMAIL,
    devAuthEmail: env.STARK_DEV_AUTH_EMAIL || undefined,
  };
  if (!devAuthBypass && Object.values(values).every(value => !value)) return undefined;
  if (devAuthBypass && env.NODE_ENV === 'production') {
    throw new Error('The development authentication bypass cannot run with NODE_ENV=production');
  }
  const result = configSchema.safeParse({...values,devAuthBypass,barcodePilot:env.STARK_BARCODE_PILOT==='true',liveKioskRoster:env.STARK_KIOSK_ROSTER==='true'});
  if (!result.success) throw new Error('Invalid or incomplete human authentication configuration');
  return result.data;
}

/** Synthetic Google subject for development sign-in; never issued by Google. */
export function devAuthSubject(email: string): string {
  return 'stark-dev-bypass:' + email.trim().toLowerCase();
}

/** Only call with the profile returned by Passport's Google userinfo request. */
export function googleIdentityFromProfile(profile: Profile): GoogleIdentity | null {
  const verified = profile.emails?.find(email => email.verified === true);
  if (profile.provider !== 'google' || !profile.id || !verified) return null;
  // Google is authoritative for Gmail and Google Workspace accounts, not an
  // externally hosted email that was verified only when the account was created.
  const email = verified.value.trim().toLowerCase();
  const domain = email.split('@').at(-1);
  if (domain !== 'gmail.com' && domain !== 'googlemail.com' && profile._json.hd !== domain) return null;
  return { subject: profile.id, email, emailVerified: true, displayName: profile.displayName };
}

export function createHumanAuth(db: ReturnType<typeof createDatabase>, connectionString: string, config: HumanAuthConfig) {
  const checked = configSchema.safeParse(config);
  if (!checked.success) throw new Error('Invalid human authentication configuration');
  const secure = config.origin === canonicalOrigin;
  const name = secure ? '__Host-stark-human' : 'stark-human-local';
  const cookie = { httpOnly: true, secure, sameSite: 'lax' as const, path: '/', maxAge: sessionLifetime };
  const pool = new Pool({ connectionString, max: 2, connectionTimeoutMillis: 2000, idleTimeoutMillis: 10000 });
  pool.on('error', () => console.error('STARK session pool error'));
  const PgStore = connectPgSimple(session);
  const store = new PgStore({ pool, tableName: 'human_sessions', schemaName: 'public',
    createTableIfMissing: false, disableTouch: true, ttl: sessionLifetime / 1000,
    errorLog: () => console.error('STARK session store error') });

  const auth = new passport.Passport();
  const devAuthBypass = config.devAuthBypass === true;
  if (devAuthBypass) {
    if (config.origin !== localOrigin) throw new Error('Development authentication bypass requires the local origin');
    console.warn('STARK development authentication bypass is enabled; Google sign-in is disabled');
  } else {
    if (!config.clientId || !config.clientSecret) throw new Error('Invalid human authentication configuration');
    auth.use(new GoogleStrategy({
      clientID: config.clientId,
      clientSecret: config.clientSecret,
      callbackURL: config.origin + '/api/v1/auth/google/callback',
      state: true,
      pkce: true,
    }, (_accessToken, _refreshToken, profile, done) => {
      const identity = googleIdentityFromProfile(profile);
      if (!identity) { done(null, false); return; }
      // No provider tokens are persisted. Session serialization stores only the user ID.
      void resolveGoogleIdentity(db, identity, config.bootstrapEmail).then(
        user => done(null, user || false),
        () => done(new Error('Identity verification unavailable')),
      );
    }));
  }

  auth.serializeUser((user, done) => done(null, (user as HumanPrincipal).id));
  auth.deserializeUser((id: string, done) => {
    void loadHumanPrincipal(db, id).then(user => done(null, user || false), () => done(new Error('Account lookup unavailable')));
  });

  const router = Router();
  router.use(['/auth','/admin'], (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    // Do not permit sessions or OAuth state on the provider-owned URL.
    if (req.get('host') !== new URL(config.origin).host) {
      if (req.method === 'GET' && req.path === '/google') {
        res.redirect(302, config.origin + '/api/v1/auth/google');
      } else res.status(421).json({ error: 'wrong_origin' });
      return;
    }
    next();
  });
  // Shared per-instance cap avoids trusting spoofable forwarded client IPs.
  router.use(['/auth/google', '/auth/google/callback'], rateLimit({ windowMs: 60_000, limit: 80,
    keyGenerator: () => 'human-oauth', standardHeaders: 'draft-8', legacyHeaders: false,
    message: { error: 'authentication_rate_limited' } }));
  router.use(['/auth','/admin'], session({
    name, secret: config.sessionSecret, store, cookie,
    // Compute terminates TLS ahead of Express; only session cookie security
    // consults X-Forwarded-Proto. Never use forwarded headers to authorize requests.
    proxy: secure, resave: false, saveUninitialized: false, rolling: false,
  }));
  router.use(['/auth','/admin'], auth.initialize());
  router.use(['/auth','/admin'], auth.session());
  const startGoogleSignIn: RequestHandler = (req, res, next) => {
    const remember = req.method === 'POST';
    // A cross-site link cannot opt in to a longer session.
    if (remember && req.get('origin') !== config.origin) {
      res.status(403).json({ error: 'invalid_origin' }); return;
    }
    if (!req.user) req.session.cookie.maxAge = oauthStateLifetime;
    req.session.rememberHumanSignIn = remember;
    next();
  };
  // Development bypass: sign in as an approved account (or the bootstrap email)
  // through the normal identity binding, roles, session and audit paths.
  const devSignIn: RequestHandler = (req, res, next) => {
    const requested = typeof req.query.email === 'string' ? req.query.email : undefined;
    const email = requested || config.devAuthEmail || config.bootstrapEmail;
    const remember = req.session.rememberHumanSignIn === true;
    resolveGoogleIdentity(db, { subject: devAuthSubject(email), email, emailVerified: true },
      config.bootstrapEmail).then(user => {
      if (!user) { res.redirect(303, '/admin/?auth=denied'); return; }
      req.logIn(user, error => {
        if (error) { next(error); return; }
        if (remember) req.session.cookie.maxAge = rememberedSessionLifetime;
        req.session.save(saveError => {
          if (saveError) { next(saveError); return; }
          res.redirect(303, '/admin/');
        });
      });
    }, () => next(new Error('Identity verification unavailable')));
  };
  const redirectToGoogle = devAuthBypass ? devSignIn : auth.authenticate('google', { scope: ['openid', 'email', 'profile'] });
  router.route('/auth/google')
    .get(startGoogleSignIn, redirectToGoogle)
    .post(startGoogleSignIn, redirectToGoogle);
  if (!devAuthBypass) router.get('/auth/google/callback',
    (req, res, next) => {
      // Carry the server-side preference through Passport's session rotation.
      res.locals.rememberHumanSignIn = req.session.rememberHumanSignIn === true;
      next();
    },
    auth.authenticate('google', { failureRedirect: '/admin/?auth=denied', failureMessage: false }),
    (req, res, next) => {
      if (!res.locals.rememberHumanSignIn) { res.redirect(303, '/admin/'); return; }
      req.session.cookie.maxAge = rememberedSessionLifetime;
      req.session.save(error => {
        if (error) { next(error); return; }
        res.redirect(303, '/admin/');
      });
    });
  router.get('/auth/me', (req, res) => {
    if (!req.user) { res.status(401).json({ error: 'not_authenticated' }); return; }
    res.json({ user: req.user });
  });
  router.post('/auth/logout', (req, res, next) => {
    // SameSite plus an exact Origin check protects this state-changing endpoint.
    if (req.get('origin') !== config.origin) { res.status(403).json({ error: 'invalid_origin' }); return; }
    req.logout(error => {
      if (error) { next(error); return; }
      req.session.destroy(destroyError => {
        if (destroyError) { next(destroyError); return; }
        res.clearCookie(name, { path: '/', httpOnly: true, secure, sameSite: 'lax' });
        res.status(204).end();
      });
    });
  });
  router.use('/admin/students', createStudentAdmin(db, config.origin));
  router.use('/admin/kiosks', createKioskAdmin(db, config.origin));
  router.use('/kiosk', createKioskAuth(db, config.origin, config.barcodePilot, config.liveKioskRoster, config.sessionSecret));
  router.use('/admin', createStaffAdmin(db, config.origin));
  const errors: ErrorRequestHandler = (_error, _req, res, next) => {
    if (res.headersSent) { next(new Error('Authentication request failed')); return; }
    if (_error?.type === 'entity.parse.failed' || _error?.type === 'entity.too.large') {
      res.status(400).json({error:'invalid_input'}); return;
    }
    // Never log request URLs, OAuth codes, profile payloads or provider errors.
    console.error('STARK authentication request failed');
    res.set('Cache-Control', 'no-store').status(503).json({ error: 'authentication_unavailable' });
  };
  router.use(errors);
  return { router, close: async () => { await store.close(); await pool.end(); } };
}
