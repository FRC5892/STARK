# Development setup — foundation

Requires Node 24 LTS, npm and Docker Compose. Google sign-in, roster and account management, kiosk pairing, isolated Test mode, Pending checkout review and Hours reports are implemented. The standard hosted build does not enable official kiosk scans or classroom roster display. Self-service enrollment uses mentor-opened sessions; test with synthetic student data only. Google Sheets integration is not enabled. The owner approved Prisma 8 as the ORM and migration system for the entire application, including while it is in release candidate. We pin CLI 8.0.0-rc.45 and PostgreSQL ORM 8.0.0-rc.29; use only synthetic data. The node-postgres package is the underlying driver and remains useful for independent transaction tests. The hosted environment is synthetic-only.

Local full stack: `docker compose up --build`; open http://localhost:3000/kiosk/, /enrollment/ or /admin/. The health endpoint is /api/v1/health and returns 503 if the database cannot be reached. The kiosk and enrollment shells do not submit attendance or enrollment. Local Admin requires auth configuration; do not import student data.

### Admin UI fixture preview

For layout and workflow development without Google credentials, Docker, or a database:

1. Run `npm ci` and `npx playwright install chromium` once.
2. Run `npm run dev:admin` for the System role, or `npm run dev:admin -- --role mentor` for Mentor.

The command opens the actual Admin UI with live source updates in an isolated Chromium window. All API responses are synthetic, edits reset when the browser closes, and the preview cannot reach the real API or Google. Use pairing code `DEADBEEF01` in the preview. Close the window or press Ctrl+C to stop. Use `npm run dev:admin -- --check` for a headless smoke check of both roles. Use the real auth/integration tests and a separate development OAuth client when checking sign-in, permissions, or persistence. The preview is not a substitute for those checks.

### Full-stack sandbox without Google credentials

Run `npm ci`, `npx playwright install chromium`, then `npm run dev:full-stack`. Use a local Docker Compose installation and keep port 3000 free. The command starts the real Admin and Kiosk UI, server, and a freshly migrated PostgreSQL 17 database. Separate Chromium windows are opened for synthetic System, Mentor, and an unpaired kiosk. You can pair the kiosk and try workflows with actual database writes. Edits survive page reloads but are lost when the sandbox stops.

Only the Google provider exchange is simulated, using the local test harness. Session creation, role checks, pairing and persistence go through the real app. The sandbox binds to loopback, blocks external browser requests, and uses its own disposable Docker database instead of reading your .env or database settings. Activate the paired sandbox kiosk to exercise the normal attendance path (scanner or manual entry) against the sandbox database. Use synthetic student details and never connect it to production; no sandbox record contributes to production attendance. Close all sandbox windows or press Ctrl+C to clean up. Run `npm run dev:full-stack -- --check` for a headless smoke check including real attendance writes, roster persistence, provisional keypad entry, Pending and Hours. Use the approved dev OAuth client to test against Google itself.

### Host-run app with a dev OAuth client

For development with the app running on the host:

1. `docker compose up -d db`
2. `npm ci`
3. `npm run build`
4. Copy .env.example to .env. Export DATABASE_URL (and optionally DIRECT_URL) in the shell for migration commands; run `npm run db:migrate` and `npm run db:validate`, then run `node --env-file=.env apps/server/dist/index.js`. The production start command is `npm start`, with variables supplied by the environment.
5. `npm run lint`, `npm run typecheck`, `npm test`, `npm run check:bundle`.
6. With DATABASE_URL exported and pointing to a disposable test database, run `npm run test:integration`, then `npx playwright install chromium` and `npm run test:e2e` (stop any existing app on port 3000 first).

Edit `apps/server/src/prisma/contract.prisma`, run `npm run db:generate`, then `npx prisma migration plan --from <latest committed migration target hash> --name descriptive_name` (substitute the actual hash). Review the generated migration operations and DDL before applying. Commit the contract JSON/types, migration and snapshot. Never use automatic schema synchronization against production. When creating follow-up migrations, verify the database reference and migration chain on a disposable migrated database.

