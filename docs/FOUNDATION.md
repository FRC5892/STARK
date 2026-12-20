# Phase 1 — Foundation plan

Historical foundation plan. CI and the first synthetic deployment were completed. See [deployment operations](DEPLOYMENT.md) for current scope and the [pilot checklist](PILOT_CHECKLIST.md) for remaining acceptance evidence.

## 1A. Provider feasibility
Validate current Prisma Compute and Prisma Postgres availability, supported execution model, Express/Passport/session compatibility, network/connection handling, quotas and cost, GitHub integration and controlled migrations. Verify custom domain HTTPS, production ownership, readiness, rollback and backup options. Record the evidence, limitations and recommendation. Heroku is the fallback if requirements cannot be met. No paid subscription or production resource without team approval.

## 1B. Local skeleton
Set up the npm workspaces in the architecture's proposed layout, TypeScript, Express readiness endpoint, three distinct Vite entry bundles, Prisma/PostgreSQL and Docker Compose. Use synthetic seed data only. Provide .env.example with placeholders and documented local commands. Establish node-based unit tests, real PostgreSQL integration tests, browser smoke tests, lint/type checks/build and initial bundle budgets. Validate supported versions and schema/transaction locking. Use the isolated [Admin fixture preview](DEVELOPMENT.md#admin-ui-fixture-preview) for mock sign-in; no auth bypass ships. Implement Google OAuth/session smoke validation with approved test accounts when credentials are supplied.

## 1C. CI and first deployment
Set up CI on PRs and main, protected-branch review requirements and merge-triggered deployment after passing checks. Serialize releases, apply reviewed migrations in a controlled step and verify readiness. Configure the approved provider and domain only after access, billing and DNS are authorized. Do not deploy an attendance feature or real student records. Test restore and document rollback; app rollback is not database rollback. Record current limitations.

## 1D. Measurement and exit
Measure compressed kiosk bundle, cached/warm startup, idle CPU/memory, connectivity failure and recovery, available endpoint request/query counts, cold starts and projected monthly usage. Test the actual Pi 3B+ and scanner when available. Attendance acknowledgement/transaction metrics follow once attendance exists. Use the architecture's Phase 1 exit criteria, not unverified status claims.

## Open decisions / owner input
- Confirm America/Chicago timezone, student data retention and school approval.
- Owner decision (December 16, 2026): initial SYSTEM_ADMIN via one-time bootstrap for a privately configured approved Google email; later accounts are managed in STARK. Do not permit self-registration or automatic re-bootstrap after initialization. Document account recovery and Google OAuth test credentials before enabling authentication. Canonical origin is `https://app.energy-stark.com`.
- Clarify whether participating teams share one roster/policy or need separate reporting; do not introduce tenancy without approval.
- Confirm exact approval selector/claimed-hour treatment, scanner discrimination, stale threshold and recovery of revoked-device pending requests during relevant phases.
- Record decisions in the PRD/architecture or a reviewed decision record before relying on them.

The detailed development, deployment, kiosk setup and operations guides will be written alongside verified implementation; they must not imply that setup steps have already been tested.
