# STARK product requirements

**Student Time and Attendance Record Keeping (STARK)**  
Version 2.5 · December 29, 2026

This document describes the product, agreed rules and remaining work. For the current implementation, see [Architecture](ARCHITECTURE.md). For launch checks, see the [pilot checklist](PILOT_CHECKLIST.md). The [Google Sheets sync PRD](GOOGLE_SHEETS_PRD.md) covers the separate integration project.

# 1. Executive summary

STARK tracks attendance and participation hours for FIRST Robotics Competition teams. The goal is a simple, low-maintenance system for roughly 100 students.

Students scan a school ID or enter their seven-digit student ID at a paired kiosk (digits only, preserve leading zeros). Mentors maintain the roster, review forgotten checkouts and report hours. A Raspberry Pi runs only a browser; a laptop or phone can serve as a backup kiosk.

**No check-in means no credited hours.** Completed sessions count automatically. An unresolved checkout earns no hours until a mentor approves it.

# 2. Goals and success criteria

- Let students scan and move on quickly, including long lines at the start of meetings.
- Use existing school IDs and keyboard-emulating barcode scanners; support numeric keypad entry.
- Keep the kiosk installation and ongoing maintenance simple.
- Let mentors manage the roster, review exceptions and inspect reliable hours without a desktop computer; reserve bulk CSV transfers for System Admins.
- Preserve the original attendance and approval history.
- Keep student information private. A public code repository does not make attendance data public.

# 3. Users and roles

| Role | Access |
| --- | --- |
| Student | Checks in or out at a paired kiosk; completes temporary enrollment on a phone. No account required. |
| Mentor | Manages students and enrollment, pending checkouts, audits and hours reports. |
| System Admin | All mentor access, plus users, kiosk setup, security records and Settings → Sync (CSV transfers and Google Sheets). |
| Kiosk | Paired browser credential; active devices read the live roster and submit attendance when enabled. |
| School administrator | [School-approved shared reporting Sheet](GOOGLE_SHEETS_PRD.md); no STARK account needed for that view. |

# 4. Scope

## In scope for the initial release

The public root page introduces STARK as a robotics attendance and participation tool, links directly to Kiosk and Admin, and provides a factual privacy and security page for district review. Neither informational page retrieves or displays participant information. Existing direct app URLs remain unchanged.

The repository implements the following workflows:

- Google sign-in, Mentor and System Admin roles, user management and access audit.
- Student roster, CSV preview/import/export, temporary QR enrollment and enrollment review.
- Paired kiosks, independent activation, isolated Test mode, barcode and keypad attendance, and current-day presence.
- Prior-day missing-checkout approvals/dismissals with audit, checkout reminders, and read-only Scans not recorded.
- Students combines roster management and total hours by date range, with search, status, sort and hour filters; Attendance is the daily participation view with a calendar marking attendance dates. Individual attendance history and System Admin-only CSV export remain available.
- **Decision, December 29, 2026:** The Hours CSV includes a Student ID column (right after Student) with every student's full seven-digit ID as text, so same-named students can be told apart and the file matched back to the roster or school records. It stays System Admin-only, like the roster export, which already contains full IDs.
- One-way, audience-verified Google Sheets publication: seasonal roster and daily hours, editable date-range report, stable sample tabs, activation, pause/resume, rollover and scheduled/manual sync. See the [separate PRD](GOOGLE_SHEETS_PRD.md); real publication remains off until school approval.

The regular attendance path is available for local testing. The standard hosted build still gates official attendance and live classroom roster access; Test mode is available independently. The hosted attendance launch is a separate release decision, after hardware and school-network acceptance. This distinction matters: pairing or the green Active badge in Admin does not mean official attendance is enabled.

Admin and Enrollment are mobile-first with light/dark themes; Kiosk uses a high-contrast dark theme. Use shared Radix components and responsive layouts. No special kiosk application installation.

## Out of scope / later enhancements

- Direct Google Sheets roster intake, replacing/disconnecting an active workbook, and advanced reporting inside STARK; custom reporting remains in [Google Sheets](GOOGLE_SHEETS_PRD.md).
- Team-generated IDs, bulk roster changes and school information-system integration. Current students generally have school-issued IDs.
- General attendance corrections, forgotten check-in entry and changes to completed attendance or previous review decisions (see §7).
- Student accounts, public attendance reporting, public QR/mobile attendance, new offline scans and a full offline sync engine.
- Separate meeting scheduling; one calendar day is a meeting.

# 5. Core attendance model and business rules

A meeting is one calendar day in the team timezone (`America/Chicago`). A student may have multiple sessions in a single meeting.

| Situation | Rule |
| --- | --- |
| First scan today | Open a check-in session. |
| Scan during an open session today | Check out and close that session. |
| Further scans | Alternate between check-in and checkout. |
| Rapid duplicate | Reject or ignore it; never create an extra session. |
| Open session from an earlier day | Keep it pending for review and allow a new check-in today. Warn the student at their next checkout, not at check-in, so the start-of-meeting rush stays fast. |
| Proper checkout | Credit actual elapsed time. |
| Missing checkout | Credit nothing until a mentor approves it. |
| Missing check-in | No session and no credited hours. |
| Approval or dismissal | Preserve original events and record the reviewer, decision, time and credited hours. |

