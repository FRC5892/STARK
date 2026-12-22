# Foundation plan (historical)

This was the initial implementation plan. CI, the application foundation and the first synthetic deployment are complete. For current behavior see the [requirements](PRD.md), [architecture](ARCHITECTURE.md), [development guide](DEVELOPMENT.md), [deployment operations](DEPLOYMENT.md) and [pilot checklist](PILOT_CHECKLIST.md).

## 1A. Provider feasibility

Evaluate Prisma Compute and Prisma Postgres for Express, OAuth sessions, connections, costs, GitHub integration, migrations, TLS, rollback and backup. Use Heroku if requirements cannot be met. No paid resources or real student data without approval. See the [historical evaluation](HOSTING_FEASIBILITY.md).

## 1B. Local skeleton

Build a TypeScript/npm workspace with Express, readiness checks, three Vite entry bundles, Prisma/PostgreSQL, Docker Compose and synthetic fixtures. Add lint, type checks, unit tests, real database integration tests, browser smoke tests and bundle budgets. The [Admin fixture preview](DEVELOPMENT.md#admin-ui-fixture-preview) simulates API responses without a production authentication bypass.

## 1C. CI and first deployment

Gate the initial synthetic deployment on CI. Serialize releases, control migrations, verify readiness and document rollback. Protect the main branch as repository settings permit. Configure approved domain/TLS and OAuth only with authorization. A service rollback does not restore data.

## 1D. Measurement and exit

Measure compressed bundles, startup, idle resources, cold starts, network recovery and provider request/database quotas. Test physical kiosk hardware and attendance latency once available. Record observed results instead of treating unrun tests as passing.

## Decisions and follow-up

- The initial System Administrator is bootstrapped once from a privately configured approved Google email; additional approved users are managed through Admin. No self-registration or automatic re-bootstrap.
- The app currently uses America/Chicago for attendance dates and one shared roster. See current requirements before changing team boundaries or time handling.
- Use the current requirements and architecture for attendance review, scanner rules, stale requests and recovery; do not rely on the original unanswered questions.
- School approval, retention, physical-device acceptance and independent hosted recovery remain launch requirements; record outcomes in the pilot checklist.
