# Deploy and operate STARK

STARK uses one production Prisma Compute service and one Composer-managed production Prisma Postgres database. The current hosted configuration is for synthetic validation; the regular attendance workflow is implemented but not enabled there. Complete the [pilot checklist](PILOT_CHECKLIST.md) before using real student data.

## Design

- `module.mjs` defines the database and the web service. Composer applies reviewed migrations before releasing the dependent service. Keep the original Composer root; do not rename it to match the Console display name.
- Node/Docker and Compute share the Express app, Prisma runtime and connection pool configuration. Compute runs the deployment artifact with Bun; local tests use Node.
- The build packages all three frontend bundles into the server artifact.
- GitHub Actions deploys only from `main`, and only after verification passes and `STARK_DEPLOY_ENABLED` is true. Deployments are serialized and reject an outdated main revision. PR CI does not deploy preview apps; local disposable databases are used for testing. The connected project may list unused development resources or preview branch metadata.
- The deploy job uses a short-lived OIDC workspace credential. No persistent deployment token or database URL is needed in GitHub.

## One-time owner setup

1. In [Prisma Console](https://console.prisma.io/), check team ownership, region, plan, quotas and billing. Connect the repository to the approved project, with **GitHub Actions** as the builder. Composer manages the database; don't provision another one.
2. Approve the Prisma GitHub App for the repository if needed. Keep `.github/workflows/ci.yml` as the only deploy workflow.
3. Keep the existing project region and Composer root unchanged. The workflow omits `PRISMA_REGION` deliberately so it cannot provision a replacement project.
4. Configure the [Google sign-in variables](GOOGLE_AUTH_SETUP.md) in the deployment environment, then set the GitHub repository variable `STARK_DEPLOY_ENABLED=true`. Run **Actions → CI → Run workflow** on main.
5. Check that the deploy job actually succeeded, including **Verify actual release and live readiness**. If credentials are missing, the action may skip deployment; verification treats that as failure. The job checks the expected commit, database readiness and all three frontend bundles on the configured provider and custom origins. Confirm the deployed service in Console.

A previous project rename demonstrated that Composer state depends on the original logical address. Restore the original root if an accidental rename breaks a deployment; never destroy or reset the database to repair it.

## Google Sheets connection test

The [Google Sheets PRD](GOOGLE_SHEETS_PRD.md) governs this integration. For the connection-test release, Composer requires a production secret named `GOOGLE_SHEETS_SERVICE_ACCOUNT_JSON`. Set it **before** merging/deploying; use the literal value `disabled` if the integration is not configured. This keeps the app operational without a Google credential. Never set this secret in CI, preview environments, browser code or the database. Local Node can omit it or use a separate disposable test account.

1. Create a dedicated [service account](https://console.cloud.google.com/iam-admin/serviceaccounts) in the approved Cloud project. Grant no project roles or domain-wide delegation. Enable the [Sheets API](https://console.cloud.google.com/apis/library/sheets.googleapis.com). Google sign-in credentials remain separate.
2. Share only the approved disposable workbook with this account as Editor; keep general access restricted. No school student data during testing.
3. When ready, create a JSON key for this account. Set the full contents directly in the Prisma Compute production variable group as `GOOGLE_SHEETS_SERVICE_ACCOUNT_JSON` (secret), then securely remove the downloaded copy. Prefer short-lived workload identity where the hosting platform supports it. Do not send the JSON by chat/email or commit it.
4. Deploy and verify normal app readiness. In Settings → Sync, select Edit for setup instructions, including the service account email (copyable) and the Editor sharing requirement. Save the disposable test workbook and season, then select **Test connection**. Confirm the synthetic test. STARK creates a unique temporary hidden tab, writes and reads back a single non-student sample cell, then deletes only that verified test tab. Read and write access verified means all steps succeeded. If interrupted, inspect the workbook for a hidden STARK connection test tab before retrying. The result is transient; retest after a change. Sync remains disabled until the actual publisher is implemented and approved.
5. To revoke or rotate, remove the workbook share or revoke the Google key, replace the production secret (or set it to `disabled`) and redeploy. Do not rely on a cached check result. Read access verification cannot authorize future publication.

## Custom domain

Use an approved HTTPS application origin. Follow the provider's DNS instructions and retain its verification record; managed TLS supplies the certificate. Set up OAuth and kiosk access on the canonical origin, not the provider-issued URL. Use the canonical origin for all application links.

The current code and release verifier pin the expected origins rather than accepting arbitrary hostnames. A different installation needs reviewed changes to the origin configuration/checks and verification script, plus matching DNS and OAuth settings. See [Google sign-in setup](GOOGLE_AUTH_SETUP.md). Do not weaken the origin checks.

## Traffic protection

The version endpoint doesn't query PostgreSQL. The health endpoint shares one database check per process, caches its result for five seconds internally, and returns unavailable after a four-second timeout. A timed-out database operation must finish before another starts. The response itself is never HTTP-cached.

Admin APIs require authentication and server-side permissions. OAuth and kiosk routes have per-instance rate limits. These are not global or edge-level protections. Don't trust client-supplied forwarded IP headers. Review available provider protections for both origins before an event.

## Runtime diagnostics

Use [Prisma Compute runtime logs](https://www.prisma.io/docs/compute/deployments#logs) or the authenticated Prisma CLI's `service logs` command. STARK emits structured JSON diagnostics to stderr and recovery events to stdout. Logs are separate from the business audit records in PostgreSQL.

- `readiness_failed`: database error or timeout, elapsed time, safe error classification.
- `readiness_recovered`: first successful probe after a failure.
- `request_failed`: fixed operation area, method, status and safe error classification. Session pool, store and shutdown failures have separate events.

Never log raw exceptions, URLs, query strings, credentials, SQL, student details or headers. Expected validation errors are normal responses, not unexpected-error log entries.

## Release operation and rollback

- Require PR review of migrations and compatibility. Configure the main branch to require the CI `verify` check and block direct or force pushes; don't require the `deploy` check on PRs. Verify protection in repository settings.
- Inspect the exact release commit, readiness checks, and Console logs and resource versions. Rehearse cold wake, reconnect, session persistence and backup restoration with synthetic data. Verify the plan’s actual backup schedule, retention and point-in-time recovery window; agree on recovery objectives and a second authorized recovery administrator before real attendance. Never restore over the production database during a drill.
- Remove or disable `STARK_DEPLOY_ENABLED` to prevent future automatic releases. This does not stop a running deployment or shut down the app.
- Fix failed releases forward with a reviewed PR. Roll back an app version only if it works with the current database schema. App rollback does not undo migrations or restore data.
- Before rolling back to a version before multiple active kiosks, use the current Admin to leave at most one active kiosk. If that is unsafe, fix forward.
- Before real data, obtain school/team approval, verify access and hardware, review retention, confirm encrypted backups and recovery ownership, and approve operational limits and budget.

## Classroom kiosk roster

A kiosk in Test mode uses separate, device-local test attendance stored on the server. Sample test badges display synthetic names; other IDs are masked. Test mode never changes students, official attendance or reported hours.

Only in a disposable **local Node** test with auth configured:

| Flag | Behavior |
| --- | --- |
| `STARK_KIOSK_ROSTER=true` | Show today's official roster at an active kiosk, without enabling writes. |
| `STARK_BARCODE_PILOT=true` | Enable only the reserved synthetic barcode fixtures. |
| `STARK_KIOSK_ATTENDANCE=true` | Enable regular check-in/checkout and today's roster. |

The full-stack sandbox enables the regular path using its isolated database. It accepts valid numeric IDs, preserves leading zeros and shows a name or masked ID with In/Out status and time. The standard Compute entry point enables none of these features. Review and approve a real-data launch before changing it.

## Keypad fallback trial

From Admin → Settings → Kiosks, enable Test mode and open the barcode button. Sample badge A displays Casey Sample; B displays Jordan Sample. Type `00000000001234` or `00000000001235`, preserving leading zeros.

On a phone, tap **Scan or use keypad**. Use **−** or **Backspace** to delete a digit; **×**, **Decimal** or **Escape** to cancel. Press **Enter** to preview, then Enter to confirm. A preview expires after 15 seconds without writing. A recognized barcode submits in one step.

## Sources

- [Deploy an existing app](https://www.prisma.io/docs/guides/compute/deploy-existing-app)
- [Deploy on push](https://www.prisma.io/docs/compute/deploy-on-push)
- [GitHub integration](https://www.prisma.io/docs/compute/github)
- [Pinned deploy action](https://github.com/prisma/cloud-deploy-action/tree/85c7a2ff6a37729b1cbd24adb2f132037b70349a)
