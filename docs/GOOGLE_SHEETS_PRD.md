# STARK Google Sheets sync — product requirements

Status: **Draft for review; not implemented**  
Date: 2026-12-27  
Parent: [STARK product requirements](PRD.md) · [Architecture](ARCHITECTURE.md)

## 1. Purpose

School administrators need current attendance and hours in a Google Sheet they already use, without signing into another application. Mentors need to keep working in STARK, even if Google is unavailable. The school also needs an independent, usable copy of attendance records.

**STARK is the source of truth.** STARK owns student records, check-ins, checkouts, review decisions and calculated hours. Google Sheets receives a one-way copy. Editing a Sheet must never change the STARK roster, attendance or hours.

This is a separate follow-on project, not a dependency of official attendance launch. Continue using the existing Hours CSV export and roster CSV import/export until sync is approved and working.

## 2. Users and outcomes

| User | Need |
| --- | --- |
| School administrator | Read the latest approved attendance information and totals with existing Google access, without another account. See when the data was last refreshed and understand what period it covers. |
| Mentor | Record and review attendance normally in STARK; avoid manual spreadsheet exports or duplicate entry. |
| System Admin | Connect a school-approved spreadsheet, choose coverage, test it, see sync health, retry, change the destination or disconnect without deploying new code. |
| Recovery administrator | Use a recent independent copy of attendance detail to help reconcile or recover credited hours after a data-loss incident. |

Success means staff can use the shared Sheet for their reporting, its totals agree with STARK for the same dates, ordinary attendance is unaffected by integration failures, and no data is published outside the approved audience.

## 3. Scope

### First release

- One school-owned spreadsheet, with a single configured publishing identity and two STARK-managed, protected tabs: **Attendance sessions** and **Hours** (working names).
- Manual **Sync now** and automatic refresh, with a status and last successful sync time.
- Publish session detail and totals using the same official attendance rules as STARK, not a second hours-calculation system.
- Keep staff formulas, notes and eligibility reports on separate staff-maintained tabs. Never overwrite these tabs.
- Use Google Sheets API directly; no Apps Script, add-on or Google-side scheduled deployment.
- No new recurring paid service is assumed. Validate runtime and usage on the current hosting plan before enabling automation.

### Out of scope

- Two-way roster or attendance sync, edits in Google changing STARK, or sheet formulas deciding official credited hours.
- Public sheets or public attendance APIs, domain-wide delegation, and broad access to a user's Google Drive.
- Full database backup or automatic database restore from Google Sheets.
- Historical HeroHours attendance import. STARK starts clean in January; no hours backfill is required.
- Team-specific reports, named reporting periods and eligibility rules until those requirements are agreed separately.
- Direct, staff-initiated Sheets roster import/export remains a later portability enhancement. Preserve the existing CSV workflows.

## 4. Workbook and data contract

Share one destination with school-approved readers. Protect the managed tabs so ordinary staff cannot edit the published data; label them as maintained by STARK. Staff may create their own tabs and reference the managed ranges. Google protection is an editing safeguard, not a confidentiality boundary: everyone with access to the workbook must be allowed to see both published datasets. If audiences differ, decide on a separately authorized workbook before publishing either dataset. Do not change sharing permissions, publish to the web or expose the workbook in public logs.

The following fields are a proposed minimum, subject to school approval. Final field names, audience, retention and identity representation are decisions before implementation.

### Attendance sessions

One row for each in-scope official attendance session, keyed by a stable, opaque session key. This is an independent detail copy, not one row per badge scan.

| Column | Purpose |
| --- | --- |
| Session key | Stable row identity; retries never create a second row |
| Student key | Stable opaque student identity shared with Hours; not a badge number |
| Student | School-approved display name (or approved alternative) |
| Meeting date | Central calendar day |
| Check-in, Checkout | Exact recorded timestamps, with Central time clearly indicated and an unambiguous offset or UTC representation; checkout blank if missing |
| Status | Completed, Checked in, Missed checkout, Approved or Dismissed, as applicable to the published scope |
| Hours, Approved, Total | STARK's actual elapsed, approved and total credited hours for the session; exact underlying duration retained for reconciliation |

Publish only official data and fields approved for the audience. Never publish Test mode data, raw scan requests, audit actors, kiosk credentials or unnecessary student IDs. If dismissed sessions are included for recovery, their status must be explicit and they earn no credit or participation; otherwise omit them. Pending or current open sessions are not credited as completed attendance. Confirm whether staff need pending session visibility at all.

### Hours

One row per student for the configured inclusive Central date range; include active students with zero attendance and inactive students with non-dismissed attendance in the range. Use the complete result, not the current Admin page, search or filter.

| Column | Purpose |
| --- | --- |
| Student key, Student | Same stable identity and approved label as Attendance sessions |
| Hours, Approved, Total | Same completed, approved and exact total calculations as Admin Hours |
| Missed checkouts | Unreviewed prior-day open sessions; exclude today's still-open check-ins |
| Meetings, Sessions | Same non-dismissed participation counts as Admin Hours |

