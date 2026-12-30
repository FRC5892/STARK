# STARK Google Sheets sync — product requirements

Status: **Publisher, Admin activation, manual sync and daily trigger implemented; school approval and real student enablement pending**
Date: 2026-12-29

Parent: [STARK product requirements](PRD.md) · [Architecture](ARCHITECTURE.md)

## 1. Purpose

School administrators need attendance totals and the student roster in a Google Sheet they already use, without having to sign into another application. Mentors should keep working normally in STARK, without Google-specific controls or spreadsheet maintenance.

**STARK is the sole source of truth.** This is a one-way extract, transform and load (ETL) job: read the official STARK records, calculate daily credited hours, and publish a high-level snapshot. Google Sheets is a reporting copy, never another attendance database. Detailed sessions, check-in and checkout times, reviews and audit records remain in STARK. Individual session history belongs in Admin, not in the spreadsheet. Custom reporting periods, hour targets and eligibility calculations are school-admin-managed in the workbook; STARK does not store or enforce targets.

Data exposure is a primary concern. Bulk data transfers are reserved for technical System Admins; ordinary mentors continue their day-to-day attendance and roster responsibilities. Publish only the school-approved fields and only to a school-approved audience.

Sheets approval is a separate decision, not a dependency of official attendance launch. As of December 29, the implementation includes:

