**STARK**

S.T.A.R.K. — Student Time and Attendance Record Keeping

Product Requirements Document (PRD)

Version 2.2 \| December 14, 2026

Revision 2.2: Preferred Prisma hosting, merge-to-production deployment and efficiency through simplicity. Implementation-status notes refreshed December 20, 2026; attendance correction scope revised December 21, 2026 (see §7). Roadmap items remain requirements, not claims of availability.

**Naming conventions:** STARK is the application brand; FRC5892/STARK is the GitHub repository; @stark is the npm workspace namespace. User-facing interfaces are STARK Kiosk, STARK Admin and STARK Enrollment.

# 1. Executive summary

Build a low-maintenance, cloud-hosted attendance and participation-hours system for an FRC team serving up to approximately 100 students, with room to grow. Students use existing school-issued ID barcodes where available; students from other schools receive team-generated numeric IDs and may use custom barcode cards.

The Raspberry Pi acts only as a browser-based kiosk. The centrally hosted application supports rapid scanning, automatic check-in/check-out, a live checked-in list, administrator review of forgotten checkouts, auditable approvals and season/date-range reporting. The same responsive kiosk interface can run on an authorized iPhone or another compatible mobile browser in an emergency. Public QR/mobile attendance is deferred.

The system's most important integrity rule is that students must record their own check-ins. No check-in means no credited hours. Properly checked-out sessions count automatically, while sessions missing a checkout remain pending and contribute zero approved hours until a mentor approves them.

# 2. Goals and success criteria

- Make attendance fast enough for many students to scan one after another at the start of a meeting.

- Use existing barcode scanners and school ID numbers without requiring special scanner drivers.

- Support students who do not have a school-issued ID through custom numeric IDs and optional printable barcode cards.

- Require no software deployment or database maintenance on the Raspberry Pi.

- Provide mentors and school administrators with a practical web-based administration and reporting interface.

- Protect competition-eligibility calculations from inflated hours caused by forgotten check-outs.

- Preserve original scan history and a complete audit trail for missing-checkout approvals and dismissals.

- Support independently activated paired kiosks. Normally use one; a pre-enabled backup can take over without Admin.

Success measures: a student can scan and move on without navigating forms; the next student can scan immediately; missing check-outs are clearly surfaced; only approved hours count toward eligibility reports; and authorized staff can export student and attendance data.

# 3. Users and roles

| **User / role**          | **Needs and permissions**                                                                                                                                                                                             |
|--------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Student                  | Uses barcode or numeric ID at a registered physical kiosk. No student account.                                                                                                                                        |
| Mentor                   | Full team operations: roster, attendance, individual and bulk missing-checkout approvals and dismissals, reports/exports, attendance audit, reporting periods, thresholds and period display selection. No secondary approval. |
| System administrator     | All mentor permissions plus user/role management, kiosk registration/revocation and behavior settings, system configuration and security audit logs.                                                                  |
| Kiosk device             | Registered device; active kiosk submits scans and reads live list, standby reconciles its own requests; no administration.                                                                                            |
| Future QR/mobile visitor | Deferred; no login, limited confirmation only, no live list or reports.                                                                                                                                               |

# 4. Scope

## In scope for the initial release

- Hosted web application with responsive kiosk and administration interfaces. Design the administrator/mentor portal mobile-first because staff will primarily use phones. All core actions must work in portrait at narrow widths without horizontal page scrolling; desktop layouts adapt to available space. Provide readable light and dark palettes, accessible focus states, and touch-friendly controls. Use consistent whitespace and vertical rhythm to group related controls and separate sections, including expanded disclosures. All STARK interfaces use a shared, accessible design system for headings, color, controls, feedback, panels, spacing and focus. Admin and Enrollment follow browser theme; Kiosk remains dark with larger task prompts and a display-appropriate layout. Use primary orange sparingly, neutral secondary actions, and descriptive destructive controls with semantic error colors. Keep Admin reload and sign-out in a compact top-right header action group, with accessible labels and touch targets; show account details below the title row.

- Student directory with unique numeric IDs, official and preferred names, active status and optional graduation year. The optional preferred first name replaces only the official first name in the displayed full name. Student editing previews that full name live when a preferred name is entered.

- Direct Google Sheets roster import and export from Admin, without a CSV download or upload. Keep CSV as an alternative.

- Rapid barcode scanning and manual numeric ID entry.

- Automatic check-in/check-out state handling, multiple sessions per student per calendar day, and cross-day unresolved-session handling.

- Registered, supervised kiosk only: barcode and manual numeric entry, including the same kiosk interface on a registered mobile browser; live checked-in list. No public attendance submission endpoint; temporary public enrollment is separate.

- Mentor review queue for missing check-outs, including individual and bulk hour approvals.

- Named overlapping reporting periods, arbitrary date ranges and configurable participation-hour thresholds.

- Audit history, persistent request recovery, pre-enabled backup kiosks, and downloadable attendance data.

## Out of scope / later enhancements

- Manual creation of attendance for forgotten check-ins and general-purpose attendance corrections, reassignment, direct hour adjustments, voids or reversals (see §7).

- Direct integration with a school student information system unless a supported interface is identified.

- Student self-service accounts or student-facing attendance dashboards.

- Complex eligibility rules beyond a common optional hour threshold per reporting period; public progress lookup and separate kiosk lookup mode.

- Complex meeting scheduling: a meeting is defined as a calendar day, not a separately configured event.

- Public QR/mobile attendance, simultaneous active kiosks and full offline-first processing are deferred; retain source-aware data and concurrency-safe design.

# 5. Core attendance model and business rules

A meeting is a calendar day in the team's configured local timezone. The team typically meets three to four times per week. A student may have multiple attendance intervals on the same day; all intervals belong to that day's meeting.

| **Scenario**                                                           | **Required behavior**                                                                                                                     |
|------------------------------------------------------------------------|-------------------------------------------------------------------------------------------------------------------------------------------|
| **First scan for a student on the current day**                        | Create a check-in event and open an attendance session.                                                                                   |
| **Next scan while the student has an open session on the current day** | Create a checkout event and close that session.                                                                                           |
| **Further scans that day**                                             | Alternate between opening and closing sessions, allowing multiple intervals.                                                              |
| **Rapid duplicate scan**                                               | Ignore or safely reject duplicate submissions within a configurable short interval; do not create extra sessions.                         |
| **Student has an unresolved open session from a prior calendar day**   | Show a warning that prior hours are pending and will not count until approved. Still allow a new check-in for the current day.            |
| **Prior-day unresolved session**                                       | Do not silently close it at midnight or use the new day's scan as its checkout. Keep it pending for mentor review.                        |
| **Properly checked-out session**                                       | Count its elapsed time as normal approved participation time, subject to any future team policy.                                          |
| **Missing checkout**                                                   | Keep the session unresolved/pending. Credit zero approved hours until a mentor approves hours.                                            |
| **Missing check-in** | No session and no credited hours. No retroactive manual attendance entry. |
| **Missing-checkout approval or dismissal** | Preserve original events and record the reviewer, decision time, approved hours and decision type. |