Use numeric hours with consistent two-decimal display; preserve exact duration in the export representation where required to reconcile credit. Never sum individually rounded values to calculate totals. No check-in means no credited hours. Approved credit replaces, rather than adds to, the raw credit for the reviewed session. Use the same shared attendance/report rules in [PRD](PRD.md) and [Architecture](ARCHITECTURE.md). The existing [read-only integration API preview](attendance-integration-api.md) is not a public feed or machine-authenticated endpoint; the publisher can use the internal report calculations without opening new public routes.

### Coverage and freshness

Show the range covered, the last successful sync (Central time), and a shared snapshot/version marker in both managed tabs. Proposed default for session detail is the agreed attendance start date through the current day, within a school-approved retention window. A separate selected date range controls the Hours tab. Changing the Hours period must not silently discard session history. Before shortening session coverage or rotating the workbook, show the affected dates and require a deliberate choice and approved retention handling.

## 5. Setup and permissions

Proposed entry point: **Settings → Google Sheets**, using the existing System Admin role and shared Admin UI patterns. Mentors do not configure the connection.

1. Explain that this is a one-way export of private student data; link to the school-approved setup instructions.
2. Identify the publishing account; enter the approved spreadsheet URL or select a spreadsheet through the approved authorization method.
3. Validate destination identity, ownership/access and write permission with synthetic data in a disposable workbook before touching production data. For the real destination, preview the exact workbook, managed tabs, field set and coverage, and verify the authorized audience with the school owner. If any intended tab contains existing staff content, stop rather than overwriting it.
4. Confirm creation or reuse of the managed tabs and their protection. Use stable spreadsheet and tab identifiers, not tab positions or names alone. Confirm actual scope before publishing.
5. Set coverage, run a manual sync, compare the result against STARK, then explicitly enable automatic sync.

Preferred discovery approach: a dedicated server-side Google service account with Editor access to only the approved school spreadsheet. Avoid tying unattended updates to a mentor's interactive login. If HISD will not share with that identity, evaluate district-approved per-file OAuth and Google Picker with minimum necessary access and a renewable server-side credential. Do not assume either route is permitted; confirm district policy first. Google sign-in for Admin remains independent from Sheets authorization.

Store credentials server-side using the existing approved secret storage and protect them from browser code, URLs, spreadsheets, logs and error messages. Use short-lived credentials where supported, rotate/revoke when necessary, and do not grant domain-wide delegation. Runtime destination and date changes must not require a redeploy. Initial secure credential provisioning may require a one-time operator setup; assess whether the chosen hosting environment supports it.

A System Admin can test, sync now, pause/resume, reconnect, switch the destination or disconnect. Switching/disconnecting stops writes to the old workbook and leaves its existing contents intact unless the school owner separately requests an approved deletion. Changing the destination requires a new preview and confirmation. Audit configuration changes, enable/pause actions and sync attempts without logging student records or secrets. Show the owner how to revoke the publishing account's Google access.

## 6. Synchronization and failure handling

- Keep publishing asynchronous and independent of the kiosk transaction. Google latency, network errors or revoked access must never block a check-in, checkout, enrollment or review.
- Start small: a consistent, bounded snapshot of both managed datasets, with deterministic row ordering and stable keys. Replace only the app-owned contents, clear obsolete rows within those ranges and leave staff tabs/formulas untouched. Use literal strings and numeric values rather than interpreting student-provided text as a formula.
- Send one atomic Sheets batch for the related data, metadata and stale-row clearing when within safe request size limits. If data volume requires a different strategy, design and test an all-or-previous-snapshot approach before enabling it; never expose partial data as current. Store the last successful publication only after Google confirms the matching snapshot. A timeout with unknown outcome must be reconciled by reading the marker before reattempting the same deterministic publication.
- Publish changes automatically after official attendance or review changes, coalescing bursts and refreshing after relevant roster or configuration changes. Run a periodic catch-up to reconcile missed work, after restart or suspension. Proposed freshness target: within 15 minutes of a relevant committed change while the connection and runtime are healthy, including when no Admin is signed in. Confirm this target, the scheduling mechanism and actual behavior on the current hosting plan; no artificial keep-alive traffic.
- Serialize writes for this destination, and do not allow an older snapshot to overwrite a newer one. Persist enough sync state to recover after a restart. No duplicate rows for repeated scans, repeated sync requests, retries or a lost response. A configuration change or disconnect must invalidate obsolete jobs.
- Handle temporary Google errors and rate limits using bounded retries with backoff; do not retry invalid credentials indefinitely. On failure preserve the last complete snapshot and its timestamp. Show a plain-English failure or reconnect instruction in STARK; do not claim a fresh sync or replace existing data with an empty result. A confirmed genuinely empty report is valid.
- Status in STARK should distinguish **Not connected**, **Ready**, **Syncing**, **Up to date**, **Retrying**, **Paused**, and **Needs attention** as appropriate. Show last successful time, actual coverage and a sanitized explanation when stale. Do not imply “up to date” if no snapshot has succeeded or new changes remain pending.