CI runs the same checks using a disposable Postgres 17 service. CI also assembles the actual Composer service artifact offline. The guarded main-only deployment job is enabled for synthetic releases; see [deployment instructions](DEPLOYMENT.md). Do not use a production database for integration tests. API routes share one `/api` boundary. Admin routes enforce sessions, server-side roles and exact-origin writes; the HTTP integration suite covers the protected route matrix.

On a pull request, a new commit cancels the older CI run for that same PR. Check the newest commit's result. Pushes to `main` and manually dispatched runs remain independent; production deploys continue to use their own queue.

See the [dependency policy](DEPENDENCIES.md) before adding, replacing, or removing a package.

## Human identity foundation

The additive migration introduces approved User accounts, a durable singleton bootstrap marker and security audit entries with restricted foreign keys. The server-side identity service accepts only verified Google identity claims supplied by the server-side OAuth adapter, normalizes the approved email, binds a unique stable Google subject under an advisory transaction lock, and resolves current active roles from the database. Bootstrap requires a privately configured exact approved email, no existing users and no prior bootstrap marker. Google OAuth establishes a server-side session for approved accounts. Configure Google credentials only for approved environments. All future account mutations must share the identity lock, protect the last active SYSTEM_ADMIN and audit changes.

The integration test must run on a fresh disposable PostgreSQL database with no human accounts. It tests concurrent bootstrap, duplicate identity rejection, role changes and revocation, and cleans up only its synthetic fixtures.

## Human OAuth and session testing

A plain `docker compose up --build` starts unauthenticated shells: Compose supplies the database and port, not the OAuth settings. Use the host Node process with `--env-file=.env` for a disposable local sign-in configuration. The Admin page loads without authentication configuration but cannot sign users in without all five local auth settings in .env.example. A configured local origin must be http://localhost:3000; do not use real student records. Authentication is restricted to Google-authoritative verified Gmail or Workspace email addresses (external-email Google accounts are rejected). Sessions use signed HttpOnly, SameSite=Lax cookies and a Prisma-migrated PostgreSQL store. A new sign-in lasts a fixed 24 hours by default or seven days with “Keep me signed in”; ordinary use does not extend the deadline. The connect-pg-simple adapter uses the existing Prisma Postgres database with a bounded separate pool; application data uses Prisma, including parameterized SQL for some attendance and reporting operations. There is no production authentication bypass, no token storage, and no automatic schema creation.

The integration suite runs sequentially against a disposable Postgres 17 database with no pre-existing human accounts/sessions. It intercepts synthetic Google token/userinfo requests to exercise state, PKCE, identity binding, session rotation, process restart, revocation and logout CSRF; it does not send OAuth requests to Google. Test real Google authentication separately using the approved test client after CI and deployment.

## Kiosk pairing and activation (synthetic only)

On the deployed canonical URL or configured local localhost origin, open /kiosk/ on the target browser and generate a code. Sign into /admin/ on a separate browser with the System role, open Settings → Kiosks, select Add kiosk, enter the ten-character code and device name, then select Add. The original browser should claim the approval and show Standby; use Check approval if needed. Open Edit, set Kiosk status to Active, and save; refresh kiosk status (or wait for the visible-page status check). Register a second device the same way without deactivating the first. Multiple already-enabled kiosks can record attendance without an Admin switch. Edit kiosk also allows renaming, disabling without unpairing, or revoking to return the device to setup. Use isolated Test mode with synthetic IDs to exercise check-in and checkout without altering official records. For disposable local barcode and roster pilots, follow the separate flags and boundaries in [deployment operations](DEPLOYMENT.md#classroom-kiosk-roster). The integration test uses synthetic Google profiles and a disposable migrated PostgreSQL database; it verifies origin/role checks, pairing expiry and reuse, browser binding, concurrent activation and DB uniqueness, switch-back identity, persistence across server restart, revocation and audit. Hardware and actual browser-cookie persistence testing remain owner acceptance steps.