# 6. Kiosk experience and throughput

The kiosk is always available at an HTTPS URL, but attendance and live-list access require a registered device credential. Registration persists across browser and Pi restarts and can be revoked. No local roster database, attendance engine or application deployment is required; browser IndexedDB stores only unresolved submission requests for recovery.

## Barcode and numeric entry

- The existing handheld USB barcode scanner operates as a keyboard wedge: the numeric ID is entered into the focused input and submitted using the scanner’s Enter suffix. Preserve leading zeros. No camera or image decoding is required.

- Manual numeric entry is available for students without a barcode: physical keypad on the Pi and native numeric keyboard on the iPhone. Both use the shared input and attendance request handler.

- After initial URL entry, the kiosk must be usable with a USB number pad alone. Generate the pairing code, check approval, refresh status, or retry from the pad; approval and activation still happen on a separate Admin device. In attendance mode, use digits for the ID, keypad Enter to review then confirm, keypad minus to erase the last digit, and keypad multiply or decimal/Delete to clear or cancel. No pointer, Tab, alphabetic key or Backspace is required. Keep the scanner's recognized Enter suffix separate from manual confirmation; ignored or repeated Enter must not turn a manual lookup into a confirmation. Keep an empty Enter harmless in attendance mode. Preserve touch and ordinary keyboard controls.

- After a successful scan, the input is immediately ready for the next student; no confirmation button or page reload is required.

- Show a brief, high-visibility confirmation with student name, action (CHECKED IN / CHECKED OUT), and timestamp.

- Accept check-in for a valid numeric ID not yet on the roster at the registered active kiosk. Capture attendance under that exact ID without requiring a name or enrollment first. The same ID can check out normally. Show “Checked in · Details pending” or “Checked out · Details pending” after the server confirms the transaction, without showing the full ID on a shared display.

- Distinguish a new ID from a known inactive student, a malformed ID, a duplicate scan, a network failure, or prior-day pending attendance. Do not treat an inactive ID as new or reactivate it through attendance.

- Use configurable confirmation duration and optional distinct sounds for check-in, check-out, and errors.

- Automatically recover input focus after each scan and after transient UI updates.

- Display the current checked-in list and count, using preferred first name when provided. Refresh automatically and adapt columns for large meetings. Never display hours or rankings in the persistent list.

Manual entry requires a read-only identity lookup and explicit confirmation of the proposed check-in/out before submission. Confirm the displayed name for a known student, or the entered ID when no name is available. An unconfirmed lookup creates neither an identity nor an attendance record. Cancel or timeout records no attendance. Revalidate identity and action on submission; changed state requires renewed confirmation.

Use one text input with numeric input mode; no custom keypad. Configure a scanner prefix if supported; otherwise use explicit manual mode and never bypass confirmation for ambiguous input. A new recognized scan cancels an unconfirmed manual entry. Proposed confirmation timeout: 15 seconds.

## Individual checkout progress

- After successful checkout only, briefly show the student’s own approved hours, target, remaining hours, progress bar and requirement-met status for selected active reporting periods. Each display element is configurable. No rankings, relative hours, percentiles or comparisons.

- A new scan immediately replaces the confirmation; the input remains ready. Return automatically to the standard kiosk display after a configurable duration (proposed default: five seconds). No separate View My Hours mode, public progress page or student authentication.

## Physical installation

Use the existing Raspberry Pi 3B+ (minimum supported hardware), monitor, handheld USB barcode scanner, physical numeric keypad and Wi-Fi. The Pi runs a browser only. Automatically launch Chromium in full-screen kiosk mode after boot and power recovery, retain credentials and disable screen sleep. Proposed physical installation guidance: passive 3D-printed scanner stand, keypad holder, ventilated Pi/monitor mount and cable strain relief as appropriate. Hands-free scanning depends on scanner capability; PETG is suggested, not required. No custom electronics or firmware. Document setup and replacement steps; confirm scanner model and mounting dimensions before designing parts.

## Deferred QR/mobile attendance (not in initial release)

Future release: fixed, reusable QR URL; mobile-friendly numeric ID entry; no student account; optional remember-ID stored locally with ability to change it; one-tap submission after initial entry. Use the same attendance engine, confirmations and prior-day warnings. No rotating QR, location logging or network restrictions. Record QR/mobile source on every event independently. Public mobile access must never reveal the live list, count, roster, reports or history; return only minimal confirmation. Rate-limit submissions and invalid-ID attempts, accounting for shared school networks. Accept the trust-first residual risk of ID sharing. Revisit location auditing only if abuse warrants it and school approval is obtained.

## Independent kiosk activation

Multiple registered devices are allowed, including a Raspberry Pi and an iPhone backup. Normally only one kiosk is in use. System Administrators enable or disable paired devices individually in Edit kiosk. A pre-enabled backup needs no Admin action during failover; a standby backup must first be activated. Active kiosks share the same meeting attendance and roster. New offline scans remain out of scope.

## Responsive kiosk on mobile devices

- A system administrator may pre-register an iPhone or other compatible browser as a standby kiosk using the existing pairing workflow. Use the same kiosk URL, frontend bundle, input/request flow, pairing, activation, permissions and recovery behavior as on the Raspberry Pi; mobile is a responsive layout of the existing kiosk, not a separate kiosk product, page, or device mode. Support cellular or Wi-Fi, native numeric keyboard and touch submission, readable confirmations and current checked-in names/count when active. Prioritize the Pi monitor and rapid handheld scans; adapt the same UI to narrow portrait and landscape widths without horizontal page scrolling, keeping all essential actions reachable. No native app is required.

- Support a handheld USB HID keyboard scanner on the iPhone if compatibility testing succeeds, using a suitable data adapter if needed. Manual numeric entry is the required fallback. Camera and webcam barcode scanning are excluded from project scope, including planned future enhancements; no camera permissions, decoding libraries or camera settings. Guided Access is optional. Keep human administration and kiosk credentials isolated; separate web origins remain a proposed approach.

- The administration portal shows registered devices, Active/Disabled/Revoked state, current activation, last seen and per-device actions. Activation creates a new activation ID.

## Network connectivity and request recovery

Attendance operations are online-only; a previously loaded kiosk can open its cached shell offline. Wi-Fi is generally reliable, with occasional captive portals handled by the team. Check actual backend reachability, validate expected API responses, detect unexpected redirects or HTML responses, and reconnect automatically. Never show or play success until the backend confirms the transaction.

- If already offline, reject new scans locally with a clear unavailable message. Do not accumulate new offline attendance events. If connectivity fails during submission, retain the original request and show “Attendance unconfirmed — saved for retry.”

- Persist a UUID and immutable request payload in IndexedDB before dispatch. Include numeric ID, originating kiosk identity, server-issued activation ID and device scan timestamp. Recover pending requests after browser/Pi restart and retry automatically when connected. Remove local pending data only after a definitive server outcome; minimize retained student data.

