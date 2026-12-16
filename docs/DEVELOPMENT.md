# Development setup — foundation

Requires Node 24 LTS, npm and Docker Compose. The current skeleton intentionally has no attendance, roster or authentication features and no student data. The owner approved Prisma 8 as the ORM and migration system for the entire application, including while it is in release candidate. We pin CLI 8.0.0-rc.43 and PostgreSQL ORM 8.0.0-rc.28; use only synthetic data. The node-postgres package is the underlying driver and remains useful for independent transaction tests. No production provisioning or deployment is enabled.

Local full stack: `docker compose up --build`; open http://localhost:3000/kiosk/, /enrollment/ or /admin/. The health endpoint is /api/v1/health and returns 503 if the database cannot be reached. These are non-operational shells; do not import student data.

For development with the app running on the host:

1. `docker compose up -d db`
2. `npm ci`
3. `npm run build`
4. Copy .env.example to .env. Export DATABASE_URL (and optionally DIRECT_URL) in the shell for migration commands; run `npm run db:migrate` and `npm run db:validate`, then run `node --env-file=.env apps/server/dist/index.js`. The production start command is `npm start`, with variables supplied by the environment.
5. `npm run lint`, `npm run typecheck`, `npm test`, `npm run check:bundle`.
6. With DATABASE_URL exported and pointing to a disposable test database, run `npm run test:integration`, then `npx playwright install chromium` and `npm run test:e2e` (stop any existing app on port 3000 first).

Edit `apps/server/src/prisma/contract.prisma`, run `npm run db:generate`, then `npx prisma migration plan --name descriptive_name`. Review the generated migration operations and DDL before applying. Commit the contract JSON/types, migration and snapshot. Never use automatic schema synchronization against production. When creating follow-up migrations, verify the database reference and migration chain on a disposable migrated database.

CI runs the same checks using a disposable Postgres 17 service. CI also assembles the actual Composer service artifact offline. The guarded main-only deployment job stays disabled until owner setup; see [deployment instructions](DEPLOYMENT.md). Do not use a production database for integration tests. Helmet and response cache policy are initial guardrails, not a complete authorization system.
