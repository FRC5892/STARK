# Development setup — foundation

Requires Node 24 LTS, npm and Docker Compose. The foundation implements Google authentication, roster and account management, and kiosk pairing and activation. Attendance, reporting, and public enrollment workflows are not implemented. The owner approved Prisma 8 as the ORM and migration system for the entire application, including while it is in release candidate. We pin CLI 8.0.0-rc.45 and PostgreSQL ORM 8.0.0-rc.29; use only synthetic data. The node-postgres package is the underlying driver and remains useful for independent transaction tests. The hosted environment is synthetic-only.

Local full stack: `docker compose up --build`; open http://localhost:3000/kiosk/, /enrollment/ or /admin/. The health endpoint is /api/v1/health and returns 503 if the database cannot be reached. The kiosk and enrollment shells do not submit attendance or enrollment. Local Admin requires auth configuration; Compose reads optional settings from .env (its own DATABASE_URL and PORT take precedence). Do not import student data.

For development with the app running on the host:

1. `docker compose up -d db`
2. `npm ci`
3. `npm run build`
4. Copy .env.example to .env. Export DATABASE_URL (and optionally DIRECT_URL) in the shell for migration commands; run `npm run db:migrate` and `npm run db:validate`, then run `node --env-file=.env apps/server/dist/index.js`. The production start command is `npm start`, with variables supplied by the environment.
5. `npm run lint`, `npm run typecheck`, `npm test`, `npm run check:bundle`.
6. With DATABASE_URL exported and pointing to a disposable test database, run `npm run test:integration`, then `npx playwright install chromium` and `npm run test:e2e` (stop any existing app on port 3000 first).

Edit `apps/server/src/prisma/contract.prisma`, run `npm run db:generate`, then `npx prisma migration plan --from <latest committed migration target hash> --name descriptive_name` (substitute the actual hash). Review the generated migration operations and DDL before applying. Commit the contract JSON/types, migration and snapshot. Never use automatic schema synchronization against production. When creating follow-up migrations, verify the database reference and migration chain on a disposable migrated database.

CI runs the same checks using a disposable Postgres 17 service. CI also assembles the actual Composer service artifact offline. The guarded main-only deployment job is enabled for synthetic releases; see [deployment instructions](DEPLOYMENT.md). Do not use a production database for integration tests. Admin API groups enforce server-side roles and exact-origin writes; the HTTP integration suite covers the protected route matrix.

On a pull request, a new commit cancels the older CI run for that same PR. Check the newest commit's result. Pushes to `main` and manually dispatched runs remain independent; production deploys continue to use their own queue.

See the [dependency policy](DEPENDENCIES.md) before adding, replacing, or removing a package.

## Human identity foundation

The additive migration introduces approved User accounts, a durable singleton bootstrap marker and security audit entries with restricted foreign keys. The server-side identity service accepts only verified Google identity claims supplied by the server-side OAuth adapter, normalizes the approved email, binds a unique stable Google subject under an advisory transaction lock, and resolves current active roles from the database. Bootstrap requires a privately configured exact approved email, no existing users and no prior bootstrap marker. Google OAuth establishes a server-side session for approved accounts. Configure Google credentials only for approved environments. All future account mutations must share the identity lock, protect the last active SYSTEM_ADMIN and audit changes.

The integration test must run on a fresh disposable PostgreSQL database with no human accounts. It tests concurrent bootstrap, duplicate identity rejection, role changes and revocation, and cleans up only its synthetic fixtures.

## Human OAuth and session testing

The Admin page loads without authentication configuration but cannot sign users in without all five local auth settings in .env.example. A configured local origin must be http://localhost:3000; do not use real student records. Authentication is restricted to Google-authoritative verified Gmail or Workspace email addresses (external-email Google accounts are rejected). Sessions use signed HttpOnly, SameSite=Lax cookies and a Prisma-migrated PostgreSQL store. A new sign-in lasts a fixed 24 hours by default or seven days with “Keep me signed in”; ordinary use does not extend the deadline. The connect-pg-simple adapter uses the existing Prisma Postgres database with a bounded separate pool; only the session adapter uses SQL directly. There is no production authentication bypass, no token storage, and no automatic schema creation.

### Local sign-in without Google

For local development without a Google OAuth client, set `STARK_DEV_AUTH_BYPASS=true`, `STARK_ORIGIN=http://localhost:3000`, `STARK_SESSION_SECRET` (for example `openssl rand -base64 32 | tr '+/' '-_' | tr -d =`) and `STARK_BOOTSTRAP_EMAIL` in .env; leave the Google client settings empty. “Sign in with Google” then signs in immediately as `STARK_DEV_AUTH_EMAIL` (default: the bootstrap email, which becomes the first system administrator on an empty database). To act as another approved account, for example a mentor, open `http://localhost:3000/api/v1/auth/google?email=<approved email>`. The bypass uses the normal identity binding, roles, sessions and audit with a synthetic `stark-dev-bypass:` subject, so an account already bound to a real Google identity cannot use it, and an account bound by the bypass cannot later sign in with real Google on the same database. The server refuses to start with the bypass on any origin other than http://localhost:3000 or with `NODE_ENV=production`, and the session host check rejects other hosts. Never set it in a deployed environment.

The integration suite runs sequentially against a disposable Postgres 17 database with no pre-existing human accounts/sessions. It intercepts synthetic Google token/userinfo requests to exercise state, PKCE, identity binding, session rotation, process restart, revocation and logout CSRF; it does not send OAuth requests to Google. Test real Google authentication separately using the approved test client after CI and deployment.

## Kiosk pairing and activation (synthetic only)

On the deployed canonical URL or configured local localhost origin, open /kiosk/ on the target browser and generate a code. Sign into /admin/ on a separate browser as a system administrator, open Kiosks, select Add kiosk, enter the ten-character code and device name, then select Add. The original browser should claim the approval and show Standby; use Check approval if needed. Explicitly activate it from the registered devices list; refresh kiosk status (or wait for the visible-page status check). Register a second device the same way without deactivating the first. Switching requires confirmation; old activation closes and standby browser remains paired. Revocation returns the device to setup. No real student records or attendance scans are supported yet. The integration test uses synthetic Google profiles and a disposable migrated PostgreSQL database; it verifies origin/role checks, pairing expiry and reuse, browser binding, concurrent activation and DB uniqueness, switch-back identity, persistence across server restart, revocation and audit. Hardware and actual browser-cookie persistence testing remain owner acceptance steps.