- A repeat scan for a student with an unresolved request retries the same UUID, not a new toggle. Other students may scan independently while connected. Serialize unresolved requests per student; late responses must not replace a newer student’s on-screen confirmation.

- Distinguish confirmed, unconfirmed and explicitly rejected outcomes. A timeout is never a rejection. Show pending count and reconnection status; do not represent stale live-list data as current.

## Proposed kiosk defaults

Configurable confirmation duration: 5 seconds; duplicate cooldown: 5 seconds per student; adaptive live-list refresh (5 seconds during active attendance); distinct audible feedback enabled; checkout progress enabled; automatic reconnection enabled. These defaults remain subject to usability testing. List names alphabetically; next scan replaces the confirmation immediately. Audio setup must account for browser autoplay restrictions.

# 7. Missing-checkout approval and hour policy

The team intentionally makes recording check-in and checkout a student responsibility. Mentor approval is available only for an existing unresolved check-in, not as a substitute for checking in. Students who check out correctly receive accurate elapsed-time credit. A forgotten checkout is not automatically estimated from the next scan or from midnight; it remains pending until reviewed.

## Individual approval

- Provide a dedicated Pending tab directly after Hours for Mentors and users with the System Administrator role, with a pending count in the tab and a collapsed Review audit below the queue. Include decisions and reviewer details in the audit. Show the student, meeting date, exact check-in time, and all earlier completed sessions on the same day so a mentor can distinguish a stray re-scan after checkout from a real second session. Do not open a review for the current meeting day.

- Let mentors mark a stray check-in as a zero-hour decision; keep the original check-in and the reason, reviewer, and decision time in Resolved.

- A mentor reviews the student's claimed participation and enters the number of hours to credit. The quick-selection range should be 1–8 hours.

- Store the mentor-approved hour amount separately from raw scan timestamps. Where the student's claimed amount is captured, retain it separately from the approved amount.

- Approval does not need to invent or enter an exact checkout timestamp; the policy is to approve a number of hours.

## Bulk approval

- Allow mentors to select multiple pending sessions and apply one approved-hours value to all selected sessions.

- Provide a fast one-hour bulk approval option for routine cleanup after mentors remind students to check out.

- Require an explicit confirmation before applying a bulk action and show the number of sessions/students affected.

- Record the approving mentor, timestamp, chosen hours, affected sessions, and that the action was a bulk approval.

## Counting rules

- A student who did not check in receives no credited hours for the missed interval. Enrollment or appearing on the roster does not establish attendance.

- Pending sessions contribute zero approved hours.

- Correctly checked-out sessions contribute exact elapsed time automatically; sum unrounded durations and display hours to two decimal places. Use unrounded totals for threshold comparisons.

- Mentor-approved missing-checkout sessions contribute the approved number of hours, not an inferred elapsed duration.

- Reports distinguish normal elapsed hours, mentor-approved missing-checkout hours, unresolved session counts (not estimated hours), and total approved hours.

- Approval or dismissal must not erase or rewrite original scan events. The review decision is recorded separately and cannot be edited or reversed in v1.

## Attendance corrections

**V1 scope decision — December 21, 2026.**

- **Decision:** No check-in means no credited hours. Mentors can approve hours for a genuine prior-day open session with a missing checkout, individually or in bulk, or dismiss a stray check-in for zero hours. Do not add an admin form or API for creating missed check-ins or sessions, changing completed sessions, reassigning scans, directly adjusting totals, voiding records, or revising/reversing decisions in v1.

- **Justification:** Checking in is a minimal student responsibility and forgetting to do it should have a consequence. Missing-checkout review already handles the routine attendance exception. Other cases (wrong ID, accidental completed checkout, or mistaken approval) are expected to be infrequent; a general correction workflow would add complexity, administrative effort and opportunities to inflate eligibility hours without demonstrated need.

- **Future reconsideration:** Revisit narrowly scoped corrections only if real operational exceptions justify them. Preserve original scans and review decisions; any future correction must be separate, append-only, reasoned and auditable, with checks against double credit. Never silently fabricate a check-in or checkout. Roster identity/detail fixes, pending-review dismissals and safe replay of recorded scan requests are not general attendance corrections.

# 8. Administration and reporting

## Student roster

- Import CSV with column mapping for numeric ID, first/last name, preferred name, graduation year and active status.

- Preview additions, updates, unchanged rows and conflicts before committing. Match existing students by numeric ID; flag duplicates and invalid rows. Leave students absent from the CSV unchanged.

- Authorized mentors can complete names and other roster fields after a student's first check-in. Match by exact numeric string, including leading zeros. Keep original timestamps, check-in/out events and the audit trail; don't create a second identity or match by name alone.

- Treat unnamed attendance as awaiting identification in Admin. Once a mentor identifies the student, apply the normal attendance and eligibility rules to the captured history. Identification does not approve missed checkout or award extra hours.

- Team-generated IDs are deferred; current HISD students generally already have school-issued IDs.

- Provide searchable, sortable, filterable roster with quick editing of names and other fields; bulk activation/deactivation. Preserve attendance history when names or IDs change using a permanent internal student key. No routine permanent deletion.

- Export the roster to CSV.

- Provide manual add-student and ID replacement workflows with uniqueness validation; audit roster changes.

- First roster increment: dedicated Students navigation within Admin for both admin roles, local search/sort/status filtering, individual add/edit/deactivation/reactivation and per-student change history. Users and Kiosks sit under the System Administrator-only Settings tab. Users contains account management and the security audit and remains the default for the System Administrator role; Kiosks contains devices, their audit history and the pairing URL. Hours, Pending and Students are top-level tabs for both roles. Students, Users and Kiosks use the active tab as the visible section title. Add sits below the tabs. The header Reload refreshes the app and preserves the active tab. The Users and Kiosks lists retain accessible names without separate visible headings. Add opens a modal with an Add submit button; closing a dirty form requires confirmation. Student edits remain inline. Kiosk device actions share one button row, with Revoke marked as destructive. CSV workflows, generated IDs and bulk changes follow separately. No school affiliation or arbitrary metadata field.

## Self-service enrollment

Enrollment can fill in roster details earlier, but it is not required for first check-in and unknown-ID capture does not enroll anyone.

Mentors create named temporary enrollment sessions with unique random QR URLs, expiry from 1 to 168 hours (24 by default), early closure, and concurrent sessions. The Students tab lists currently open sessions, each session’s closing time and the number of distinct students who completed enrollment, with direct access to enrollment management. Counts include accepted unchanged submissions and approved reviews, but not pending, rejected or duplicate submissions. Enrollment reviews stay visible on Students even after their session closes, with direct access to the review queue. The management dialog uses the shared collapsed audit pattern to display recent submissions. Graduation year uses the same dropdown in public enrollment and both staff forms; public enrollment offers the current class through five years ahead, staff also have recent past and existing historical years, and Student add/edit retains the optional value. In Students → Enrollment, mentors can copy the link, download the QR as PNG, or use native Share where available. A replacement link invalidates the previous link. Students use their own phones without accounts. QR enrollment is independent of attendance kiosk activation.

