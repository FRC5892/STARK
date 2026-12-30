# Deploy and operate STARK

STARK uses one production Prisma Compute service and one Composer-managed production Prisma Postgres database. The current hosted configuration is for synthetic validation; the regular attendance workflow is implemented but not enabled there. Google Sheets publishing and its daily trigger are implemented separately, and no real student data may be published until an approved workbook and exact audience are activated. Complete the [pilot checklist](PILOT_CHECKLIST.md) before using real student data.

## Design

- `module.mjs` defines the database and the web service. Composer applies reviewed migrations before releasing the dependent service. Keep the original Composer root; do not rename it to match the Console display name.
- Node/Docker and Compute share the Express app, Prisma runtime and connection pool configuration. Compute runs the deployment artifact with Bun; local tests use Node.
- The build packages all three frontend bundles into the server artifact.
- GitHub Actions deploys only from `main`, and only after verification passes and `STARK_DEPLOY_ENABLED` is true. Deployments are serialized and reject an outdated main revision. PR CI does not deploy preview apps; local disposable databases are used for testing. The connected project may list unused development resources or preview branch metadata.
- The deploy job uses a short-lived OIDC workspace credential. No persistent deployment token or database URL is needed in GitHub.

## One-time owner setup

### Before the first deployment

- Use team-controlled accounts for the GitHub repository, Prisma workspace, domain/DNS and Google Cloud project. Record the responsible owners, recovery contacts and approved region in a private handover record, not in Git.
- In [Prisma Console](https://console.prisma.io/), confirm the project, region, hosting plan, quotas and billing. Connect the approved repository with **GitHub Actions** as the builder and authorize the Prisma GitHub App for that repository.
- For an existing STARK installation, reuse its project, production database and original Composer root. Composer manages the database; do not create a second database or reset the existing one.
- For a genuinely new installation, leave automatic deployment off while following Prisma's [first Composer deployment guide](https://www.prisma.io/docs/guides/compute/deploy-existing-app). Select the new project and region explicitly and review the resource plan. Use an empty database and synthetic data. This repository's CI is deliberately restricted to the existing installation: it cannot provision a new project. Before enabling CI for a new installation, review the origin changes described under [Custom domain](#custom-domain), update the release verifier for the new provider URL and canonical HTTPS origin, and confirm the original Composer resource addresses for that installation.
- Protect main with the required CI `verify` check, and enable automatic deletion of merged branches. Keep `.github/workflows/ci.yml` as the only deployment workflow.

### Production variables

In Prisma Console, open the STARK project → **Variable groups** → **production**. Add the following variables, using the secret option where indicated. Save each change and confirm the keys exist in the production group before starting the deployment. The values are read by the server through `module.mjs`; they are not GitHub Actions secrets.

| Name | Type | Where to obtain the value |
| --- | --- | --- |
| `GOOGLE_CLIENT_ID` | Variable | Web application OAuth client ID; see [Google sign-in setup](GOOGLE_AUTH_SETUP.md). |
| `GOOGLE_CLIENT_SECRET` | Secret | Secret for the same OAuth client. |
| `STARK_SESSION_SECRET` | Secret | Generate a random secret with at least 32 bytes of entropy (for example, `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"` in a private terminal). Keep it stable between releases; replacing it signs users out. |
| `STARK_BOOTSTRAP_EMAIL` | Secret | Exact approved first System Admin address. Changing it cannot recreate the initial account after bootstrap. |
| `GOOGLE_SHEETS_SERVICE_ACCOUNT_JSON` | Secret | Complete Google service account key JSON, or the literal value `disabled` when not using Sheets. See [Google Sheets connection test](#google-sheets-connection-test). |

All five values are required by the current Composer module, including the disabled sentinel. Composer supplies the database connection and service port. Do not add a production `DATABASE_URL` or deploy token to GitHub, or copy production secrets into local `.env`, the preview variable group, build arguments, screenshots or logs. Use the [local sandbox](DEVELOPMENT.md) for ordinary testing. Restrict access to the production variable group and keep the secret recovery material in approved secure storage.

### Release and verify

1. Complete [Google sign-in setup](GOOGLE_AUTH_SETUP.md) on the canonical HTTPS origin. In GitHub → Settings → Secrets and variables → Actions → Variables, set the repository variable `STARK_DEPLOY_ENABLED` to `true` once the installation is ready.
2. Run **Actions → CI → Run workflow** on main. Check that the deploy job actually succeeded, including **Verify actual release and live readiness**. If credentials are missing, the action may skip deployment; verification treats that as failure. The job checks the expected commit, database readiness and all three frontend bundles on the configured provider and custom origins. Confirm the deployed service in Console.
3. Open `/admin/` on the canonical origin and sign in with the approved first administrator. Confirm System Admin access, add approved staff, and verify sign-out and sign-in. Check `/kiosk/` and `/enrollment/`. Use the [pilot checklist](PILOT_CHECKLIST.md) for physical-device acceptance.
4. When you replace a variable, save it first and redeploy main through the same workflow. Variables take effect in the new deployment, not merely because the value was entered in Console. If a deployment fails, check the variable names/group and the deploy log without revealing values.

A previous project rename demonstrated that Composer state depends on the original logical address. Restore the original root if an accidental rename breaks a deployment; never destroy or reset the database to repair it.

## Google Sheets connection test

The [Google Sheets PRD](GOOGLE_SHEETS_PRD.md) describes the implemented one-way publisher, temporary connection test, tracked synthetic publication, audience-approved live activation, same-workbook seasonal rollover, and manual/daily job. Real student sync remains off until a System Admin explicitly approves the school workbook and its audience. The Google sign-in OAuth client authenticates human users; the service account below is a separate identity used only by the server for Sheets.

### 1. Create the Google identity

1. Open [Google Cloud Console](https://console.cloud.google.com/) in a browser (use the desktop site if the mobile app lacks the IAM controls). Select or create a dedicated, team-approved Cloud project.
2. Open [IAM & Admin → Service Accounts](https://console.cloud.google.com/iam-admin/serviceaccounts) and select **Create service account**. Give it a recognizable name and ID such as `stark-sheets-sync`, with a description explaining its purpose.
3. Skip the optional project access and principals steps. The service account needs **no Google Cloud project IAM roles**, no domain-wide delegation and no access to other Google resources. Do not grant the project Editor role. The operator creating the identity/key needs the appropriate IAM permissions; see [Google's service account setup](https://docs.cloud.google.com/iam/docs/service-accounts-create).
4. In the same Cloud project, go to [APIs & Services → Library → Google Sheets API](https://console.cloud.google.com/apis/library/sheets.googleapis.com) and select **Enable**. Confirm it appears among enabled APIs. The Sheets REST API used by STARK has no additional usage charge within its quotas ([Google usage limits](https://developers.google.com/workspace/sheets/api/limits)); no Compute Engine or paid Google Cloud workload is required. Enable [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com) in the same project as well: STARK reads only the configured workbook’s owner and sharing metadata to verify its permitted individual accounts. It does not list Drive files, read workbook content through Drive, or change sharing. Google Cloud trial status is not a reason to provision paid resources.

### 2. Share a test workbook

1. Create or obtain a disposable, school-approved test Google spreadsheet with no real student information. Keep General access **Restricted**.
2. Copy the service account email from the Service Accounts page (it looks like `stark-sheets-sync@example-project.iam.gserviceaccount.com`). In the spreadsheet's **Share** dialog, add that exact email as **Editor**. This is spreadsheet-level permission, not a Google Cloud project IAM role. Do not share an entire Drive folder or grant public access.
3. Keep a copy of the workbook URL for the STARK setup. If the school blocks external sharing, ask the authorized school administrator to approve the intended identity or an alternative integration approach; do not work around district restrictions. Before any future real-data publishing, confirm the school-approved owner, exact individual audience and roles, fields, retention and access policy. The live publisher rejects mismatched, broad, published-link, group, and incomplete permissions. School access administration remains essential because sharing can change after a check. Protected or hidden tabs don't prevent workbook readers from seeing their contents.

### 3. Provision the server credential

1. In [Service Accounts](https://console.cloud.google.com/iam-admin/serviceaccounts), open the dedicated identity → **Keys** → **Add key** → **Create new key** → **JSON** → **Create**. Google downloads a sensitive key file. If policy blocks key creation, stop and request an approved credential method. Do not disable the organization's security policy. STARK currently requires a JSON key; keyless workload identity would need a reviewed implementation change.
2. In Prisma Console → STARK project → **Variable groups** → **production**, create or edit the secret named `GOOGLE_SHEETS_SERVICE_ACCOUNT_JSON`. Paste the entire downloaded JSON object, including `client_email` and `private_key`, exactly as downloaded; don't base64-encode, double-wrap in quotes, paste just the email/key, or replace the JSON newline escapes. Save the variable as a secret. No separate service-account-email variable is needed: STARK obtains the email from `client_email`.
3. Keep approved recovery material in a restricted secret manager and remove plaintext downloads and clipboard copies. Never send the credential via chat or email, or commit it. Do not store it in Admin, the database or a Sheet. If Sheets is not configured, set the production secret to the literal value `disabled` rather than omitting it.
4. Deploy main and verify readiness using the [release steps above](#release-and-verify).

See [Google key management](https://docs.cloud.google.com/iam/docs/keys-create-delete), [key handling guidance](https://docs.cloud.google.com/iam/docs/best-practices-for-managing-service-account-keys) and [Prisma variable groups](https://www.prisma.io/docs/compute/environment-variables).

### 4. Test in STARK

1. Sign in as a System Admin and open **Settings → Sync → Edit**. Verify the displayed service account email matches the intended Google identity; the email can be copied for sharing. If it is absent, check the server credential rather than entering keys in the browser.
2. Paste the approved test spreadsheet URL in Edit. The connection can be tested before the season name or dates are entered or saved.
3. Select **Test connection** beside or below the spreadsheet link in Edit and confirm the synthetic write test. STARK creates a uniquely named temporary hidden tab, writes and reads back a single sample cell, then deletes only that verified test tab. **Read and write access verified** means these steps completed. No roster or hours data is accessed. The test does not save the link or season. The result is transient and applies only to the tested workbook; test again after credential or workbook changes.
4. Enter the season name and inclusive start/end dates and select **Save** to close Edit and store the configuration. In the same disposable workbook, select **Sync** and confirm **Sync sample data**. The dialog explains that sample sync is manual and names the two protected sample data tabs. The app writes three fictional students and two daily totals, including a zero-hour example and literal leading-zero IDs. It also installs an editable **Sample Hours report** and a protected **Read only - Sample seasons** lookup once per configured workbook. It never queries the live roster for this test.
5. Open the saved workbook and verify the four sample tabs: Read only - Sample roster, Read only - Sample daily hours, Read only - Sample seasons, and Sample Hours report. On Sample Hours report, choose the listed season and enter inclusive From/To dates directly in B3 and B4 (replacing the default formulas) without editing the read-only tabs. The default range includes the first two days: Casey has 2.50 hours, Avery and Jordan have 0.00; choosing only the first day excludes Jordan (inactive with no attendance that day, unless it is a one-day season). Changing dates does not call STARK. Verify numeric formatting, leading-zero IDs and protection of the three managed tabs. Select Sync again: the same data tabs refresh, and staff edits to an existing Hours report are not overwritten. If only the sample report is missing, a new confirmed sample sync restores it after verifying the protected lookup and destination; an unrelated tab is never overwritten. The protected lookup refreshes when the configured season dates change. Admin shows the last successful sample sync; transfer History records each outcome. The sample tabs remain for inspection and are not official season tabs. Changing the draft name or dates and syncing again reuses this same set. Older revision-specific sample tabs are untouched and may be removed manually after testing is finished.
6. If the previous result is uncertain, select Sync to check the exact previous marker without writing again. Editing stays unavailable until the prior run is confirmed. If it cannot be confirmed, inspect the sample tabs and contact the STARK operator; do not delete or change their markers/protection to force a retry. Real student sync remains off until school approval and explicit activation.

### Troubleshooting

| Symptom | Check |
| --- | --- |
| Deploy stops before release | All five production variable names exist; the Sheets secret is saved, even if set to `disabled`. |
| Service account missing or credential invalid | The correct production group contains the full, unmodified service account JSON; the key/account is active; main was redeployed. |
| Access denied or write access denied | The Sheets API is enabled in the key's project; the URL is correct; the exact displayed email is an Editor on the workbook; approved sharing rules permit access. |
| Sample sync cannot be confirmed | Wait for the job to finish, then select Sync to check its outcome without writing. If it remains unconfirmed, note the displayed verification reason and preserve the sample tabs for diagnosis; do not start overlapping writes. The reason never includes workbook contents, editor identities or Google credentials. |
| Could not verify the workbook owner | Enable Google Drive API in the service account's project. STARK checks only the configured file's owner metadata, with a read-only metadata token. No new key or sharing changes are needed. Shared-drive files have no individual owner; additional editors cannot be verified as owners. |
| Sample tabs have unexpected permitted editors | Check protected-tab permissions. Only the service account and verified workbook owners are permitted; no groups, domain-wide or other individual editors. Do not remove the protection. |
| Google unavailable | Check API availability, quota and connectivity. Retry later rather than widening permissions. |
| Test or cleanup could not be confirmed | Inspect the test workbook's hidden tabs for the uniquely named STARK connection test tab and verify it contains only a STARK synthetic test marker before removing it. Never remove unrelated content. Then retry. |

### 5. Rotate or revoke the credential

- For routine rotation, create a replacement JSON key for the same account, save the updated production secret, deploy and verify it against the disposable workbook, then delete the old key in Google Cloud. Record who rotated it and when, not the secret itself. The spreadsheet-sharing identity does not change.
- If the key is lost or suspected compromised, immediately remove the account's workbook access and disable or delete the affected key in Google Cloud. Set the production secret to `disabled` (or provision an approved replacement), redeploy and confirm the old identity cannot access the workbook. For an account replacement, share only the approved workbook with the new identity and repeat the synthetic test.
- To retire the integration, remove workbook sharing for the old identity, revoke its keys, set `GOOGLE_SHEETS_SERVICE_ACCOUNT_JSON=disabled` in the production group and redeploy. Existing workbook contents remain; review retention with the school owner. A successful connection test is not permission to publish real data.

## Custom domain

Use an approved HTTPS application origin. Follow the provider's DNS instructions and retain its verification record; managed TLS supplies the certificate. Set up OAuth and kiosk access on the canonical origin, not the provider-issued URL. Use the canonical origin for all application links.

The current code and release verifier pin the expected origins rather than accepting arbitrary hostnames. A different installation needs reviewed changes to the Compute entry point, the server origin checks and `scripts/verify-deployment.mjs`, plus matching DNS and OAuth settings. See [Google sign-in setup](GOOGLE_AUTH_SETUP.md). Do not weaken the origin checks.

## Traffic protection

The version endpoint doesn't query PostgreSQL. The health endpoint shares one database check per process, caches its result for five seconds internally, and returns unavailable after a four-second timeout. A timed-out database operation must finish before another starts. The response itself is never HTTP-cached.

Admin APIs require authentication and server-side permissions. OAuth and kiosk routes have per-instance rate limits. These are not global or edge-level protections. Review available provider protections for both origins before an event.

Starting Google sign-in (80 a minute) and starting kiosk pairing (30 a minute) each have one budget shared by all clients, per process. OAuth callbacks have their own per-session budget; pairing claims and verified device requests are separately limited. Public start limits do not consume a paired device’s scan budget. This is deliberately simple; someone could use up the sign-in budget on purpose, which would block new mentor sign-ins until they stop. Paired kiosks are unaffected because scans are limited per device. Express ignores forwarded IP headers.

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

The full-stack sandbox enables the regular path using its isolated database. It accepts seven-digit IDs, preserves leading zeros and shows a name or masked ID with In/Out status and time. The standard Compute entry point enables none of these features. Review and approve a real-data launch before changing it.

The seven-digit rule has no database migration. A student record saved earlier with another length (such as the legacy pilot's sample students in the hosted synthetic database) still appears in reports, but it can't be scanned, and Admin can save it only after changing its ID to seven digits; a provisional record's ID can't be changed. Check for such rows before loading real data.

## Keypad fallback trial

From Admin → Settings → Kiosks, enable Test mode and select Show test barcodes. Sample badge A displays Casey Sample; B displays Jordan Sample. Scan/print the two longer codes (they are scanner-only): `00000000001234` and `00000000001235`. For keypad entry use an invented seven-digit ID such as `0012345`, preserving leading zeros. Do not type the longer sample badges into the seven-digit dialog.

On a phone, tap **Scan or use keypad**. Use **−** or **Backspace** to delete a digit; **×**, **Decimal** or **Escape** to cancel. Press **Enter** to preview, then Enter to confirm. A preview expires after 15 seconds without writing. A recognized barcode submits in one step.

## Sources

- [Deploy an existing app](https://www.prisma.io/docs/guides/compute/deploy-existing-app)
- [Deploy on push](https://www.prisma.io/docs/compute/deploy-on-push)
- [GitHub integration](https://www.prisma.io/docs/compute/github)
- [Variable groups and environment variables](https://www.prisma.io/docs/compute/environment-variables)
- [Pinned deploy action](https://github.com/prisma/cloud-deploy-action/tree/85c7a2ff6a37729b1cbd24adb2f132037b70349a)


### Activate student sync and verify the daily job

Only after school approval, save the approved workbook (not the disposable test workbook) and current season in **Settings → Sync**. Set Google Sheets General access to **Restricted**, share directly with approved individual accounts, and add the STARK service account as Editor. Select **Activate sync**. The confirmation explains the one-way data scope, schedule, managed tabs, fixed audience and what Pause does before you approve. Confirm the listed owner, viewers, commenters and editors are authorized to see both current and archived student records. Activation does not publish immediately; select **Sync** to publish and confirm the first result. The manual sync confirmation explains that routine updates are automatic after 1:15 AM Central; there is no need to sync manually each day. Check the first protected seasonal roster/daily hours tabs, the read-only season index and the editable Hours report. STARK remains the source of truth. Do not alter the managed tabs, change their protection, or share the workbook more broadly. Access is rechecked every run. Pause sync if school approval changes; review access before resuming. Prepare a new season under Sync after its predecessor’s final totals are confirmed; the old tabs are retained.

The public repository’s [Daily Google Sheets sync workflow](https://github.com/FRC5892/STARK/actions/workflows/sheets-sync.yml) is an interim external trigger while Prisma Compute has no native scheduled jobs. It checks every 15 minutes; the server publishes once per day after 1:15 AM Central, with bounded retries and durable read-only reconciliation for uncertain writes. This does not require a paid scheduler, a new secret, a permanent server process, or student data in GitHub. The job’s short-lived GitHub OIDC token is audience-bound to the production endpoint and verified against the exact repository and owner IDs, main-branch workflow, and scheduled event. The endpoint accepts no workbook/season/record input and returns no student data or sync metadata. A fork or PR token cannot invoke it.

A [scheduled production invocation on December 29](https://github.com/FRC5892/STARK/actions/runs/52524209650) completed successfully while student publication was off. That verifies the trigger/authentication, not an actual student-data refresh. Verify the first approved manual publication and subsequent daily publication in Sync without exposing student data in GitHub. GitHub can delay scheduled workflows or disable them after 60 days of repository inactivity; see [scheduled workflow behavior](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule). Admin displays Sync overdue when a previously successful active sync is more than 36 hours old. If overdue, select Sync and check that the workflow is enabled. When Sync requests a check of an uncertain result, do not edit the managed tabs or start another write. Re-enable it in Actions if necessary. No app-side email or push alerts are sent. After native Prisma scheduling becomes available, replace this trigger rather than running two independent schedulers.
