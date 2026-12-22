import {createEnrollmentAdmin,createPublicEnrollment} from './enrollment.js';
import { createAttendanceReports } from './attendance-reports.js';
import { createIntegrationReports } from './integration-reports.js';
import { createAttendanceReviews } from './attendance-reviews.js';
import { Router, type ErrorRequestHandler, type RequestHandler } from 'express';
import session from 'express-session';
import { rateLimit } from 'express-rate-limit';
import connectPgSimple from 'connect-pg-simple';
import passport from 'passport';
import { Strategy as GoogleStrategy, type Profile } from 'passport-google-oauth20';
import { Pool } from 'pg';
import { z } from 'zod';
import { hasPermission, loadHumanPrincipal, resolveGoogleIdentity, type GoogleIdentity, type HumanPrincipal } from './human-identity.js';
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
  clientId: z.string().min(1),
  clientSecret: z.string().min(1),
  sessionSecret: z.string().min(43), // at least 32 random bytes encoded as base64url
  bootstrapEmail: z.email(),
  barcodePilot: z.boolean().optional(),
  liveKioskAttendance: z.boolean().optional(),
  liveKioskRoster: z.boolean().optional(),
});

export type HumanAuthConfig = z.infer<typeof configSchema>;

export function authConfigFromEnv(env: NodeJS.ProcessEnv): HumanAuthConfig | undefined {
  const values = {
    origin: env.STARK_ORIGIN,
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    sessionSecret: env.STARK_SESSION_SECRET,
    bootstrapEmail: env.STARK_BOOTSTRAP_EMAIL,
  };
  if (Object.values(values).every(value => !value)) return undefined;
  const result = configSchema.safeParse({...values,barcodePilot:env.STARK_BARCODE_PILOT==='true',liveKioskAttendance:env.STARK_KIOSK_ATTENDANCE==='true',liveKioskRoster:env.STARK_KIOSK_ROSTER==='true'});
  if (!result.success) throw new Error('Invalid or incomplete human authentication configuration');
  return result.data;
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
  // Every Admin API requires a verified human session before its role or action policy runs.
  // OAuth entry points and kiosk pairing/device auth stay on their own branches.
  router.use('/admin',(req,res,next)=>{
    if(!req.user){res.status(401).json({error:'not_authenticated'});return;}
    next();
  });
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
  const redirectToGoogle = auth.authenticate('google', { scope: ['openid', 'email', 'profile'] });
  router.route('/auth/google')
    .get(startGoogleSignIn, redirectToGoogle)
    .post(startGoogleSignIn, redirectToGoogle);
  router.get('/auth/google/callback',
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
  router.use('/admin/attendance/reviews', createAttendanceReviews(db, config.origin));
  router.use('/admin/attendance/reports', createAttendanceReports(db));
  router.use('/admin/integrations/attendance',createIntegrationReports(db,(req,res,next)=>{
    if(!req.user){res.status(401).json({error:'not_authenticated'});return;}
    if(!hasPermission(req.user as HumanPrincipal,'settings.manage')){
      res.status(403).json({error:'forbidden'});return;
    }
    next();
  }));
  router.use('/admin/enrollment',createEnrollmentAdmin(db,config.origin));
  router.use('/enrollment',createPublicEnrollment(db,config.origin));
  router.use('/admin/students', createStudentAdmin(db, config.origin));
  router.use('/admin/kiosks', createKioskAdmin(db, config.origin));
  router.use('/kiosk', createKioskAuth(db, config.origin, config.barcodePilot, config.liveKioskRoster, config.sessionSecret, config.liveKioskAttendance));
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