Collect numeric student ID, first and last name, optional preferred name and graduation year; team-issued ID requests are deferred. Do not collect school affiliation anywhere, including CSVs.

Automatically activate new nonconflicting IDs. Identical existing active records require no change. If a submitted ID exactly matches an unnamed attendance identity, let the student fill in and submit the missing details; put the submission in the mentor's review queue rather than rejecting it as a duplicate. On approval, complete the same identity and retain all attendance. An ID alone is not proof that the submitter owns the existing history.

Existing record edits, inactive reactivation, and suspected duplicates require mentor review. Never overwrite existing records automatically. Mentors can approve, edit and approve, or reject, with current roster details alongside submitted fields and audit history. Use the same public receipt regardless of whether the ID is new, named, or unnamed; do not reveal existing details or attendance.

Public responses disclose no existing roster details; rate-limit submissions, validate fields, and prevent duplicate creation atomically. Mentors monitor submissions and review exceptions even after closure. Enrollment cannot submit attendance or retrieve hours.

## Admin dashboard

- Today’s attendance and currently checked-in students; registered physical kiosks also show a live list and count, refreshed automatically.

- Pending missing-checkout count and direct access to review.

- Student directory; individual completed-session drill-down is a later enhancement.

- Named reporting-period totals, arbitrary date-range reports and threshold progress.

- Missing-checkout approval and dismissal audit history; general adjustment history is deferred.

- Import/export tools; system configuration is restricted to system administrators.

## Direct Google Sheets import and export (planned)

Discovery only. No Google-side scripts or add-ons. An external pull would need an approved authenticated client; do not publish student data or put credentials in a Sheet formula or URL. The [STARK reporting preview](attendance-integration-api.md) does not implement external auth or Sheets.

- Authorized staff can select a Google spreadsheet and worksheet they can access. Import roster data directly into STARK and export roster data, attendance, and filtered reports directly to the selected worksheet. These are staff-initiated actions. They are separate from the published attendance view described below.
- Preview roster additions, updates, and conflicts before applying changes. Match by numeric student ID as text, preserving leading zeros, and keep existing attendance history attached to the student. Do not clear existing fields just because a source cell is blank.
- Show the destination and warn before replacing existing cells. Do not make a sheet public, change sharing permissions, or write to other worksheets. Use only the Google permissions needed for the selected sheet and keep import and export access behind Admin roles.

## School administrators: shared attendance Sheet (planned)

**User story:** As a school administrator, I want up-to-date attendance in a shared Google Sheet so I can see who attended without signing in to another system.

- An authorized STARK administrator configures a one-way publishing connection to a designated worksheet in a school-approved shared spreadsheet. School administrators view it using their existing Google access, with no STARK account or separate sign-in. STARK does not grant access, publish the Sheet publicly, or change its sharing settings.
- Refresh the configured attendance view automatically to an agreed freshness target. Include check-ins, checkouts and subsequent missing-checkout approvals/dismissals within the configured scope. Exclude kiosk test scans and publish only the fields the school needs; omit student IDs, audit details and unrelated reporting data by default.
- Show the last successful refresh time and its timezone in the worksheet. On failure, preserve the last successful data, do not advance the timestamp, and surface the failure in STARK. Retrying must not duplicate rows or overwrite other worksheets.
- STARK remains the source of truth. Edits in the shared reporting Sheet never change official attendance. Manual Google Sheets import/export remains available separately.

### Configure and authorize Sheets without redeploying

- In Admin, a System Administrator can connect Google, select and validate a spreadsheet, select a worksheet, replace the destination, reconnect an expired grant, and disconnect. Save the destination, refresh settings, and connection status as runtime configuration. Switching or disconnecting stops writes to the old destination. Initial OAuth application setup is separate; routine configuration changes do not require new environment variables, a restart, or a deployment.
- Preferred design: separate Sheets consent from STARK sign-in. Evaluate Google Picker with the Sheets API and the per-file `drive.file` scope under the school’s Workspace policy. Google grants access to the spreadsheet file, not an individual worksheet; STARK must enforce the selected worksheet in every read or write. Do not request access to an entire Drive or use domain-wide delegation for this feature.
- For scheduled publishing, use a school-approved durable Google connection with server-side OAuth offline access. Store refresh credentials encrypted in server-only storage; never expose tokens in the browser, logs, or audit records. Limit access to the publishing process. On revocation or expired authorization, mark the connection as needing reconnection and stop future writes until authorized again, without changing STARK sign-in.
- Audit configuration changes and show the latest successful refresh and any reconnect requirement in Admin. Do not serialize or log student data as part of credential status and error reporting.

### Secure access for integrations

