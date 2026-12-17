# Development setup — foundation

Requires Node 24 LTS, npm and Docker Compose. The current skeleton intentionally has no attendance, roster or authentication features and no student data. The owner approved Prisma 8 as the ORM and migration system for the entire application, including while it is in release candidate. We pin CLI 8.0.0-rc.41 and PostgreSQL ORM 8.0.0-rc.28; use only synthetic data. The node-postgres package is the underlying driver and remains useful for independent transaction tests. The hosted environment is synthetic-only.

Local full stack: `docker compose up --build`; open http://localhost:3000/kiosk/, /enrollment/ or /admin/. The health endpoint is /api/v1/health and returns 503 if the database cannot be reached. These are non-operational shells; do not import student data.

For development with the app running on the host:

1. `docker compose up -d db`
2. `npm ci`
3. `npm run build`
4. Copy .env.example to .env. Export DATABASE_URL (and optionally DIRECT_URL) in the shell for migration commands; run `npm run db:migrate` and `npm run db:validate`, then run `node --env-file=.env apps/server/dist/index.js`. The production start command is `npm start`, with variables supplied by the environment.
5. `npm run lint`, `npm run typecheck`, `npm test`, `npm run check:bundle`.
6. With DATABASE_URL exported and pointing to a disposable test database, run `npm run test:integration`, then `npx playwright install chromium` and `npm run test:e2e` (stop any existing app on port 3000 first).

Edit `apps/server/src/prisma/contract.prisma`, run `npm run db:generate`, then `npx prisma migration plan --from <latest committed migration target hash> --name descriptive_name` (substitute the actual hash). Review the generated migration operations and DDL before applying. Commit the contract JSON/types, migration and snapshot. Never use automatic schema synchronization against production. When creating follow-up migrations, verify the database reference and migration chain on a disposable migrated database.

CI runs the same checks using a disposable Postgres 17 service. CI also assembles the actual Composer service artifact offline. The guarded main-only deployment job is enabled for synthetic releases; see [deployment instructions](DEPLOYMENT.md). Do not use a production database for integration tests. Helmet and response cache policy are initial guardrails, not a complete authorization system.

## Human identity foundation

The additive migration introduces approved User accounts, a durable singleton bootstrap marker and security audit entries with restricted foreign keys. The server-side identity service accepts only verified Google identity claims supplied by the future OAuth adapter, normalizes the approved email, binds a unique stable Google subject under an advisory transaction lock, and resolves current active roles from the database. Bootstrap requires a privately configured exact approved email, no existing users and no prior bootstrap marker. The service has no public API or OAuth session yet. Do not configure Google credentials until the OAuth and session adapter is reviewed. All future account mutations must share the identity lock, protect the last active SYSTEM_ADMIN and audit changes.

The integration test must run on a fresh disposable PostgreSQL database with no human accounts. It tests concurrent bootstrap, duplicate identity rejection, role changes and revocation, and cleans up only its synthetic fixtures.

## Human OAuth and session testing

The admin shell is unavailable without all five local auth settings in .env.example. A configured local origin must be http://localhost:3000; do not use real student records. Authentication is restricted to Google-authoritative verified Gmail or Workspace email addresses (external-email Google accounts are rejected). Sessions are signed, HTTP-only, SameSite=Lax, eight hours, and stored in a Prisma-migrated PostgreSQL table. The connect-pg-simple adapter uses the existing Prisma Postgres database with a bounded separate pool; only the session adapter uses SQL directly. There is no production authentication bypass, no token storage, and no automatic schema creation.

The integration suite runs sequentially against a disposable Postgres 17 database with no pre-existing human accounts/sessions. It intercepts synthetic Google token/userinfo requests to exercise state, PKCE, identity binding, session rotation, process restart, revocation and logout CSRF; it does not send OAuth requests to Google. Test real Google authentication separately using the approved test client after CI and deployment.