## 7. Privacy and recovery

- Approve the school owner, authorized readers, publishing identity, data fields, retention and disposal policy before real records leave STARK. Protect access at workbook level and the managed ranges from accidental edits. Treat opaque keys and attendance as private even without names or school IDs.
- The independent Sheet copy is intended to support attendance reconciliation and recovery without a paid hosting upgrade solely for backups. It does not contain the complete STARK database, credentials, enrollment history or audit trail. Confirm whether the approved fields allow the school to match recovered records to students; if not, agree a separate restricted identity/roster recovery mechanism rather than widening the reporting audience.
- Rehearse recovery using synthetic data in an isolated database: reconcile session keys, identities, exact timestamps and credited totals against the last published version; identify records after the snapshot that may be missing. Do not automatically recreate attendance or write recovered hours into the live database. Agree the owner-approved recovery procedure and any data-loss limitations before relying on the sheet.
- Do not use the Sheet as an excuse to skip the current database recovery plan: until sync and recovery are verified, no independent automated Sheet copy exists.

## 8. Later direct import/export

Staff-initiated transfer can be evaluated after publishing is reliable. Select an approved spreadsheet and worksheet without Google-side scripts. Preview roster additions and conflicts, preserve numeric student IDs as text, do not overwrite existing records by default, and require confirmation of the destination before replacing cells. Preserve manual CSV. Sheet-to-STARK roster import would be a deliberate reviewed operation, not a continuous sync; it must use the existing roster validation and audit rules. Never import historical attendance unless separately approved.

## 9. Acceptance criteria and delivery

| Stage | Pass criteria |
| --- | --- |
| Discovery | School approves owner, readers and fields. Prove dedicated service account can write/protect a synthetic school-approved workbook; if blocked, verify the approved OAuth alternative. Prove unattended refresh and restart catch-up within the selected hosting constraints. |
| Manual publishing | System Admin only can configure and publish; preview prevents staff-tab overwrites. Compare the full session/totals fixture against Admin Hours, including zero-hour students, inactive students with attendance, missed checkout approval, dismissed scans, date boundaries and exact duration arithmetic. Test empty results and names beginning with formula-like characters. Test mode data never appears. |
| Automatic refresh | Committed attendance, approved/dismissed reviews and roster changes eventually produce the correct snapshot; bursts are coalesced, repeated and overlapping jobs cannot duplicate or revert records. Kiosk scanning remains independent of Google's availability. |
| Failure and access | Simulate rate limits, network failure, ambiguous write responses, revoked credentials, missing or replaced target tabs and a failed batch. Previous complete snapshot stays intact or correctly reconciles; STARK shows honest status, can retry and does not write to unintended tabs. Disconnect prevents later queued writes; invalidated destination remains untouched. |
| Pilot and recovery | Use synthetic data first. Demonstrate that an approved school user can read both tabs without a STARK login, staff formulas survive publishing, ordinary editors cannot change managed data, no unapproved users can read the workbook, and the synthetic copy can be reconciled against STARK in an isolated recovery rehearsal. Obtain explicit approval before live publishing. |

Suggested implementation sequence: policy/credential discovery → manual snapshot and preview → automated scheduling/retry → synthetic recovery rehearsal → school-approved live enablement. No feature activation is implied by approval of this PRD.

## 10. Open decisions

- School-approved publishing account, workbook owner, readers and sharing policy.
- Final column list, permitted display names/identifiers, visibility of open/pending and dismissed sessions, and whether the detail and summary audiences are identical.
- Retention, initial session coverage, default Hours date range, and any archived snapshot requirements.
- Maximum acceptable delay and scheduling mechanism that runs unattended on the existing hosting plan.
- What recovery information may be stored and who can authorize recovery; validate against synthetic data.
- Whether and when direct Sheets roster import/export is worth implementing.

## References

- [Current STARK API and manual Hours CSV](attendance-integration-api.md)
- [Google service account authentication](https://developers.google.com/identity/protocols/oauth2/service-account)
- [Google Sheets authorization scopes](https://developers.google.com/workspace/sheets/api/scopes): scope is at workbook level, not individual tabs.
- [Protect sheets and ranges](https://support.google.com/docs/answer/1218656): an editing safeguard rather than a privacy boundary.
- [Sheets API batch requests](https://developers.google.com/workspace/sheets/api/guides/batch) and [usage limits](https://developers.google.com/workspace/sheets/api/limits)
- [OAuth offline access](https://developers.google.com/identity/protocols/oauth2/web-server) if an approved service account is not viable.
- Avoid native [IMPORTDATA](https://support.google.com/docs/answer/3093335) for authenticated private data; never put bearer secrets in formulas.