- Give every API operation an explicit server-side access policy. Keep public endpoints limited to intentional entry points (such as health and pairing initiation). Admin sessions and paired kiosk credentials keep their existing permissions. A new integration credential must never inherit either principal’s access.
- If an approved external client needs to pull data, expose a dedicated read-only endpoint for the minimum approved report. Allow a machine credential only on explicitly enabled operations, scoped to the intended feed and data. Deny missing, expired, revoked, or wrong-scope credentials; verify authorization on every request. Do not allow report credentials to list students, read audits, change attendance, or reach other Admin or kiosk endpoints.
- Let System Administrators issue, expire, rotate, and revoke scoped credentials without a redeploy. Show the secret only on creation, store only a verifier for opaque credentials, require HTTPS and an Authorization header, and keep secrets out of URLs, logs, audit entries, formulas, and public caches. Record scope, creator, expiry, last use, and revocation without logging response data. Rate-limit per credential and test denied paths as well as successful reads.
- For Sheets, prefer STARK’s direct, file-scoped Sheets API publishing if the school approves. Do not require Apps Script, an add-on, or a scheduler in Google. Native [IMPORTDATA](https://support.google.com/docs/answer/3093335) accepts a URL, not an authorization header, so it is not an approved way to pull private attendance. If policy mandates pulling, first identify a school-approved client that can authenticate with a header and write the approved results to Sheets. Do not put bearer credentials in a formula or make the report public to enable it.


## Required reports

- Student participation report: normal approved hours, mentor-approved missing-checkout hours, unresolved session count, total approved hours, and meeting/session counts.

- Reporting-period report: student totals, optional target, remaining hours and requirement-met status; sortable and filterable by administrators. Preserve access to historical periods.

- Date-range report: same metrics for any selected inclusive start and end dates in Central time. The Hours tab defaults to the current month through today. Keep active students visible even if they have zero hours, and retain inactive students with attendance in the selected period. Dismissed scans do not count as participation. A current-day open check-in does not count as a missed checkout.

- Exception report: unresolved sessions and students with repeated missed check-outs.

- Audit report: original check-in and checkout sources independently, kiosk ID, missing-checkout approvals and dismissals, actor, timestamp, affected student/session, credited hours and decision type. Filter by source and include source fields in CSV exports.

- Direct Google Sheets and CSV export for all major reports; Excel-compatible downloads are acceptable.

## Reporting periods and thresholds

- Mentors and system administrators create named periods with inclusive start/end dates in team timezone and an optional common hour target. Periods may overlap (e.g., school year and competition season); attendance is independent of periods and never reset. All students share the same target for a given period.

- Mentors and system administrators explicitly select periods for kiosk display and configure display order. Only selected periods active on the current local date appear; completed targets remain visible until the period ends. One to three visible periods is a suggested usability guideline.

- Count only approved hours toward targets. Show individual totals, remaining hours (minimum zero) and met status. Administrators may compare, sort, filter and export student progress; no relative comparisons on student-facing screens. Thresholds are participation-hour indicators, not a complete competition eligibility determination.

- Audit changes to reporting periods, thresholds and display selection with actor, time and previous/new values. Recalculate progress from existing attendance without rewriting attendance records.

- Daily attendance reports and historical named periods remain accessible; arbitrary date-range reports work across period boundaries.

# 9. Technical architecture

Use a single production application and managed PostgreSQL database. Local development and hardware testing use Docker Compose with synthetic data; no hosted staging environment. GitHub Actions checks gate automatic deployment from main.

| **Layer**          | **Preferred approach / requirement**                                                                                                                                                     |
|--------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| **Hosting**        | One production application; HTTPS; no hosted staging.                                                                                                                                    |
| **Deployment**     | GitHub automatic deployment after required CI checks; Docker Compose locally.                                                                                                            |
| **Frontend**       | React + Vite; React Admin open-source mentor portal; separate lightweight kiosk bundle.                                                                                                  |
| **Backend**        | TypeScript / Express REST API; server-side attendance rules.                                                                                                                             |
| **Database**       | Managed PostgreSQL with Prisma ORM and reviewed versioned migrations.                                                                                                                    |
| **Authentication** | Google OAuth with approved email allowlist; fixed mentor and system administrator roles; backend named permissions.                                                                      |
| **Kiosk access**   | One-time pairing; persistent opaque device credential, hashed server-side, no scheduled expiration; restricted and immediately revocable.                                                |
| **Import/export**  | Direct Google Sheets roster import and roster/report export; CSV remains available.                                                                                                                                             |
| **Time handling**  | Store timestamps consistently (UTC recommended); calculate calendar-day boundaries in configured team timezone.                                                                          |
| **Reliability**    | Database backups, server-side validation, transaction-safe attendance changes, and clear offline/network error feedback. Online-only attendance with persistent unresolved request recovery and kiosk shell fallback. |

Minimize total code ownership, not package count alone. Prefer mature open-source frameworks and packaged components over handwritten generic functionality; avoid overlapping dependencies and paid library features. Keep kiosk bundles independent of administrative libraries. Detailed implementation choices are maintained in the companion [Technical Design Document v0.6](ARCHITECTURE.md); versions and integrations require validation.

## Idempotent scan transaction contract

The synthetic browser pilot connects the barcode transaction to the kiosk when explicitly enabled. It accepts only the two reserved test IDs and is off in the normal production configuration. Device-scoped Test mode accepts both sample barcodes and numeric student IDs, by scan or manual confirmation. Test scans do not create student records or affect live attendance or eligibility. Official kiosk acceptance of real student IDs remains gated; Pending checkout review is available for official records.

A barcode request expresses a toggle; manual requests bind the confirmed identity and proposed action. The server determines the action from authoritative attendance state. Commit the request outcome and attendance event/session transition atomically in one database transaction. Enforce a unique request UUID, bind it to its original payload and authenticated kiosk, and reject mismatched reuse. Concurrent retries must wait for or retrieve the same committed outcome.

On retry, look up the original request before evaluating current attendance state or duplicate cooldown. If already committed, return the original action, timestamp and outcome without toggling again. If no outcome exists and the transaction failed or never arrived, process only if still eligible. If from a previous activation, stale, crossing a meeting-day boundary, or potentially conflicting with intervening administrative changes, record a review-required outcome without changing attendance. A future, separately designed stale-request review workflow may use recorded evidence and audit decisions; general manual corrections and backfilling a forgotten check-in are out of v1. The exact staleness threshold and conflict detection policy remain implementation decisions.

## Kiosk failover and transaction reconciliation

- Each scan request retains its original UUID, authenticated kiosk ID, server-issued activation ID, device scan time and server receipt time. Bind the immutable payload to the originating device and activation; derive device identity from authentication, not a browser-supplied ID. Validate activation ownership server-side.

- Serialize activation changes with attendance transactions so a scan either commits under that device’s activation before deactivation or is handled as a delayed request afterward. Enforce at most one open activation per device at the database level.

- For a previously committed request, return its original outcome without toggling, even after failover. For an unseen request from the current active activation, apply normal eligibility and staleness rules. For an unseen request from a closed activation, record review-required without changing attendance. Repeated review requests return the existing review status. Revoked credentials cannot authenticate.

- Standby kiosks may reconcile outstanding requests from their own previous activations but cannot create new attendance transitions. A client cannot prove an unseen request was actually scanned before failover; treat its reported timestamp as untrusted evidence and rate-limit reconciliation. Never reissue a pending request under another kiosk or activation.

- Mentor review shows student, originating kiosk, activation, device-reported scan time, server receipt time, reason and relevant attendance history. Intended action remains undetermined until reviewed. A future stale-request review workflow must preserve the original request and prevent duplicate credit; it is not authorization to create attendance for a forgotten check-in.

- The server cannot discover requests that never reached it while the original device remains offline. Preserve local pending requests across standby transitions and authentication failures; authorized recovery for revoked devices remains an implementation decision.

## Offline-first extension boundary

Keep kiosk UI, request persistence, transport and attendance domain logic separate. Use a versioned API, immutable events, stable UUIDs, kiosk identifiers, device occurrence and server receipt timestamps. Server time remains authoritative at launch; device time is diagnostic and helps identify stale requests, not automatic backdated credit. Future offline-first work would extend the existing shell-only worker with separately reviewed data and sync behavior. Offline roster, local attendance processing, persistent outbox, batch synchronization and reconciliation are not implemented. These are not launch deliverables. Future local data protection and clock/order conflict handling require explicit design.

# 10. Data model (initial proposal)

| **Entity**                      | **Key fields / purpose**                                                                                                                                                                                                                                            |
|---------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| **Student**                     | Permanent internal ID, unique numeric student ID, official first/last name, optional preferred name, optional graduation year, active status, timestamps.                                                                                                           |
| **AttendanceEvent**             | Immutable ID, student, event type, server timestamp, meeting-day key, source (kiosk barcode/manual, future QR/mobile; admin-entered events deferred), kiosk ID if applicable, admin actor if applicable, idempotency key. Device occurrence and server receipt timestamps where applicable. |
| **AttendanceSession**           | ID, student, meeting date, check-in event, optional checkout event, status (open/closed/pending/approved), calculated elapsed duration where applicable.                                                                                                            |
| **HourApproval / AttendanceReview** | ID, existing session, approved hours, individual/bulk approval or zero-hour dismissal, mentor identity, timestamp and decision type; general adjustment/reversal model is deferred. |
| **AdminUser**                   | Stable Google identity, approved email, name, active status, role (MENTOR or SYSTEM_ADMIN); retain identity for audit.                                                                                                                                              |
| **KioskDevice**                 | ID, label, credential hash, active status, registration/revocation actor and time, last seen. Multiple registered devices; separate activation history and revocation.                                                                                              |
| ReportingPeriod / Configuration | Named reporting periods with inclusive dates, optional common target, kiosk visibility and display order; separate team timezone, duplicate-scan interval and display configuration.                                                                                |
| ScanRequest                     | Unique UUID, immutable submitted ID/payload, kiosk ID, activation ID, device scan time, server receipt time, terminal outcome (check-in/out, rejection or review required), linked event/session and original response. Atomic with attendance transition.          |
| KioskActivation                 | Server-generated ID, kiosk ID, opened/closed timestamps, activating/closing actor, reason; at most one open activation per kiosk. Scan requests reference original activation.                                                                                                |

The exact schema may change during implementation. The key design constraint is preserving raw attendance events independently from derived sessions and approved participation-hour totals.

# 11. Security, privacy, and auditability

- Use HTTPS for all public traffic.

- Require Google authentication and an approved email allowlist for human users; no self-registration. A successful sign-in starts a fixed 24-hour STARK Admin session by default, or a seven-day session when staff explicitly check “Keep me signed in” on a device they do not share. Activity does not extend either session. Center the STARK Admin wordmark and sign-in controls together vertically and horizontally on the signed-out screen, allowing scrolling on short screens. Keep Reload in the top-right corner. Sign-out and account deactivation revoke access immediately. Let Google decide when it needs to show its account picker. Fixed roles: MENTOR and SYSTEM_ADMIN. System administrators inherit all mentor permissions and alone manage access and technical settings. Enforce named permissions on every backend operation; hiding UI controls is not authorization. No custom roles or approval hierarchy.

- Separate revocable kiosk credentials from human credentials. Only the active kiosk may submit new scans and retrieve live names/count and checkout progress. Authenticated standby kiosks may reconcile their own pending requests and retrieve original outcomes; no new attendance toggles or live-list access. No anonymous attendance submission.

- Do not expose roster browsing, reports or historical attendance through kiosk or future public mobile interfaces. Only the active kiosk and authenticated mentors/system administrators may retrieve the current checked-in list. Individual threshold progress is returned only for the student completing checkout; no separate lookup endpoint.

- Validate and normalize numeric IDs; avoid exposing unnecessary student information on shared screens.

- Use database backups and document a restore procedure.

- Keep an audit trail for missing-checkout approvals, dismissals, roster edits, imports and administrative changes. Preserve immutable original events; any separately approved future correction must be an append-only adjustment. Store source independently for check-in and checkout: kiosk barcode, kiosk manual or future QR/mobile. Record the originating kiosk ID and reviewing mentor identity where applicable.

- Use transaction-safe updates and idempotency protection to handle repeated or simultaneous scans.

- Define data retention and access policies with the school/team before production use, especially because student information is involved.

## Human access management

- System administrators add, deactivate and assign roles to authorized Google accounts without deployment. Deactivation or role changes take effect on subsequent authenticated requests, including existing sessions. Preserve historical actor identities and audit every access/role change.

- Allow multiple system administrators; prevent demotion or deactivation of the last active system administrator, including concurrent changes. Mentors may independently approve or dismiss prior-day open sessions, including bulk approvals; no system administrator approval is required. General corrections and retroactive attendance creation are out of v1 scope.

- Mentors manage reporting periods, thresholds, display selection and order. Only system administrators configure kiosk behavior (timing, sound, duplicate protection and technical settings), register/revoke devices, manage users and view security logs.

## Kiosk registration and credential lifecycle

- Unregistered kiosk opens the hosted setup page and obtains a temporary, single-use pairing code valid for 10 minutes. A system administrator signs in on a separate device, enters the code and assigns a kiosk name. Bind the pairing to the initiating browser; rate-limit attempts and prevent replay. Once a code has been generated, complete pairing automatically when the browser receives administrator approval through its existing status cycle or resumes from another app. Show a compact status badge next to the kiosk title: a high-contrast filled green Active badge only after a successful active authorization check, amber Standby/Pairing, neutral Checking/Setup required, red Offline when the application cannot be reached or the browser reports disconnection, and red Unavailable for a failed service response. Offline overrides the last known activation and reconnect requires a successful API response before green is restored. Use existing status checks and browser events, skip network polling while the browser reports offline, and do not allow a reload when known offline. Future pending/recovering attendance and updates use temporary feedback, rather than replacing the activation badge. Retain explicit text, never rely on color alone; allow wrapping on narrow screens. Show a labeled spinner during approval and standby activation waiting states, offer a manual Check approval option, and automatically advance when the administrator approves and activates the device. Use the existing poll loop with a five-second cadence while pairing and during the initial standby activation window, then return to normal cadence. Respect reduced-motion preferences. Activation remains a separate system-administrator action; refresh status on resume without a page reload. Never enter human administrator credentials on the Pi.

- Issue a cryptographically random opaque token in a persistent Secure, HttpOnly, SameSite=Strict cookie over HTTPS. Store only its hash server-side; validate registration, revocation and activation permissions on every kiosk API request. Protect state-changing requests against cross-site submission. Do not expose credentials in URLs or logs.

- Device credentials have no scheduled server-side expiration or mandatory rotation. Transparently renew browser cookie lifetime during authenticated operation as needed. Reboot, deployment and network recovery require no human sign-in when the cookie remains intact. Clearing browser data requires pairing again.

- Registration and activation are independent. Registering a backup does not revoke or deactivate the current kiosk. System administrators change only the selected kiosk’s status; every activation receives a new server-generated ID. Revocation is effective on subsequent requests; return revoked kiosks to setup. Retain original kiosk IDs and audit registration, activation, deactivation and revocation.

- Show device name, Active/Disabled/Revoked status, registration and last-seen time in system administration. Edit kiosk allows renaming, enabling, disabling, and revoking. Test mode stays on the list and does not replace the status badge. Do not silently discard unconfirmed scan requests on authentication failure or revocation. Preserve them for authorized recovery or audited mentor review; never blindly resubmit under a replacement identity.

- Device credentials establish possession, not physical location or hardware identity. Hardware certificates, IP restrictions, GPS and mutual TLS are not required. Future offline authorization and revocation policy are deferred.

# 12. Non-functional requirements

- Fast response: successful kiosk scans should be acknowledged quickly enough to sustain a line of students; target a typical response under one second under normal connectivity.

- Availability: hosted service should be available whenever the team meets; kiosk should clearly indicate when it cannot reach the server.

- Usability: kiosk interface must be readable from a standing position at a monitor and usable without a mouse.

- Compatibility: Chromium on Raspberry Pi 3B+ (1 GB RAM), standard USB keyboard-emulating handheld scanners and responsive Safari on iPhone for authorized backup kiosk operation. Keep the frontend lightweight with minimal animations and background processing. No camera processing or decoding dependencies. Public mobile QR attendance is deferred.

- Scale: support at least 100 active students with modest growth; typically one kiosk in use at launch.

- Maintainability: no kiosk-side application deployment; centralized configuration and server-side logic.

- Correctness: attendance transitions and request outcomes must be atomic; retries must not cause a second toggle.

# 13. Open decisions / items to confirm during implementation

- Confirm the team's official timezone (assumed to be the team's local timezone; likely America/Chicago, but must be configurable and verified).