# 6. Kiosk experience and throughput

## Barcode and numeric entry

- Use USB HID keyboard scanners with an Enter suffix. Keep IDs as strings so leading zeros survive. No camera, webcam, special driver or custom keypad.
- After entering the setup URL, a local numeric keypad should be enough. In manual entry, Enter reviews then confirms, minus erases a digit, multiply or decimal cancels; plus reloads. Touch and regular keyboards also work. Do not let held Enter or an ambiguous scanner frame accidentally confirm an entry.
- A successful scan needs no acknowledgement button. With durable recovery storage, keep accepting the next student's scan while previous requests are processed. Without it, wait for the current server receipt before accepting another scan.
- Show large, obvious success feedback: green Checked in from the top, red Checked out from the bottom. Put the student's displayed name or masked ID first in the largest and boldest type, followed by the outcome; never show a full unknown ID. A newer scan can replace the feedback; it clears after three seconds. Respect reduced motion.
- **Decision, December 29, 2026:** Student IDs are always exactly seven digits. Reject any other length, including an ID that lost a leading zero in a spreadsheet, at the kiosk (before any server request), on the server, in roster CSV import and for submitted enrollment and Admin edits. The Admin/enrollment text fields limit entry to seven characters; oversized pasted values can be truncated by the browser. Rejecting the whole paste there remains a separate validation fix (the kiosk already rejects it). Compare pasted IDs with their source until that fix lands. Keypad review shows only the name or masked ID; it does not say whether an ID is on the roster, because that would disclose roster membership. The two printed sample badges stay longer than seven digits so they can never match a student; they work only in Test mode and the legacy synthetic pilot.
- A valid unknown ID can create a provisional student record with no name in official attendance. The same ID can check out. Mentors can reconcile the record later. Do not silently reactivate inactive students or recreate a retired, currently unassigned ID.
- Use the same keypad identity review and confirmation in Test mode and official attendance. Show a known name or masked ID; do not ask the student to choose or predict check-in versus checkout. The server determines the action exactly as a barcode scan does at commit, with the same duplicate and freshness checks. A cancelled or unconfirmed entry must never record attendance.
- Show current checked-in count and today's participation. Fill roster columns down before wrapping into a new column; keep the scan control and counts together. Never show rankings, comparative hours or student records beyond the current-day roster.

## Individual checkout progress

After a server-confirmed checkout, show only that student's credited total for the current Central meeting day, including earlier completed sessions that day. Label it Hours today (Test hours today in isolated Test mode), with the numeric amount bolder than the label. A new scan replaces the transient display.

**Decision, December 29, 2026:** If the student still has a check-in from an earlier Central meeting day waiting for review, the checkout display adds one line, for example "Dec 22 · Checkout missed". With several, it names the most recent day. Use the compact date-first reminder without a trailing period; it should remain on one line at normal phone widths. Check-in shows nothing extra. Test mode never shows it.

Never show targets, eligibility status, rankings or a public progress lookup. Custom reporting periods and targets belong in Google Sheets.

## Physical installation

Use the existing Raspberry Pi 3B+, monitor, USB barcode scanner, numeric keypad and Wi-Fi. Launch Chromium in full-screen kiosk mode on boot, retain pairing and prevent screen sleep. A stand or keypad holder is optional. The kiosk must run reliably for a full meeting without a browser restart.

## Deferred QR/mobile attendance (not in initial release)

A future reusable QR could open a minimal numeric-ID check-in page, separate from enrollment. It would use the same attendance rules, record source separately and never expose roster, counts, reports or history. Require rate limits and school approval. GPS, rotating QR codes and location enforcement are not current requirements; revisit only if justified.

## Independent kiosk activation

Pair as many devices as needed and enable them independently. Normally use one, with an enabled laptop or phone as backup. No Admin switch is needed during failover. All active devices share the same attendance and roster; switching one device must not affect another. Disabled devices cannot make new attendance transitions.

## Responsive kiosk on mobile devices

Use the same kiosk URL, bundle, pairing, permissions and recovery flow on the Pi, phone and tablet. Provide native numeric entry when a physical scanner is unavailable. Keep the interface readable in portrait, landscape and narrow widths. Validate actual USB scanner compatibility, power and leading-zero behavior on mobile hardware. No native app is required.

## Network connectivity and request recovery

Attendance is online-only. A previously loaded kiosk can recover its cached shell offline. Check the actual API response, not just the browser's network indicator. Captive-portal HTML and unexpected redirects are not success.