- **Settings → Sync** and System Admin-only bulk CSV transfers, configuration, and paged transfer History.
- A saved draft workbook/season; saving does not activate or write data. **Test connection** verifies access with a unique temporary hidden tab and a single literal synthetic marker, then removes only that verified tab. A failed/ambiguous test can leave a temporary tab; inspect before cleanup.
- **Sync** before activation runs a fixed synthetic fixture (three students, two daily totals). It creates four clearly labeled sample tabs in a disposable workbook, refreshes the same managed tabs on later tests, preserves staff formulas and does not query the live roster. The sample publisher and report formulas were verified against Google Sheets with a real service account.
- The live publisher uses the same canonical credit query as Attendance. It implements explicitly approved audience activation, one atomic protected seasonal snapshot, a multi-season protected lookup and an editable Hours report, manual Sync, pause/resume, same-workbook rollover, and durable recovery of ambiguous writes. It stores job metadata, not copies of student rows.
- The daily GitHub Actions trigger is implemented and a [scheduled production invocation succeeded](https://github.com/FRC5892/STARK/actions/runs/52524209650) on December 29 while real publishing was off. That verifies scheduler authentication and reachability, not actual student-data publication; verify the first real refresh after school approval.

**Not yet enabled:** Real student publication in the hosted validation environment. Before activating, obtain school approval of the exact workbook, audience, data fields and retention policy. The owner or System Admin must explicitly approve the discovered audience and activate; activation itself does not write. Changing an already active workbook, disconnect/archive UI and refreshing frozen seasons are deferred. [Deployment](DEPLOYMENT.md#activate-student-sync-and-verify-the-daily-job) documents credential setup and scheduling.

## 2. Scope and users

- Reuse the same school-owned workbook by default, creating a new protected **Roster** and **Daily hours** tab pair for each robotics season (for example, **Read only - 2027 Roster** and **Read only - 2027 Daily hours**). Changing an active workbook is deferred until a reviewed archive/disconnect flow; initial setup may choose any approved workbook. Staff can choose a season and any date range within it using a separate **Hours report** tab with editable Season, From and To fields and formulas.
- Automatic sync once per day (overnight Central time preferred), plus **Sync**. No per-scan Google requests. Sync failures never block attendance.
- **Settings → Sync**: the System Admin-only sub-tab alongside Users and Kiosks. All bulk CSV import/export actions, Google configuration, status and manual sync are here. Existing CSV remains the manual bridge.
- School staff can maintain their own notes, formulas and, if desired, a **New students** tab. They can export that tab as CSV for a System Admin to preview and import into STARK. The publisher does not read or change that tab.
- No direct Google roster importer for this release. No two-way synchronization, automated roster writes from spreadsheet edits, historical attendance import or eligibility calculation in Sheets that overrides STARK. No Apps Script, add-on or Google-side scheduled deployment.
- No public attendance feed, public sheet, broad Drive access, or full database backup/restore feature. No new paid service is assumed; validate the daily job on the existing hosting plan.

| User | Need |
| --- | --- |
| School administrator | Read the approved roster and daily credited totals with existing Google access; authorized workbook editors choose a reporting range without accessing detailed attendance logs. |
| Mentor | Manage individual students, enrollment, attendance review and Attendance in STARK without Google-specific UI. |
| System Admin | Manage all bulk transfers, configure the workbook and season, test the connection, sync on demand and see status. |
| Recovery administrator | Refer to an independent season roster and daily credit copy; reconcile it without treating it as a full database backup. |

## 3. Data transfer permissions and UI

The stock shared segmented **Sync** sub-tab is under Settings (Users, Kiosks, Sync). System Admin only. All administrative transfers are grouped here:

- **Roster CSV:** Import CSV using the existing read-only preview, validation, conflict detection and confirmation; Export CSV.
- **Hours CSV:** Export CSV with its own explicit From and To date fields, preserving the existing inclusive-date report scope. Export all students for those dates, regardless of the current Attendance search, sort, page or filters. Keep the existing CSV headers (Student, Student ID, Hours, Approved, Total, Pending checkouts, Meetings, Sessions; Student ID added December 29, 2026), numeric-ID text handling, calculation rules, filename and formula-injection protections.
- **Google Sheets:** configure workbook and season, test connection, sync now, see last successful sync and errors, pause/resume, review access and prepare the next season. Changing an active workbook or disconnecting is deferred until an explicit archive/disconnect workflow is implemented.

CSV import/export commands have been removed from day-to-day Roster and Attendance menus. System Admin authorization is enforced for bulk CSV reads, preview/confirmation, Sheets configuration, status and manual sync at server/API boundaries, not only navigation. Direct requests by mentors or signed-out users are denied. Mentors retain individual roster edits, enrollment, approvals and Attendance viewing. Existing CSV validation, concurrency and audit guarantees remain intact.

Use the shared Admin components, form spacing, dialog and History patterns; no Google sign-in prompts, sync controls or status badges in normal mentor workflows. Keep the Sync UI plain English and separate the CSV actions from Google setup. Record bulk transfers and integration configuration/sync outcomes in administrative history: actor (or scheduled job), action, time, selected scope and result; do not store exported student values, IDs, secrets or raw Google responses in logs.

## 4. Workbook layout and data contract

Managed live tabs are named `Read only - <season> Roster`, `Read only - <season> Daily hours` and `Read only - Seasons`; `Hours report` is editable. Sample tabs are `Read only - Sample roster`, `Read only - Sample daily hours`, `Read only - Sample seasons` and `Sample Hours report`. Place short, plain-English instructions at the top of every tab. The report instructions explain that entering From/To dates replaces their default formulas and must be done in the report, not the protected lookup. A draft date correction refreshes the same sample tabs. Active season date changes require a separately reviewed correction workflow; they cannot silently create new live tabs. One test set per workbook is reused across sample configuration changes.

A workbook is shared only with approved readers/editors. Each season's **Roster** and **Daily hours** tabs are STARK-managed; protect them from accidental edits. Only the configured active season is published automatically. Template/report and other staff tabs remain editable as appropriate. Google Sheets range protection is an editing safeguard, not a confidentiality boundary. All readers of the workbook must be authorized to see every season retained in it, including school-issued student IDs and daily attendance totals. Prior-season tabs are still readable even when protected or hidden. Use a separate approved workbook if the archived audience or retention requirements differ. Never use hidden tabs to conceal private detail. Do not publish to the web or change Google sharing permissions automatically.

### Roster (protected)

Use the same student identity and roster fields approved for the school. Include school-issued Student ID as a literal text value (preserve leading zeros), First name, Last name, Preferred name (optional), Graduation year and Active/Inactive status. Use the same naming conventions as STARK. Export active students and inactive students with non-dismissed attendance in the current season. Omit inactive students without current-season attendance. Always include the student referenced by each published daily row.

The roster is a current snapshot, not an editable roster master. Student names, IDs and status are updated from STARK at the next successful sync. Do not expose email accounts, internal audit records, tokens or unrelated student metadata.

### Daily hours (protected)

One row per student per Central calendar meeting date, with the following minimal columns:

| Column | Meaning |
| --- | --- |
| Student ID | Same text identifier as Roster, preserving leading zeros |
| Date | Central meeting date; an actual spreadsheet date, displayed consistently |
| Total hours | Numeric total credited hours for that student/date from STARK |

Sum official credited durations in STARK using exact milliseconds, then convert to a numeric hours value without rounding individual sessions or daily values before aggregation. Display hours to two decimal places; the underlying value must retain sufficient precision so a Sheet range total agrees with Admin Attendance at the same displayed precision. Export no granular timestamps, session keys, raw scan data, kiosk details, separate review records or approval actors. If more detailed information is needed, use STARK Admin (individual session reporting remains a separate core feature).

- Match each day using stable student identity and Central date. Repeated scans and syncs never introduce duplicate daily rows.
- Include a zero-hour row for a date with non-dismissed check-in but no credited hours (open or missed checkout). On approval the same daily record is updated to the new total; multiple sessions in one day are combined.
- No check-in means no hours and no daily row. Wholly dismissed check-ins do not produce a daily row. If a previously exported day's only session is later dismissed, remove the obsolete row on the next valid snapshot. Do not count Test mode data or duplicate scans.
- Approved credit replaces, rather than adds to, the raw credit for that reviewed session. Use STARK's [core attendance and reporting rules](PRD.md) and [architecture](ARCHITECTURE.md), not independent attendance logic in Sheets.

### Hours report (staff-maintained)

Provide a starter report with Season, From and To inputs, the selected season's roster and a calculated total per student for that inclusive date range. Formulas reference the selected protected Roster and Daily hours tab pair, join using the text Student ID, and sum underlying numeric hours before display rounding. Supply a stable season lookup or app-owned season index as needed for the report; keep it limited to season labels, ranges, managed-tab references and publication metadata, without student data. Allow staff to add their own reports, sorting, formulas and notes. A report includes active students with zero hours and inactive students who attended the selected range. Editors may change Season (B2), From (B3) and To (B4); viewers can see the saved report but cannot change those fields. The date range, season state and last successful sync are visible. Validate dates and indicate if the selected range extends beyond the selected season or is invalid. The default formulas use the selected season’s start date and the latest attendance date clamped to its end (start date if no attendance exists); the report indicates archived/frozen seasons. Replacing B3/B4 with dates overrides those formulas; changing the season does not reset manually entered dates.

STARK must not repeatedly rewrite the report's formula or date controls. Supply the starter template once without overwriting existing staff data; subsequent syncs touch only the active season's two managed tabs and explicitly app-owned metadata (including the season index if used). Changing the report's season or date range does not trigger a sync or change STARK data.

### Season and freshness

A System Admin sets a unique season label and explicit inclusive Central start/end dates for the active robotics season. Publish only daily rows within that season through the latest recorded date. Its roster is a current snapshot; no historical HeroHours attendance is included. At rollover, prepare a draft with a unique label and start date after the previous season ends. Sync the previous season, confirm its final snapshot, review the exact audience, and choose Activate next season. STARK freezes the prior season; the next Sync creates a new protected tab pair, refusing unmanaged conflicts. Leave all prior seasons intact under the school-approved retention policy and stop automatic writes to their tabs. Reconfirm that the entire workbook audience may see earlier seasons; if not, do not roll over. An approved archive/disconnect and workbook replacement workflow would need to be designed first. STARK retains its own season history. Late corrections to a frozen season stay authoritative in STARK; do not silently reopen an archive or automatically republish it. Any future archive refresh requires an explicit authorized operation.

Both managed datasets for a season show its range and same last successful sync time (Central) / snapshot marker. Mark prior seasons as archived with their final snapshot time rather than flagging them as stale. The starter report shows the selected season’s state and last successful copy time. The Admin live card flags an overdue active sync after 36 hours without a new successful copy. Never mark an unsuccessful publication current or write an error banner to an inaccessible workbook.

## 5. Google connection and school authorization

For the implemented configuration and synthetic connection test, follow the [deployment guide's service account setup and credential rotation instructions](DEPLOYMENT.md#google-sheets-connection-test).

The implemented approach uses a dedicated server-side Google service account with Editor access to only the approved school workbook. Avoid tying unattended publishing to a mentor's interactive login. If HISD blocks that sharing, evaluate district-approved per-file OAuth with Picker and minimum necessary access. Admin Google sign-in remains separate. No Drive write/content scopes or domain-wide delegation. If Sheets returns additional individual protected-range editors, use a separate read-only Drive metadata token solely for the configured workbook's owner metadata; verify owner identity before accepting it as an allowed editor. Never list unrelated Drive files, read file contents, change sharing, or treat shared-drive members as individual owners. For real publishing, require a separately stored, school-approved workbook owner and exact individual role allowlist. Before each live write, the audience gate verifies the exact file and all permission pages using Drive metadata read-only access; reject public, published, domain, group, pending-owner, unexpected role, unknown or incomplete permission results. No shared-drive publication until its audience can be verified. The live entry point is audience-checked; sample publishing validates the fixed fictional fixture and cannot accept live records.

1. Establish the school owner, intended readers/editors, permitted field set (including school ID), retention/disposal policy and approved publishing identity. Test a disposable school-approved workbook with synthetic data before accessing real records.
2. In Sync, show setup instructions in Edit, including the configured service account email (never the key), restricted sharing with Editor access for STARK and an approved workbook. Enter the approved workbook URL and season label/dates, then use Test connection and explicit sample/live confirmations. Reject a populated unmanaged target rather than overwriting staff content.
3. Validate connection, intended destination and managed-tab protection. Use stable workbook and tab identifiers, not just names. The school owner manages workbook access; do not grant or change sharing in STARK.
4. Run Sync using synthetic data first; reconcile against Admin Attendance. Explicitly enable daily publishing only after verification and school approval.
5. A System Admin can test a draft, pause, review access/resume, or prepare and activate the next season in the same workbook without a redeploy. Pausing preserves workbook data. Freezing a season stops writes to its pair. Replacement of an active workbook and disconnect/archive UI are deferred; use the operator credential-revocation procedure to retire access.

Initial secure credential provisioning may require one-time operator setup, and drafting a destination/next season does not require code deployment. Active-workbook replacement or active season date correction requires a separately reviewed workflow. Store credentials server-side using approved secret storage; use short-lived credentials where supported, rotate/revoke when necessary, and never put credentials in browser code, sheets, logs or URLs. Only the authorized publishing identity may write the managed ranges. Use the [credential rotation or revocation instructions](DEPLOYMENT.md#5-rotate-or-revoke-the-credential) for retirement.

### Publisher implementation boundary

The shared official-session credit query in `attendance-credit.ts` is used by Admin Attendance and `sheets-snapshot.ts`. A single database statement produces both the roster and exact daily credited milliseconds, with no event timestamps or internal IDs. The transport in `sheets-publisher.ts` is server-only. The authenticated, same-origin System Admin sample Sync action calls `sheets-sample-job.ts` with fixed fictional records, never a live database snapshot. The authenticated live Sync action and narrow production scheduler endpoint both call `sheets-live-job.ts`, which claims the active approved season, checks the audience, and publishes the official dataset or reconciles the prior marker read-only.

- A serialized job must provide the approved workbook ID, immutable season ID, durable distinct sheet IDs, exact season label, publication time and content-bound snapshot marker. Create mode rejects any existing title (including case variants) or ID unless both previously created tabs prove the same snapshot. Refresh requires both matching app-owned project metadata and the previous durable marker, correct geometry and protective permissions; a missing, renamed, mismatched or unprotected tab fails closed. No tab is deleted or adopted by title.
- The batch writes the entire two-tab snapshot, removes stale cell values within the owned ranges, uses literal strings (not formulas) and formats dates and hours numerically. Both tabs share the season dates, Central publication time and marker. Unrelated or earlier-season tabs are not modified. The implementation caps a batch at 2 MB and each managed grid at 50,000 rows; oversized snapshots fail before mutation rather than committing partial updates. A synthetic workload of 100 students and 10,000 daily rows fits; a 14,400-row refresh is rejected without changing either tab. The byte limit depends on actual field sizes, so verify the expected season volume before enabling real sync.
- A failed or lost batch response is reconciled against the exact marker on both tabs, not blindly repeated. Google applies requests in a [batch atomically](https://developers.google.com/workspace/sheets/api/guides/batch). Google does not offer a compare-and-swap on sheet metadata; **the job coordinator must serialize all publishers per workbook and fence stale revisions**, persist the intended marker and IDs before writing, and prevent a second run while an ambiguous write is unresolved. Restrict editors and reserve managed tabs for STARK; owners remain able to modify the workbook. Metadata checks are not a substitute for school access approval.
- Before enabling real exports, exercise the representative synthetic protected pair in the actual approved test workbook and verify editor behavior/readback. The sample report adds a season lookup with no student data and a staff-editable formula tab, created in the same atomic batch; existing staff report formulas and dates are not read or overwritten, including after a rename. For synthetic rehearsals only, a new explicitly confirmed sample sync can regenerate a missing report if the owned protected lookup and data tabs are verified and no unrelated tab conflicts; live report restoration is a separate decision. The sample job persists the exact marker and target IDs, serializes claims, blocks draft edits during unresolved runs, and fences late completion by attempt number. Expired or ambiguous jobs can only recheck the same marker; they cannot blindly retry a write. The live starter report, audience review/activation, durable live coordinator and daily trigger are implemented; use the school-approved workbook to verify the actual first live publication before relying on it.

### Persisted connection and job schema

Keep configuration in STARK's database so System Admins can edit a draft destination and prepare a new season at runtime without a redeploy. The Prisma migration implements these configuration and durable job-state models, plus DataTransferAudit for bulk transfer metadata. Saving a draft never enables a connection or queues a job. No Google credentials or student data are stored in job history. The connection stores the approved individual audience and the non-student lookup marker.

| Model | Purpose / minimum persisted state |
| --- | --- |
| SheetSyncConnection | Workbook ID and optional display label, credential reference (not the secret), approved individual audience, last protected lookup marker, enabled flag, revision, created/updated actor and timestamps. Reuse across seasons; active-workbook replacement/disconnect is deferred. |
| SheetSyncSeason | Connection reference, unique season label and inclusive Central start/end dates, stable Roster and Daily hours tab IDs, active/frozen state, last successful sync timestamp and snapshot marker. Retain prior configurations and tab mappings so a new season never overwrites the old pair. Only one season is active for automatic publishing. |
| SheetSyncRun | Unique job ID, connection/season and configuration revision, manual/scheduled trigger and actor if applicable, sample/live mode and durable target tab IDs, queued/started/finished timestamps, state, retry or lease metadata, snapshot marker, row counts, sanitized error code/message. Keep enough persistent state to recover from a restart and reject concurrent or stale writes. |

Use one shared job path for manual and scheduled sync. Enforce unique season/tab mappings, a single active season, a bounded lease or equivalent deduplication, and compare the configuration revision before claiming/finalizing publication; serialize rollover/pause/resume with the same publication guard. Resolve in-flight or ambiguous writes before freezing or pausing a season. A stale run must never publish to a frozen or paused target. Keep credentials in approved server-side secret storage referenced by the connection record, not persisted as unencrypted keys in application tables or exposed in Admin. Store no duplicate student or attendance data in these records; derive the roster and per-day credit from the official database and use the established administrative audit/retention policy. Do not introduce full roster/session snapshots in application job history.

## 6. Daily sync and reliability

- Use the same canonical STARK attendance calculations and official data. A daily job extracts a consistent season snapshot of roster and daily totals. Sync uses the same job and permissions; no separate calculation or per-scan network request.
- Publish once per day after 1:15 AM Central, plus explicit manual sync and bounded retries. The interim scheduled workflow checks every 15 minutes, including catch-up after a restart or missed trigger. It may be delayed or disabled after prolonged repository inactivity; the Admin shows an overdue sync and manual Sync remains available. No open Admin browser or artificial keep-alive traffic is needed.
- Use deterministic, bounded snapshots so repeated syncs, retries, ID changes and roster updates do not create duplicates or orphan daily rows. Keep app-owned ranges separate from staff tabs; remove obsolete rows only within those managed ranges. Treat identifiers and student-entered text literally, not as spreadsheet formulas.
- Prefer one atomic Sheets batch for both managed datasets, metadata and stale-row clearing, validated against expected season data volume and Google limits. If a single batch is impractical, design and prove an all-or-previous-snapshot approach before enabling it. Never mark a partial publication current.
- Serialize writes for a destination; a slow/old job must not overwrite a newer snapshot. Persist enough state to catch up after restart and reject stale-revision jobs after configuration changes. A lost or timed-out response may have succeeded: reconcile the snapshot marker before retrying the same deterministic publication.
- On temporary failure preserve the last complete snapshot and timestamp; retry with bounded backoff and respect rate limits. Automatic retry allows four total attempts for the transient/uncertain run (minimum delays 1, 5 and 15 minutes, subject to the workflow cadence); a confirmed authorization or protection conflict stops automatic writes until repaired and manually retried. If authorization is revoked or a managed tab is missing/replaced, stop and show actionable reconnection/repair guidance rather than blindly retrying or writing to a different sheet. Never replace previous real records with an empty result on an error; a verified genuinely empty dataset is valid.
- Show the last successful time, scope and plain-English status in Sync: Not connected, Read and write access verified, Sample synced, Active, Syncing, Synced, Sync overdue, Check sync, Sync failed or Paused as appropriate. An uncertain write uses read-only confirmation before another mutation. Status and automatic retries only: no email/push notification feature.
- Google failure or slow connectivity must never block official attendance, roster edits, enrollment, review or Attendance. The Sheet can be a day behind; Sync is available for urgent reports.

## 7. Privacy, CSV intake and recovery

Student data exposure is a real concern. Data minimization and controlled bulk transfers are release acceptance requirements, not cosmetic UI choices. Do not publish detailed attendance logs, raw scans, audit data, enrollment tokens, or anything beyond the approved roster and daily totals. Restrict workbook sharing to the approved audience, and recognize that authorized Sheet readers may copy information even if managed tabs are protected. Reconfirm the approved audience for every archived season, sharing and retention at season rollover; never assume the school allows a Google service account or export of school IDs. No real student records in development, screenshots, logs, CI artifacts or public issues.

Staff may keep an editable **New students** tab in a workbook whose editors/readers are approved for those fields. Use the existing Roster CSV headers, preserve numeric student IDs as text, and download that tab as CSV for a System Admin to preview and confirm in Sync. Duplicate IDs, invalid fields, unchanged matches and conflicts follow existing roster import rules; no silent overwrites. The service account does not ingest, clear, mark or write back to staff intake rows. Direct Sheets imports are deferred until a demonstrated need, not part of the approved release. If the intake audience differs, use a separate authorized source rather than broadening access to roster data.

The workbook's seasonal tab pairs provide independent snapshots of the approved roster and daily credited hours. It helps reconstruct a roster and reconcile aggregate credit after data loss, but does **not** reconstruct exact sessions, timestamps, enrollment history, permissions or audit evidence. It is not a full database backup. Test reconciliation in an isolated environment using synthetic data and document what cannot be recovered; no automatic attendance creation or recovery import is implied. Maintain the current database recovery plan and decide school-approved retention and recovery procedures before relying on reporting copies. No paid upgrade solely for backups is presently planned.

## 8. Delivery and acceptance

| Stage | Pass criteria |
| --- | --- |
| Discovery | School approves owner, readers, fields (including IDs), publishing credentials and retention. Prove direct service-account publishing/protection with synthetic data or approved OAuth fallback; demonstrate a once-daily unattended job within current hosting constraints. |
| Sync sub-tab and access | System Admin sees all CSV transfers and Google controls under Settings → Sync. Mentors retain ordinary UI but cannot invoke any bulk transfer or Google operation, including direct endpoint requests. Existing CSV import preview/confirm, audit and CSV contents remain correct. |
| Manual publishing | Confirm approved season and workbook, publish protected roster and daily rows. Preserve leading-zero IDs; include active students and inactive students with current-season attendance, omit other inactive students; numeric hours match Admin totals across narrow ranges, multiple sessions, zero-credit/open/missed checkouts, approval and dismissal, Central day boundaries and ID/name changes. No raw timestamps, Test records or unrelated data appear. Repeated runs preserve one row per student/day. |
| Reporting | Starter editable From/To report changes calculated totals without any STARK write or sync. Active zero-hour students can be included via roster; report scope and last successful refresh are clear. Ordinary staff cannot change managed tabs; staff formulas/notes and intake content survive sync. |
| Scheduled job and failure | One daily run, manual Sync action and missed-run catch-up; independent kiosk/mentor workflows. Simulate quota errors, network failure, ambiguous writes, revoked access, obsolete jobs, partial-batch risk and missing target tabs. Preserve last valid snapshot; correct status, safe retry and no unintended tab writes. |
| Season and recovery | Same workbook with a new protected tab pair; no prior-season data overwritten or prior-season rows in the new daily tab. Frozen old tabs and staff reports survive; a season selector reports only the chosen season. Verify that old queued jobs cannot publish to the frozen season. With synthetic snapshots, reconcile daily totals and roster recovery limits; verify all readers are approved and no detailed attendance or private credentials leave STARK. Explicit approval before live publishing. |

**Implementation and acceptance status:** Configuration, access restrictions, CSV transfers, connection test, sample publisher, report template, live coordinator, audience gate, rollover and daily trigger are implemented. Automated tests exercise the live publication and recovery path using disposable PostgreSQL and simulated Google transport. The sample publication and date filters were exercised in a real disposable Google Sheet. The scheduled workflow invoked the production endpoint successfully on December 29; no real student data was published. These results do not replace school-specific approval or first-live-publication verification.

## 9. Remaining enablement and acceptance

- Confirm the exact school-approved workbook owner, publishing identity, allowed individual readers/editors, permitted fields including student ID, archive access, retention and disposal policy.
- Set the actual season label and dates; verify the approved workbook’s protected source tabs, editable report, matching Admin totals and leading zeros with synthetic data before activation.
- After explicit approval, activate the connection and observe the first manual sync and a future unattended daily publication. A successful scheduled invocation alone does not prove student data was written. Rehearse pause/resume, overdue status, audience change handling and same-workbook rollover with synthetic fixtures.
- Confirm recovery procedure and school-approved database backup/retention, given the deliberately limited data in Sheets. Workbook replacement/disconnect, frozen-season refresh and direct Sheet roster intake remain deferred.

## References

- [Manual Hours CSV](attendance-integration-api.md): authenticated System Admin-only transfer; the separate integration API is retired.
- [Google service account authentication](https://developers.google.com/identity/protocols/oauth2/service-account)
- [Google Sheets authorization scopes](https://developers.google.com/workspace/sheets/api/scopes): scope is at workbook level, not individual tabs.
- [Protect sheets and ranges](https://support.google.com/docs/answer/1218656): editing safeguard, not a privacy boundary.
- [Sheets API batch requests](https://developers.google.com/workspace/sheets/api/guides/batch) and [usage limits](https://developers.google.com/workspace/sheets/api/limits)
- [OAuth offline access](https://developers.google.com/identity/protocols/oauth2/web-server) if an approved service account is not viable.
- Avoid native [IMPORTDATA](https://support.google.com/docs/answer/3093335) for authenticated private data; never place bearer secrets in formulas.