- Confirm kiosk timing, sound and duplicate-scan defaults through usability testing; confirm stale-request threshold, conflict detection and review workflow. Recovery remains online-only. Pre-enable backups to avoid Admin intervention during failover.

- Confirm whether the 1–8 hour approval selector uses whole hours only or allows fractional hours.

- Confirm whether claimed hours are entered by the mentor as the approval amount or captured separately before the mentor selects the approved amount.

- Defer general correction UI and validation until actual operational exceptions justify reopening the decision in §7.

- Confirm initial approved Google accounts, initial system administrator bootstrap and account recovery process.

- Validate implemented pairing/API rate limits and browser cookie renewal on hardware; determine the revoked-device pending-request recovery procedure in the attendance phase. Pairing workflow and non-expiring server credentials are agreed; QR/mobile is deferred. Test the existing handheld scanner on iPhone with a compatible data adapter if needed, including power, leading zeros and Enter suffix; manual numeric entry is required regardless of the result.

- Confirm retention period and who is authorized to access student attendance records.

- Confirm whether importing historical attendance from Google Sheets is needed in addition to roster import. Historical attendance import is not assumed; it requires separate reconciliation rules to avoid double-counting hours.

- Confirm actual reporting-period names, dates, targets and display selections with administrators; periods may overlap.

