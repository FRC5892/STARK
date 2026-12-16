# Development setup — foundation

Requires Node 24 LTS, npm and Docker Compose. The current skeleton intentionally has no attendance, roster or authentication features and no student data. Database readiness uses node-postgres, which is also needed for the future session store; the Prisma ORM/migration integration is a separate proof of concept because the registry exposed Prisma 8 as a release candidate at implementation time, while platform documentation targets v8. No production provisioning or deployment is enabled.

Local full stack: `docker compose up --build`; open http://localhost:3000/kiosk/, /enrollment/ or /admin/. The health endpoint is /api/v1/health and returns 503 if the database cannot be reached. These are non-operational shells; do not import student data.

For development with the app running on the host:

1. `docker compose up -d db`
2. `npm ci`
3. `npm run build`
4. Copy .env.example to .env, then run `node --env-file=.env apps/server/dist/index.js`. The production start command is `npm start`, with variables supplied by the environment.
5. `npm run lint`, `npm run typecheck`, `npm test`, `npm run check:bundle`.
6. With DATABASE_URL exported and pointing to a disposable test database, run `npm run test:integration`, then `npx playwright install chromium` and `npm run test:e2e` (stop any existing app on port 3000 first).

CI runs the same checks using a disposable Postgres 17 service. Deployment and production migrations are deliberately not enabled until provider compatibility and credentials are verified. Do not use a production database for integration tests. Helmet and response cache policy are initial guardrails, not a complete authorization system.
