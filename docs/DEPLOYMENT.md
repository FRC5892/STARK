# STARK deployment operations

Current status: CI-gated synthetic deployment is running at [app.energy-stark.com](https://app.energy-stark.com). Google sign-in, Admin roster and device management, isolated kiosk Test mode, and Hours and Pending reports are available. Official kiosk check-ins and the classroom roster are disabled in the standard hosted build. Use the [synthetic pilot checklist](PILOT_CHECKLIST.md) before using real data.

History: the initial synthetic deployment was verified on main in [run 12](https://github.com/FRC5892/STARK/actions/runs/49727043457). The owner confirmed the custom domain is loading on December 16, 2026. The subsequent project rename to STARK failed deployment in [run 14](https://github.com/FRC5892/STARK/actions/runs/49984412402): Composer's stack state is keyed by the original root address. Restore only the original Composer root `majestic-lime-chipmunk` in Git while keeping the Prisma Console project display name `STARK`. The pinned Composer provider resolves projects by logical ID first, then display name. If Prisma retained the old logical ID, the original root should recover the existing stack; if it did not, the release should fail rather than create a project because no provisioning region is supplied. [Run 18](https://github.com/FRC5892/STARK/actions/runs/49985811564) proved that the original logical ID was retained and both the provider and custom URLs served the correct commit. Do not destroy, recreate or reset resources. The single hosted environment is named production by Prisma; use synthetic data only until the documented production gates are approved. The additive identity migration was also successfully deployed in [run 19](https://github.com/FRC5892/STARK/actions/runs/49986474497).

## Design

- One Prisma Compute service (`majestic-lime-chipmunk.web`) and one Prisma Postgres database, defined in `module.mjs`. Composer applies the reviewed on-disk migration chain to the emitted contract before releasing the dependent service. Do not use schema push or run migrations in request handling.
- One portable Express server, with thin entry points for Node/Docker and Compute. The regular Node app continues to read DATABASE_URL; Compute obtains its bound database URL and port from the service declaration. Both use the same Prisma 8 runtime and pool settings. Build packages static frontend assets into the server output rather than relying on files outside that artifact.
- Composer tooling is pinned to 0.45.0 (Prisma CLI 8.0.0-rc.45) alongside the existing Prisma 8 RC CLI/runtime. Compute runs deployed Node-compatible code using Bun; CI tests the Node version and Composer packaging, but actual hosted runtime must be validated.
- The CI workflow deploy job requires all verification steps to succeed, only runs on main (push or manually dispatched from main), and is disabled unless STARK_DEPLOY_ENABLED is true. A serialized deploy refuses an outdated main revision. No preview deployment jobs are defined. The GitHub integration may still represent Git branch metadata.
- OIDC grants a short-lived workspace credential to the official deploy action; do not add a persistent service token. The action is pinned to a reviewed commit and its outcome must actually be succeeded, not skipped-no-credential. The release check pins the existing provider HTTPS origin, checks exact Git SHA, database readiness and all three frontend JS bundles at both the provider URL and the custom domain. The action URL is never used as shell code.

## One-time owner setup after the configuration PR merges

1. In [Prisma Console](https://console.prisma.io/), use a team-owned workspace and confirm Free plan, region, quota and ownership. Connect/import FRC5892/STARK into the existing project displayed as **STARK** (original Composer root `majestic-lime-chipmunk`) with **GitHub Actions** as the builder, not Prisma Builds. Do not create an independent database: the Composer module manages the database. If the app is already connected, check its builder and project name first; do not delete resources without review.
2. Approve the Prisma GitHub App for only this repository if the organization requires approval. Prisma's setup PR #6 linked the project and corrected the module name and dependency pins. The redundant `.github/workflows/prisma-deploy.yml` is removed; only the reviewed `.github/workflows/ci.yml` may deploy. Do not re-enable the generic provider-generated workflow or deploy feature branches.
3. The existing project already has a region. The release workflow deliberately does not supply `PRISMA_REGION`, which Prisma documents as required to provision a new project. The old repository variable can be removed. Do not recreate the project or change its region.
4. Add repository variable STARK_DEPLOY_ENABLED = `true` only after steps 1–3 and review. In **Actions → CI → Run workflow**, select main. This runs the same complete verification job before releasing. Future main merges trigger it automatically. No long-lived token or DATABASE_URL is required in GitHub.
5. Inspect the deployment job. If credentials are missing, the action may skip but STARK's verification step deliberately fails the job. The job must report a healthy current commit and three functioning frontend bundles. Confirm the URL and resource names in Prisma Console. No student roster or real IDs.

Never rename the internal Composer root without a supported deploy-state migration procedure. The Console display name may differ if the existing logical ID remains resolvable. The STARK brand and custom domain are independent of these internal names.

## Custom domain

Canonical application origin: https://app.energy-stark.com. Namecheap DNS hosts use relative names (e.g. `app`); keep the Prisma-provided CNAME target and TXT ownership-verification record in place. Prisma manages HTTPS certificates. Before merging the OAuth PR, complete the four private variables and Google test client described in [Google sign-in setup](GOOGLE_AUTH_SETUP.md). The owner confirmed all three shells load. Do not configure OAuth or kiosk credentials on the provider-issued URL; use the canonical origin for those flows once implemented.

## Traffic protection

The public version probe does not touch PostgreSQL. The public readiness route shares one database check at a time per process and reuses its result for five seconds without permitting HTTP caching. A probe waiting more than four seconds reports unavailable; additional probes cannot start another database check while the first one is still running.

Admin data and mutations require authentication and server-side authorization. OAuth and kiosk setup/status have separate existing per-instance rate limits. These controls reduce database load, but they do not provide a global request limit or stop traffic before it reaches Compute. Do not use untrusted forwarded headers as client identity. Before relying on this during an event, confirm available provider-side protections for both the custom hostname and provider hostname. Any edge or DNS change needs separate review and a sign-in and kiosk smoke test.

## Runtime diagnostics

STARK writes structured JSON diagnostics to standard error (and recovery events to standard output), collected in the [Prisma Compute deployment runtime logs](https://www.prisma.io/docs/compute/deployments#logs). Inspect the active or affected version in Prisma Console, or use the authenticated Prisma CLI's `service logs` command for the web service. These logs are separate from the audited business records in PostgreSQL.

- `readiness_failed` distinguishes `database_error` from `timeout` and records elapsed milliseconds. One event per actual failed probe, not per cached or concurrent HTTP request. `readiness_recovered` appears after a subsequent successful probe. Readiness semantics and timeouts are unchanged.
- `request_failed` records a fixed operation area, method, response status, and safe error classification. Session pool, session store and shutdown failures also have distinct events.
- Known network/PostgreSQL/Prisma codes are allowlisted; unknown errors receive a generic classification. Do not log raw errors, messages, stacks, URLs, query strings, headers, SQL, student data, or credentials. Expected validation, malformed CSV/JSON, permission failures and other handled client errors remain normal responses rather than unexpected-error log entries.

## Release operation and rollback

- Review migrations and backward compatibility before merge. Configure the PR `verify` job as the required status check for `main` where repository settings permit. Do not require `deploy`, which is skipped on PRs; do not deploy feature branches.
- In the Actions log confirm the commit, exact provider URL and health results. In Console verify database and service versions, usage, region and startup logs. Test cold wake/reconnect, service restart, session persistence, cost and backup restoration with synthetic data.
- Disable automatic release by removing or setting STARK_DEPLOY_ENABLED to false. This prevents future jobs; an already running deploy must be reviewed separately. It does not shut down the live service.
- If deployment fails, inspect Console logs, then fix forward via a reviewed PR. Roll back a service version from Console only if the earlier application is compatible with the current schema; service rollback does not restore data or undo migrations. Do not destroy or reset the database to repair a release. Before rolling back the independent-kiosk release to a version that assumes one active kiosk, use the current Admin version to leave at most one kiosk active. If that cannot be done safely, fix forward.
- Before enrolling real students: obtain school/team approval, verify auth and authorization in the pilot, verify migration and backup/restore, exercise kiosk hardware, approve retention, operational/cost limits, and configure domain/TLS and OAuth. No automatic DNS change.

## Source references

- https://www.prisma.io/docs/guides/compute/deploy-existing-app
- https://www.prisma.io/docs/compute/deploy-on-push
- https://www.prisma.io/docs/compute/github
- https://github.com/prisma/cloud-deploy-action/tree/85c7a2ff6a37729b1cbd24adb2f132037b70349a

### Classroom kiosk roster

Paired kiosks in Test mode show only that device's current test entries. Synthetic sample badges display sample names; other numeric IDs are masked in the kiosk view. Test mode does not alter students, official attendance, or hours.

For a disposable **local Node** run, `STARK_KIOSK_ROSTER=true` enables today’s roster on the active kiosk; it does not enable writes. The roster stays hidden until the first check-in, then shows a student’s display name or masked ID, latest In/Out state, and Central time. It excludes prior days and never exposes a full badge number. The separate `STARK_BARCODE_PILOT=true` flag enables only the reserved local barcode fixtures. The disposable full-stack sandbox also exercises the regular kiosk path (any valid numeric ID, with the live roster in that sandbox). For an explicitly configured local Node environment, `STARK_KIOSK_ATTENDANCE=true` enables that same regular path and roster; do not use it against a shared or production database before launch approval. The standard Prisma Compute entrypoint does not enable any of these attendance options. Keep hosted use synthetic until formal approval.

### Keypad fallback trial

Start Test mode from Admin → Settings → Kiosks for a paired device. Printed badge A displays as Casey Sample and B as Jordan Sample on the kiosk. Type either printed test badge's
digits (`00000000001234` or `00000000001235`), preserving leading zeros. On a phone,
tap **Scan or use keypad** for the native number keyboard. Keypad **−** or **Backspace** deletes the
last digit; **×**, **Decimal**, or **Escape** cancels. Press **Enter** once to review
Check in or Check out, then again to confirm, or use the equivalent buttons.
Reviews expire after 15 seconds without a write. Prefixed barcodes still submit
in one step. Test mode does not create students or count toward official hours.