- Confirm the shared attendance Sheet’s required fields, reporting scope, refresh target, destination owner, and approved school audience before enabling automatic publishing. Confirm the school Workspace allows the proposed per-file authorization and identify a custodian for the Google connection.

# 14. Phased delivery plan

| **Phase**                     | **Deliverables**                                                                                                                                                                                                                      |
|-------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| 1\. Foundation                | First validate Prisma hosting, PostgreSQL, custom domain, CI-gated merge deployment and migrations; then establish workspaces, frontend shells, local development and hardware performance baseline before attendance implementation. |
| 2\. Authentication            | Google login, fixed roles, pairing, activation and revocation.                                                                                                                                                                        |
| 3\. Roster                    | Student management, generated IDs, roster preview/import/export via Google Sheets or CSV.                                                                                                                                                                         |
| 4\. Attendance engine         | Atomic transactions, duplicate suppression, manual confirmation, retries and integration tests.                                                                                                                                       |
| 5\. Kiosk                     | Scanner, live presence, checkout progress, network recovery and iPhone failover.                                                                                                                                                      |
| 6\. Enrollment                | Temporary QR sessions, automatic enrollment, exception review.                                                                                                                                                                        |
| 7\. Attendance administration | Missing-checkout approvals, bulk operations, stray-check-in dismissals and audit; general corrections and reversals deferred.                                                                                                                                                                         |
| 8\. Reporting                 | Overlapping periods, thresholds, dashboards, direct Google Sheets or CSV exports, and an automatically refreshed shared attendance Sheet for school administrators.                                                                                                                                                                          |
| 9\. Production readiness      | Hardware tests, security review, backups, recovery and documentation.                                                                                                                                                                 |

# 15. Acceptance criteria

- A student with a school barcode can scan and be checked in without clicking a submit button, even if the ID is not yet on the roster.

- An unnamed student can check out with the same ID. An authorized mentor can later attach roster details to the exact ID and see the original attendance history. A known inactive ID cannot start a new provisional identity.

- A student without a barcode can enter a numeric ID, confirm identity and intended action, and check in/out.

- After a successful scan, the kiosk is ready for the next student without a page reload or manual reset.

- A second scan during an open same-day session checks the student out; subsequent scans can start additional same-day sessions.

- A prior-day unresolved session triggers a clear warning but does not block a new day's check-in.

- An unresolved session contributes zero approved hours until mentor approval.

- A mentor can approve a pending session with a value from 1–8 hours.

- A mentor can apply a common one-hour approval to multiple selected pending sessions in one confirmed bulk action.

- All approvals and dismissals retain an audit record and do not delete original scan events.

- Reports distinguish elapsed approved hours, mentor-approved missing-checkout hours, unresolved session counts and total approved hours.

- Roster import detects duplicate numeric IDs and provides actionable validation feedback.

- Concurrent retries cannot create contradictory attendance states; unauthorized devices cannot submit attendance or retrieve the live list.

- Authorized staff can import a roster and export roster, attendance, and filtered report data directly to a selected Google worksheet without an intermediate file. Imports validate IDs and preserve existing attendance history; exports preview the destination and require confirmation before overwriting existing cells. CSV remains an alternative.

- Verify name and ID corrections preserve attendance history; CSV preview handles additions, updates and conflicts. Verify event source and kiosk ID are retained independently for each check-in/out and exported. Verify no anonymous attendance submission or attendance QR route is enabled; enrollment is separate.

- The Raspberry Pi requires only a browser and network access; application updates happen centrally through the hosted deployment.

- Verify overlapping periods independently count the same eligible sessions, exact unrounded totals determine threshold status, and unresolved sessions contribute zero.

- Verify checkout-only individual progress, active-period selection, configurable display, immediate next-scan replacement and absence of rankings or public progress lookup.

- Verify that no check-in means no credited hours; mentors cannot manually create attendance or edit/reverse completed sessions or review decisions in v1. Confirm missing-checkout approval and dismissal retain the original check-in and actor/decision/time.

- Test lost response after commit: same UUID returns original check-in/out even after attendance state changes; no second event. Test simultaneous identical requests, mismatched UUID reuse, failure before commit and request never received.

- Test persistent pending requests across reload/reboot, repeated same-student scans, independent other-student scans, automatic reconnect and captive portal responses. Verify offline-before-scan rejects new submissions and no success feedback occurs without confirmation.

- Test delayed requests crossing midnight or conflicting with intervening changes: committed outcomes replay; uncommitted ambiguous requests enter audited review without toggling. Verify stale live-list indication and no late confirmation overwrites a newer scan.

- Verify mentors can manage roster, missing-checkout approvals/dismissals, reporting periods, thresholds and display selection without secondary approval; deny user, device and technical configuration APIs. Verify system administrators inherit mentor permissions.

- Verify deactivation and role changes affect existing sessions, last-admin protection is atomic, and role/policy changes are audited.

- Verify pairing expires after 10 minutes, is single-use and requires system administrator authorization. Test token persistence across reboot/deployment, cookie renewal, immediate revocation, independent activation, disabling one active kiosk without disabling another, and denied access to human-only APIs. Verify pending requests survive authentication failures.