- Reject new scans while offline. If a submitted request is unconfirmed, preserve its UUID and immutable payload in IndexedDB or localStorage when available. Show uncertainty until the server confirms or rejects it. **Browser storage is a resilience layer, not a requirement for online attendance.** If both durable stores are unavailable or fail, keep the current request in memory and accept only one scan at a time, waiting for a server receipt before accepting the next. Retry the same UUID while the page is open, automatically with backoff as well as from the Retry button; a reload or crash can lose an unconfirmed memory-only request, so warn the operator and defer automatic reloads. Never accept new scans offline or indicate success without a server-confirmed receipt. Warn a mentor if earlier saved requests are inaccessible, without blocking unrelated online attendance.
- Never drop a scan silently. While attendance is showing but the kiosk cannot accept a new scan (offline, an earlier scan still unconfirmed, or one-at-a-time mode waiting for a receipt), each scanner read or keypad digit shows "Scan not recorded · Try again" for 5 seconds, as the only message on screen (saved-scan warnings and Retry return afterward; the kiosk retries the saved scan by itself). The scan is not saved or sent. An immediate repeat read of an already queued badge is ignored. If its request is still unresolved after five seconds or connection/time confirmation fails, show "Waiting for confirmation" instead of enqueueing another toggle. The queue accepts at most 32 pending/reserved scans; when full, ask the student to wait for saved scans.
- Recover pending requests across supported reloads and reconnects; preserve original device/activation identifiers and timestamps. Never silently retry a request under a new credential or activation.
- Do not rely on the kiosk device clock. Stamp scan capture times and judge server-issued expiries with the server's time, estimated from ordinary kiosk API responses, so a Pi without clock sync does not send valid scans to review. See [Architecture](ARCHITECTURE.md#kiosk-clock).
- Serialize requests and prevent a second outstanding toggle for the same student. With durable storage, other students can queue; show confirmed receipts in order and suppress outdated rejection feedback. A refused scan takes precedence over an earlier receipt. Never show a result from a device or mode the screen has left.
- Clear the current-day roster when hidden, offline or authorization ends; refetch when the scope and connection are verified.

## Kiosk defaults

Current implementation:

- Successful feedback: 3 seconds; duplicate suppression: 5 seconds.
- Pairing and initial standby polling: 5 seconds; ordinary kiosk status: 5 minutes.
- Paired Test mode: 30 minutes.
- No new offline scans. Full offline attendance is deferred.

Confirm practical scanning speed, sound requirements, manual-entry experience and hardware compatibility during the pilot. Configurable sound and display settings are future enhancements, not available controls.

# 7. Missing-checkout approval and hour policy

## Individual approval

The Pending tab shows prior-day sessions without a checkout, with the check-in time and earlier completed sessions that day. Mentors approve 1–8 whole hours or dismiss a stray check-in for zero hours. The same day is not pending until local midnight. A mentor can decide independently; do not invent a checkout timestamp.

## Scans not recorded

**Change, December 29, 2026:** A scan the server records as review required (stale, crossed midnight, closed activation or changed state while queued) creates no session, so it never appears as a missed checkout. Pending now lists these scans from the last 14 days, read-only, with the student, scan time, kiosk, reason and whether the student has other attendance that day. Mentors can ask the student to scan again; there is no way to credit or create attendance from the list, consistent with the no administrative attendance creation decision below. They do not count toward the Pending badge.

**Decision, December 29, 2026:** These scans stay read-only and earn no hours in v1. Revisit only with pilot evidence of how often they happen.

### When a scan is not recorded