- Test the same kiosk URL and interface on Pi and iPhone, including mobile portrait/landscape, accessible numeric entry and submission, readable confirmations/presence, no horizontal overflow, registration over cellular/Wi-Fi and using a pre-enabled backup without an Admin switch; verify one open activation per kiosk and denied standby new scans/live-list access. Test handheld USB scanner compatibility on iPhone; if unsupported, document manual entry fallback. Verify Pi 3B+ operation for a full meeting without browser restarts, rapid scanning and typical confirmation under one second. Verify no camera permission requests or decoding dependencies.

- Test failover racing with a scan commit, replay of committed requests from old activations, unseen delayed requests routed to mentor review, mismatched kiosk/activation identity, repeat review requests and revoked credentials. Verify no duplicate hours; stale-request resolution is deferred pending separate design.

Test manual confirmation cancellation, expiry and changed attendance state; ambiguous scanner input must require confirmation.

Test enrollment expiry/closure, simultaneous submissions of the same ID, automatic activation, unchanged records, pending edits/reactivation, generated IDs, mentor approval audit and absence of public roster disclosure.

# Appendix A. Terminology

| **Term**                  | **Meaning**                                                                                                          |
|---------------------------|----------------------------------------------------------------------------------------------------------------------|
| **Meeting**               | One calendar day in the configured team timezone.                                                                    |
| **Attendance event**      | An immutable record of a scan/check-in/check-out action.                                                             |
| **Attendance session**    | An interval beginning with check-in and ending with checkout, or remaining unresolved.                               |
| **Pending session**       | A session missing checkout; it has no approved hours until reviewed.                                                 |
| **Normal approved hours** | Exact elapsed time from a properly closed session; round only for display.                                           |
| **Mentor-approved hours** | A number of hours explicitly approved by a mentor for a missing-checkout session.                                    |
| **Kiosk**                 | Registered browser-based station, including authorized mobile backup; only the active device submits new attendance. |

# Appendix B. Implementation baseline

The approved implementation uses one private GitHub repository (team ownership recommended), npm workspaces, one Express application and one production deployment. API contracts are versioned under /api/v1; standard React Admin CRUD is used where appropriate, with explicit commands for audited operations. Generate OpenAPI documentation from Zod schemas wherever practical. Maintain PRD, technical design, setup, deployment, operations and AI coding instructions alongside code. Phase 1 must establish a tested, deployable foundation before attendance features are implemented. The team-owned FRC5892/STARK repository is linked to the hosted foundation at [app.energy-stark.com](https://app.energy-stark.com), which deploys from main after CI. The current deployment is synthetic-only. Google sign-in, roster and account management, kiosk pairing and isolated Test mode, the attendance engine, Pending checkout review, and Hours reports are implemented. Official kiosk scans and classroom roster display are disabled in the standard hosted configuration. Public enrollment and Sheets are planned. See the [synthetic pilot checklist](PILOT_CHECKLIST.md) for remaining acceptance evidence.

# Appendix C. Performance, connectivity and hosting

## Lightweight kiosk requirements

Use separate kiosk, enrollment and admin entry bundles. Kiosk uses React, native CSS, system fonts and small SVG assets; no Admin runtime, camera processing, analytics or background sync. Include a web manifest and standalone display preference where supported. A kiosk-scoped worker caches static shell resources for recovery only. Use immutable caching for versioned assets, no HTTP caching for HTML or API data, and no offline storage of roster or reports.

## Connectivity and offline behavior

Actual STARK API reachability and database readiness determine availability; browser online/offline events are hints. Distinguish connecting, online, offline/unreachable, service unavailable and unauthorized/standby. Reuse normal status or attendance requests as connectivity checks. While disconnected, keep the loaded UI, local clock, last presence snapshot marked stale with timestamp, pending count and recovery controls. Clear sensitive display on known revocation. No new attendance, identity lookup, hours lookup, enrollment or administrative changes offline. Fresh startup offline is not guaranteed. Preserve in-flight requests in IndexedDB and retry the same UUID after recovery; never show success without server confirmation.

## Proposed performance acceptance targets

On Pi 3B+ with warm backend and healthy network: compressed initial JS ≤100 KB, CSS ≤10 KB, cached startup ≤500 ms, typical scan acknowledgement ≤500 ms (existing under-one-second target retained), idle CPU ≤2% using a documented measurement method. These are targets, not measured results. Phase 1 establishes bundle checks and hardware baseline; attendance latency tested when implemented.

## Hosting and operations

Prefer Prisma Compute + Prisma Postgres as a single-provider production platform, starting free and upgrading to a low-cost paid plan as needed. Heroku is the fallback. Single-provider operation and automatic deployment on merge to main take priority over free hosting. Use a team-owned custom domain and managed HTTPS. Target \$10–15/month as a planning budget, not a fixed price or hard cap. Validate runtime compatibility, quotas, cold starts, team ownership, school privacy approval and backup restoration before committing. Daily encrypted backups to separate school-approved storage; test restoration and monitor failures. No artificial keep-alive traffic.

## Deployment and efficiency requirements

The standard deployment runs on eligible main revisions after CI, with controlled migrations and release health verification. Configure the PR verify check as required where repository settings permit. STARK Admin and STARK Kiosk offer a Reload app action for Home Screen launches. The kiosk uses a compact, accessible reload icon alongside its title rather than a dedicated row or prominent task button; prioritize attendance screen space. Detect new deployments through existing API responses; admin additionally checks when resumed and infrequently while visible. Kiosk uses existing status/attendance responses, not a new polling loop. A continuously visible kiosk detects a new deployment without any manual interaction (normally within five minutes on a healthy connection). Continue lightweight checks even during extended inactivity; an unattended kiosk must not require a user to wake it to discover updates. Automatically reload only while connected and idle, never during pairing, unsaved edits, a scan, confirmation or in-flight mutation; pending attendance requests must be safely persisted before reload. Verify the server is reachable before reloading and prevent reload loops; if stale HTML still loads the old bundle, retry on normal API activity after a five-minute cooldown. Preserve device pairing. Serve entry documents with no HTTP caching; the Kiosk worker may retain a recovery shell. Reloads bypass stale document URLs and hashed assets retain immutable caching. Verify cache headers and the actual frontend release during deployment. No extra kiosk version polling.

Efficiency through simplicity: minimize unnecessary network requests, SQL operations, data transfer and client processing where practical. Prefer framework-native capabilities, efficient queries, request consolidation and standard browser caching. Correctness, security, reliability and maintainability take precedence over marginal savings. Do not introduce disproportionate complexity or additional infrastructure solely to reduce usage.

Phase 1 measures request and SQL operation counts, presence refresh cost, projected monthly usage, cold starts and Pi resource consumption. Attendance transaction metrics are measured when the engine is implemented. Establish numerical usage budgets from measured results, not arbitrary query limits.

### Paired kiosk test mode

System administrators can start a 30-minute test on a paired kiosk or end it early. The same kiosk page clearly shows Test mode and accepts the two sample labels and numeric IDs by scan or manual entry. Use synthetic IDs for validation. A standby phone can run the test without changing which kiosk is active. Test check-ins and checkouts never create students or contribute to official hours. Test mode does not replace manual confirmation or authorize real student data.