The server records the first matching reason below and changes no attendance. Admin shows the reason in plain words; the code name is in brackets. See [Architecture](ARCHITECTURE.md#review-required-scans) for the exact checks and the [mentor guide](MENTOR_GUIDE.md#scans-not-recorded) for the mentor-facing version.

| Reason shown in Admin | When it happens | Example |
| --- | --- | --- |
| Kiosk turned off (`activation_closed`) | The kiosk's activation was closed before the server received the scan: a System Admin deactivated the kiosk, or deactivated and reactivated it (which starts a new activation). | A mentor disables the Pi while three scans from the line are still sending. |
| Crossed midnight (`meeting_day_changed`) | The scan was made on one Central calendar day and reached the server on the next. | A student scans at 11:59:50 PM and the scan arrives at 12:00:20 AM. |
| Arrived late or clock wrong (`scan_time`) | The server received the scan more than 60 seconds after it was made, the scan's time is more than 5 seconds ahead of the server, or it was made more than 5 seconds before the kiosk's activation opened. | School Wi-Fi drops mid-line; the kiosk keeps the scans and they get through two minutes later. Since the kiosk now uses server time, a drifting Pi clock should no longer cause this. |
| Changed while sending (`state_changed`) | Between the scan and its arrival, the student got a newer check-in or checkout, a mentor changed the student's roster record (edit, CSV completion or enrollment approval), or, for an ID not on the roster, a mentor changed a student away from that ID. | Wi-Fi is down at the Pi, so the student also scans on the backup phone kiosk; when the Pi's older scan arrives, the phone's newer one already counted. |

These are not flagged and do not appear in the list: a scan the kiosk itself refused because it was offline or still waiting on an earlier scan (it shows "Scan not recorded · Try again" and nothing reaches the server), a scan within 5 seconds of the student's last check-in or checkout ("Already scanned"), an inactive student, and saved scans from a revoked kiosk, which cannot reach the server and stay on the device ("This saved scan can only be retried with the original kiosk setup").

**Decision, December 30, 2026:** An inactive student's scan or confirmed keypad entry shows "Scan not recorded · Try again", exactly like a flagged scan, instead of "Inactive student". A separate message would tell anyone at the kiosk that the ID belongs to a former team member. The server still records it as an inactive-student rejection, not a flagged scan, so it stays out of Scans not recorded.

**What the student sees.** The kiosk shows "Scan not recorded · Try again" for about 5 seconds, with no name or hours, so the student can scan again on the spot. If other students have scanned since, the kiosk shows nothing for the flagged scan, so the student may not know.

**What mentors see.** Pending → **Scans not recorded**, hidden when there are none. Each row shows the student (name, or the full ID if the student has no name on the roster), scan time in Central time, kiosk, reason, and **Attended** or **No attendance**. "Attended" means any non-dismissed session that Central day, before or after the flagged scan. If an existing roster ID changed after the scan, show the scanned ID and Unknown attendance instead of guessing the student. A previously retired ID with no current assignment cannot silently create a provisional student; it requires review and explicit enrollment. The list covers scans received in the last 14 days, is read-only, and does not count toward the Pending badge.

**Hours.** None. A flagged scan creates no session and changes no existing one.

**What to do.** Ask the student to scan again while they are at the meeting. The new scan follows the normal toggle at the time of the new scan:

- A flagged **check-in** leaves the student not checked in. Scanning again checks them in at that time. If they never scan again that day, they have no attendance and earn no hours.
- A flagged **checkout** leaves the earlier check-in open. Scanning again checks them out at that time. If they never scan again that day, the open check-in becomes a missed checkout in Pending after Central midnight, where a mentor approves 1–8 hours or dismisses it as usual.

**How this differs from a missed checkout.** A missed checkout is a real check-in from an earlier day that never got a checkout; mentors can approve hours for it. A flagged scan is a scan the server refused to apply; nothing was recorded, and there is nothing to approve.

## Bulk approval

Select multiple pending sessions and apply a shared 1–8 hour amount after confirmation. One hour is the default quick choice. Preserve an individual audit record for each decision with the reviewer, time, amount and bulk decision type.

## Counting rules

- Correctly closed sessions count exact elapsed time; sum without premature rounding.
- Pending sessions and dismissed stray scans credit zero hours.
- Review-approved sessions count only the approved amount.
- Reports show normal hours, approved missing-checkout hours, total hours, missed checkouts (unresolved prior-day sessions) and participation (meeting/session counts). Dismissed stray scans do not count toward participation.
- Never rewrite the original scan history. Review decisions are separate and final in v1.

## Attendance corrections

**Decision, December 21, 2026:** No check-in means no credited hours. Do not add admin features for creating forgotten attendance, changing completed intervals, reassigning scans, manually adjusting totals, voiding records or reversing review decisions in v1.

**Why:** Recording attendance is a basic student responsibility. The missing-checkout workflow already handles the routine exception. Other mistakes may happen, but an unrestricted correction tool adds effort and creates opportunities to over-credit competition hours without a demonstrated need.

If real operational exceptions justify corrections later, make them separate, append-only, reasoned and auditable, with checks against double credit. Never fabricate a check-in or checkout. Roster fixes, pending-review dismissals and replay of actual recorded requests are not general attendance corrections.

# 8. Administration and reporting

## Student roster

Each student has a permanent internal identity and a seven-digit school ID; only one record can hold the current assignment of any ID. Store first and last names, optional preferred first name, required graduation year for a completed record, and active status. Only provisional ID-only records may be newly created without graduation year. Existing incomplete records must be completed before saving an edit. Preferred first name replaces only the official first name in display. Preserve attendance when details or IDs change. Never delete students as part of normal roster maintenance. Graduation year helps mentors verify identity and anticipate possible ID reuse, but does not expire IDs automatically.

- Search, filter, sort, add, edit, deactivate or reactivate students; audit changes per student.
- Keep provisional attendance under the exact original numeric ID, including leading zeros. Authorized mentors can fill in missing details later without adding another identity, approving hours or rewriting history.
- CSV accepts UTF-8 headers Student ID, First name, Last name and Graduation year, plus optional Preferred name and Active. Preview new records, unchanged identities, conflicts, invalid rows and eligible provisional completions before committing. Do not overwrite established records or change students absent from the file. Spreadsheet apps such as Excel strip leading zeros when a roster export is opened and saved; such an ID is shorter than seven digits, so its row is invalid, nothing is added, and the row names the roster or file ID it matches once zeros are added back ("Check Student ID (7 digits) · Use 0012345"). System Admin can opt into completing eligible ID-only rows; stale previews require review again.
- Export currently assigned roster IDs in the same format; former records whose IDs were reassigned remain in STARK and attendance history. No team-issued ID feature, school affiliation or arbitrary metadata field yet.

## Self-service enrollment

Mentors open named sessions (1–7 days, default 1 day; each day is 24 hours), share a QR or URL, replace a lost link, or close a session early. Students enroll on their own phones without a Google account. Each submission belongs to its session; replacing a link invalidates the old one, not the submissions.

- Collect the seven-digit student ID, first and last name, optional preferred name and graduation year. Students choose from this year's graduating class through five years ahead. Staff may also retain historical years.
- Send all new identities, edits, reactivations, provisional identities and potential conflicts to mentor review; leave identical existing active records unchanged. Cap each session at 250 submissions and collapse repeat pending submissions. On approval, preserve existing attendance and the same permanent identity for ordinary updates. When both the submitted name and graduation year differ from an existing named inactive student with a known class year, approving enrollment releases the old assignment and creates a new independent student; audit both records. If the previous student’s graduation year is missing and the names differ, complete and verify the existing record before approval. A conflicting active ID cannot be transferred until the roster is verified and the previous student is made inactive. The review explains the new-record outcome. The previous record stays inactive with its former ID visible and its attendance unchanged; a returning student must use a different unassigned ID. No dedicated transfer UI or automatic expiry.
- Never disclose existing data or attendance to the public submitter. Use a uniform receipt, rate-limit and validate requests, and prevent duplicate creation atomically.
- Students contains Roster (default) and Enrollment sub-tabs. Enrollment shows session counts and closing dates, Add session in the Sessions header, and shared creation and sharing dialogs. Pending is the mentor work queue: separate Attendance and Enrollment subtabs with their own counts and History buttons, plus a combined main-tab badge (read-only Scans not recorded stays under Attendance and is excluded). Enrollment reviews remain available even after a session closes or expires; show an empty state when no reviews are pending. Retain the last Pending subtab per account.
- Offer copy, PNG download and native Share where available. Enrollment is separate from attendance and cannot submit scans or return hours.

## Admin navigation and reporting

Attendance, Pending and Students are primary tabs. System Admins also have Settings, with Users, Kiosks and Sync. The visible tab is preserved on reload. Persist non-sensitive Attendance dates, sorting and hour ranges and Student status/sort preferences per account. Keep student search text in the browser session only and clear it when access ends or identity/role changes. Mask student IDs in paged list views; load the complete detail only when an authorized mentor opens an individual student. Lock and clear private Admin content after 15 minutes without identity verification, including saved student searches. Use the global header reload rather than separate tab refresh actions. Use sentence-case table titles followed by a middle dot and known count (Students · matched of total, Attendees · total, Sessions · count, Users · count, Kiosks · count, review and scan counts). Put Add student, Add session, Add user and Add kiosk in the respective table title rows (section headings on phones or empty lists). Use direct, accessible History icon buttons throughout Admin.

Day-to-day roster work, enrollment, missed-checkout review and reporting are covered. Students → Roster offers one combined student list with edit and attendance History actions, identity, active status, recorded/approved/total hours, participation, missed checkouts and last attended. The status filter defaults to Active; All students includes inactive students regardless of hours. History for the applied date range: paged sessions, Central check-in/out times, exact credited totals rounded only for display, and status (including zero-credit missed or dismissed sessions). This is read-only. A separate presence dashboard is not planned: the Attendance tab answers who attended a selected Central calendar day and who is still checked in today. It defaults to today on first use, remembers the last selected date per account, and has a Today shortcut beside the date picker. Calendar dates with non-dismissed attendance are highlighted, including zero-credit records awaiting review. Show one row per attendee/day, exact credited total, session count, and current check-in, missed-checkout or completed status; show full-day attendee and checked-in counts across pages. Absent students are not listed: STARK does not track expected attendance. Students retains its independent dates and filters; sorting and filtering apply before paging. The existing hours export retains its date-range semantics and is not limited by roster filters.

## Google Sheets integration (implemented; activation pending)

STARK is authoritative. Publish the approved roster and daily credited hours (including zero-credit attendance days) to a protected school-owned workbook for the current robotics season once per day, with an on-demand sync. Staff can calculate date-range totals in an editable report tab without changing STARK. No granular check-in/checkout records or detailed logs in the Sheet. Reuse the approved workbook with new protected roster and daily-hours tabs per season by default; freeze prior tabs. Initial setup can select an approved workbook; moving an active connection to another workbook is deferred. Staff reports select the season and date range. Direct Sheets import is deferred; staff can download a roster intake CSV for reviewed import.

See the separate [Google Sheets sync PRD](GOOGLE_SHEETS_PRD.md) for the full scope, data contract, configuration, authorization, refresh, privacy and recovery requirements. Settings → Sync centralizes CSV import/export and restricts bulk transfers and Google controls to System Admins at both UI and API boundaries. Mentors keep normal roster, enrollment, review and Attendance access. Save a draft workbook and season in Sync; test read and write access with a temporary synthetic tab. The one-way publisher and daily trigger are implemented; actual student publication requires explicitly approved school workbook access. A scheduled production invocation succeeded on December 29, with real publication off; verify the first actual approved publication and daily refresh separately.

### Secure access for integrations

The dedicated attendance integration API is retired. [Google Sheets sync](GOOGLE_SHEETS_PRD.md) is the intended external reporting copy; [manual Hours CSV](attendance-integration-api.md) is System Admin only. Never expose a public student-data feed.

## Required reports

Implemented:

- Hours by inclusive start/end dates in Central time. Include active students with no attendance and inactive students with attendance in the selected range. Use Filters (a dialog on mobile) to search by name or ID and filter by inclusive minimum/maximum credited hours. Sort by a data column on wide screens or Sort by in the mobile Filters dialog; repeat the header action to reverse direction. Show badges for applied filters and the sort direction on the active header (or a sort badge on cards). Apply all sorting before paging and use exact totals, not rounded display values. Last attended uses the latest non-dismissed meeting day in the selected range, including open check-ins. Show it in a table column and on cards when sorting by that date; oldest first puts students with no attendance in range first.
- Show actual elapsed hours, reviewed hours, total, pending checkout count and meeting/session participation. Export all students for the applied date range, regardless of the display filters, sort or page.
- Pending queue and decision audit; roster change, enrollment, security and kiosk activity audits.

Custom date-range reporting and eligibility targets belong in [Google Sheets reports](GOOGLE_SHEETS_PRD.md). Admin Attendance provides casual total-hours filters and read-only individual sessions. Source-specific audit exports are deferred. Capture kiosk identifiers on each attendance request. Distinct barcode/manual source attribution remains an implementation gap: the common attendance transaction retains its existing kiosk source tag. The keypad review changes do not alter source attribution; a separate source tag can be added if audit reporting needs it. No need to show device attribution in daily lists until useful.

## Reporting periods and thresholds

Custom reporting periods, thresholds and eligibility calculations are school-admin responsibilities in the approved Google workbook. STARK remains the authoritative attendance source; its Attendance tab supports date ranges and minimum/maximum credited-hour filters for casual checks. Wide Admin tables show relative total-hour bars with a shared scale across filtered pages, not progress toward a goal. Do not add target configuration or eligibility judgments to STARK. Hours are a participation indicator, not the full eligibility decision. Never display relative student rankings on the kiosk.

# 9. Technical architecture

Use one Express/TypeScript application and managed PostgreSQL with Prisma migrations. React/Vite serves separate Admin, Kiosk and Enrollment bundles. Admin uses React Admin's data layer (ra-core), TanStack Query and Radix; Kiosk stays lightweight. Google OAuth provides human access, and paired browser credentials authorize kiosks separately.

Run the production app from CI-tested revisions and use an isolated local Docker environment for synthetic testing. API routes are versioned under `/api/v1`. See [Architecture](ARCHITECTURE.md) for the current route and data model details. Prefer established, narrowly scoped components over custom UI overrides or additional infrastructure.

## Idempotent scan transaction contract

The server determines a toggle from authoritative attendance state. Persist request UUID, payload, device/activation identifiers and timestamps; commit the outcome with attendance changes in one transaction. Identical retries return the original outcome even after state changes; mismatched UUID reuse is rejected.

The development synthetic barcode pilot uses reserved IDs. Paired kiosk Test mode accepts the sample badges and seven-digit IDs, with separate records. Neither Test mode nor the synthetic pilot contributes official hours in the standard hosted configuration.

If an unseen request is stale, has crossed a meeting boundary, or comes from an old activation, record a review-required outcome without blindly changing attendance. Server time is authoritative. Mentors see these scans read-only on Pending (§7). Full stale-request review and authorized recovery remain deferred; this is not permission to backfill a forgotten check-in.

## Kiosk failover and transaction reconciliation

- Authenticate the originating device rather than trusting IDs in a request.
- Permit at most one open activation per device. Serialize activation changes with attendance writes.
- Replay previously committed outcomes without toggling twice. An unseen eligible request from the current activation may proceed; an old activation requires review.
- Disabled devices may reconcile their own outstanding requests but cannot start new attendance or read the live roster. Revoked credentials cannot authenticate.
- Retain local pending requests when a device disconnects or its credentials fail. Never transfer an unresolved request to an unrelated kiosk. The server cannot discover a request that never reached it.

## Offline-first extension boundary

Keep UI, request persistence, transport and attendance rules separate. Preserve stable UUIDs, occurrence/receipt times and original source information. Future offline-first support would require local roster access, new offline events, secure sync, ordering and conflict reconciliation. None is part of launch; only shell fallback and recovery of already-submitted attempts exist.

# 10. Data model (initial proposal)

The model centers on permanent student identities, attendance events and sessions, immutable review decisions, users and sessions, paired devices and activations, scan requests, and enrollment sessions/submissions. Roster and security changes are audited. Test attendance is isolated. See [Architecture](ARCHITECTURE.md) for the implemented schema.

# 11. Security, privacy, and auditability

Require HTTPS and explicit server-side access policies. Do not expose roster browsing, historical attendance, unnecessary IDs, or individual totals through public interfaces. Keep secrets and student information out of logs, error messages, URLs and public caches. Keep attendance changes atomic and auditable. Agree retention, access and backups with the school before live use.

## Human access management

- Approved Google accounts only; no self-registration. A fixed session lasts 24 hours by default or seven days with Keep me signed in; activity does not extend it.
- System Admins manage users and roles without deployment. Role changes and deactivation take effect on subsequent requests, including existing sessions. Protect the last active System Admin from concurrent deactivation or demotion.
- Mentors have roster, enrollment, attendance review and reporting permissions without secondary approval. Only System Admins manage users, devices and technical settings. All CSV import/export and Google sync configuration are also System Admin-only to minimize student-data exposure. See the [Google Sheets sync PRD](GOOGLE_SHEETS_PRD.md).

## Kiosk registration and credential lifecycle

Pair using a single-use temporary code, valid for ten minutes and bound to the initiating browser. A System Admin approves it from Admin. Never sign in with human credentials on the Pi.

Issue a random persistent Secure, HttpOnly, SameSite cookie and store only a verifier on the server. Validate access and origin on each protected operation. Revoke immediately on the next request; no scheduled token expiry is required. Restart/reload preserves pairing if the browser retains its cookie.

The Kiosks list shows Active/Disabled/Revoked status, name, last-seen (under the name), registration and activation times. Edit enables/disables, renames or revokes; Test mode remains an independent inline control. The kiosk shows its own connection and activation state (including waiting for enablement), using text, not color alone. Credentials prove possession, not physical location. No GPS, hardware certificates or IP restrictions are required.

# 12. Non-functional requirements

- Typical successful scans under one second on a healthy connection; uninterrupted rapid student scanning and clear confirmation.
- Reliable operation during meetings with straightforward recovery.
- Readable at monitor distance and usable without a mouse.
- Chromium on Pi 3B+ and responsive mobile Safari. Avoid bleeding-edge browser features and expensive client processing.
- Support at least 100 active students. Usually one kiosk is enough.
- Keep server-side attendance transactions consistent and idempotent, with no kiosk-side software maintenance.

# 13. Remaining pre-launch and deferred work

- Automated unit, database, browser and full-stack checks are implemented and green at the December 29 baseline. Complete the hands-on synthetic rehearsal in the pilot checklist before official hosted attendance. Verify identity confirmation and barcode-equivalent action determination in both modes.
- Validate network access at school, Google OAuth and handheld scanner/keypad on the actual Pi. The school network is not currently available for acceptance.
- Confirm roster import source and retention/access policy; start fresh with no historical attendance migration. Old attendance import requires separate reconciliation if ever needed.
- A disposable PostgreSQL restore was rehearsed December 25; verify hosted recovery ownership, retention, and the agreed independent backup procedure. Deployment readiness is checked each release. Complete physical failover and revoked-device request recovery. Full stale-request review is deferred pending evidence; Pending shows these scans read-only and they earn no hours (decided December 29, 2026; see §7). Use pilot evidence to decide whether any should become creditable later.
- Reporting periods and targets belong in Google Sheets. See the [Google Sheets sync PRD](GOOGLE_SHEETS_PRD.md) for the integration's open decisions and school approval gates.
- Reject oversized pasted IDs in Admin and enrollment rather than letting the browser silently truncate them; the kiosk path already rejects oversized input.
- General attendance corrections remain deferred pending a specific operational need.

# 14. Phased delivery plan

| Phase | Status |
| --- | --- |
| Foundation, authentication, roster | Implemented; production operation and recovery acceptance continue. |
| Attendance engine and kiosk | Regular path implemented for local testing, hosted official recording gated. Paired Test mode available. |
| Enrollment | Temporary sessions, review, sharing and audit implemented. |
| Attendance administration | Pending decisions, combined Students totals, daily Attendance, history and CSV implemented. |
| Pilot and official launch | Hardware, school-network, restoration and local end-to-end acceptance remain. |
| Reporting and integration | Personal checkout hours, missed-checkout reminder, one-way [Google Sheets sync](GOOGLE_SHEETS_PRD.md) and daily trigger implemented; school approval and real-data publication pending. Targets and custom reports stay in Sheets. |

# 15. Acceptance criteria

Use synthetic records and an isolated database unless the school explicitly approves live testing. Record results in the [pilot checklist](PILOT_CHECKLIST.md).

- Scan a known or valid new ID and check out the same ID. Show a masked ID until identified; inactive IDs cannot start new sessions. Add roster details without losing attendance.
- Enter a seven-digit ID with keypad only in a full-screen modal with seven digit boxes; review then confirm; cancellation or expiry cannot create attendance. A wrong-length ID shows "ID must be 7 digits · Try again" and sends nothing; a wrong-length scan shows "Badge not recognized · Try again". Roster CSV rows and submitted enrollment/Admin values with another length are rejected. Whole-value rejection of oversized paste in Admin/enrollment remains a separate fix. Test recognized scanner input independently and ensure rapid scans continue while feedback is visible.
- Verify alternating sessions, duplicate rejection, new-day check-in with no extra warning, and a compact prior-day missed-checkout reminder only at the next official checkout (newest unresolved day, cleared after review, never in Test mode).
- Confirm the keypad review reveals no roster status beyond the name it shows: unknown, unnamed and inactive IDs return the same response and the same size confirmation. After confirmation, an inactive ID gets the same kiosk response as a flagged scan.
- Review one or many prior-day open sessions; dismiss a stray scan; preserve the original event and decision audit. Confirm no check-in earns no hours and there is no general amendment path.
- Verify elapsed and approved totals, current-day pending exclusion, dismissed participation exclusion, inclusive Central dates, zero-hour active students and all-page CSV export. The Hours CSV has a Student ID column after Student with each student's full seven-digit ID, leading zeros kept in the file. Verify By day groups repeat sessions by student/date, marks actual attendance days only, reports current checked-in and prior missed status, shows zero-hour attendees, preserves per-day counts across pages, and returns the selected day to History.
- Preview/import CSV with exact ID matching, duplicates, invalid rows, stale previews and conflicts; no existing data overwritten. A file whose IDs lost leading zeros shows those rows as invalid, names the matching ID and adds no duplicate students. Test enrollment expiry, closure, link replacement, duplicate submissions and mentor exception review without public roster disclosure.
- Verify identical UUID retries after lost responses commit only once; reject mismatched reuse; recover requests after reload/reconnect and never report false success. Test late old-activation requests and midnight boundaries.
- Verify role permissions, sign-in expiry, deactivation, last-admin protection, pairing expiry, persistent tokens, independent activation and revocation. Deny anonymous attendance, disabled devices and unauthenticated report access.
- Confirm Pi and mobile layouts, real scanner response, full-meeting reliability, independent backup operation, offline shell recovery and no camera permissions. Restore a disposable database backup and check actual release readiness.
- Before enabling future integrations, meet the acceptance criteria in the [Google Sheets sync PRD](GOOGLE_SHEETS_PRD.md). Verify personal checkout hours, including same-day repeat scans; target calculations remain in Sheets.

# Appendix A. Terminology

| Term | Meaning |
| --- | --- |
| Meeting | Calendar day in the team timezone. |
| Attendance event | Immutable scan/check-in/check-out record. |
| Attendance session | Interval starting at check-in, ending at checkout or remaining open. |
| Pending session | Prior-day open session with no review; no credited hours yet. |
| Normal hours | Actual elapsed time from a closed session. |
| Approved hours | Explicitly granted missing-checkout hours. |
| Enrollment | Separate roster data collection, not attendance. |
| Kiosk | Paired browser/device, including portable backups. |

# Appendix B. Implementation baseline

One team-owned repository, npm workspaces, one server and production database. Build and test locally with Docker Compose using synthetic data. See [Development](DEVELOPMENT.md), [Architecture](ARCHITECTURE.md), [Deployment](DEPLOYMENT.md) and [Pilot checklist](PILOT_CHECKLIST.md). Production-specific hostnames and credentials are operational configuration, not public product documentation.

# Appendix C. Performance, connectivity and hosting

## Lightweight kiosk requirements

Separate entry bundles, system fonts, lightweight assets and a kiosk-scoped cached shell. Do not ship administrative libraries, analytics or camera processing in the kiosk. Cache versioned assets immutably; HTML and API data must not be cached by HTTP. No offline roster or report storage.

## Connectivity and offline behavior

Actual API reachability and machine readiness determine service availability. Clear presence on hide, offline or authorization loss; display pending requests and retry on reconnect. No new offline attendance, admin edits or enrollment. Preserve original request IDs.

## Proposed performance acceptance targets

These are targets, not recorded measurements: on a Pi 3B+ with warm backend and healthy Wi-Fi, initially target compressed JS ≤100 KB, CSS ≤10 KB, cached startup ≤500 ms, typical acknowledgement ≤500 ms (under one second is the launch target), idle CPU ≤2%. Measure on actual hardware; prioritize reliable operation over arbitrary budgets.

## Hosting and operations

Prisma Compute and Prisma Postgres are the chosen hosting approach, with Heroku evaluated as fallback. One provider and CI-gated deployment are preferred to minimizing cost alone. Planning budget was $10–15/month, not a price guarantee. Validate runtime support, quotas, cold starts, hosting ownership, encrypted backups and restoration. No artificial keep-alive traffic.

## Deployment and efficiency requirements

CI gates eligible main deployments, migrations and readiness verification. Require green checks before merging; enforce the required status check where repository settings permit. Verify the actual live release and health, not only HTTP success.

Admin has a header reload and notices updates during ordinary use, on resume and periodic checks. The kiosk detects them through existing status/attendance responses (normally within five minutes) rather than extra version traffic. Reload while safely idle only; never discard a draft, pairing or an uncertain scan. Avoid repeated reload loops. Keep dependencies and network/database usage lean without compromising correctness or reliability.

### Paired kiosk test mode

A System Admin starts a 30-minute test on a paired kiosk or stops it early. The same interface accepts sample barcodes by scanner and seven-digit IDs by scanner or confirmed manual entry, even on a paired disabled device. The longer sample badges are scanned, not typed into the seven-digit dialog. Tests exercise the kiosk experience with separate data: no student creation, classroom roster updates, official hours or eligibility effects. Use synthetic IDs during validation; test mode is not a complete end-to-end official attendance test.
