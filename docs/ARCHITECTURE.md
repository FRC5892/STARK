# STARK architecture

Technical design • Companion to the [product requirements](PRD.md)

This document describes the current code and separates it from planned work. See the [pilot checklist](PILOT_CHECKLIST.md) for the steps required before official attendance goes live.

# 1. Architecture

STARK is a modular monolith: one Express application, one PostgreSQL database and three separately built React interfaces (Admin, Kiosk and Enrollment). Vite builds static assets; Express serves them alongside a versioned REST API. The root landing page and /privacy/ are static HTML using shared brand CSS, packaged with the three interfaces. They need no sign-in, database, JavaScript or external page resources; they do not register a service worker or retrieve attendance information. The server owns attendance and access-control decisions.

The app runs locally or on managed hosting without a separate worker, Redis, SSR or a hosted staging environment. Keep transport, business rules and data access separate. Use Prisma for ordinary queries and parameterized SQL for locking, reporting and constraints where needed.

# 2. Selected stack

| Area | Technology |
| --- | --- |
| Interfaces | React, Vite, TypeScript |
| Admin | React Admin `ra-core`, Radix Themes and Primitives, TanStack Query |
| Server and database | Express, Prisma 8, PostgreSQL, Zod |
| Human sign-in | Passport Google OAuth, express-session, connect-pg-simple |
| Kiosk recovery | IndexedDB, localStorage fallback, single-request memory fallback, Fetch, kiosk-scoped service worker |
| Testing and delivery | Node test runner, Playwright, npm workspaces, Docker Compose, GitHub Actions |

See the [dependency policy](DEPENDENCIES.md) and [UI style guide](UI_STYLE_GUIDE.md).

# 3. Maintenance policy

Prefer maintained, open-source library functionality to handwritten generic helpers. Use the existing libraries before adding another; keep dependencies pinned via the lockfile and install with `npm ci`. Avoid redundant frameworks, commercial library features and runtime CDN assets. Review dependency upgrades with tests.

# 4. Security and API boundaries

- Admin uses Google OAuth with state and PKCE. Require a verified Google identity and an approved email, then bind the stable Google subject. Do not store provider access or refresh tokens.
- The privately configured bootstrap email can establish the first System Admin once. A durable marker prevents repeated bootstrap. Other accounts require explicit approval.
- PostgreSQL stores human sessions. Sign-in rotates the session ID. The lifetime is 24 hours, or seven days with opt-in “Keep me signed in”; ordinary requests do not extend it. A same-origin POST sets that preference before OAuth. OAuth state has a separate lifetime.
- Production cookies are HttpOnly and Secure; human cookies use SameSite=Lax and kiosk cookies use SameSite=Strict. Check the configured host and exact Origin for protected mutations; reject missing or foreign origins. A request that writes an audit record is a mutation: CSV exports are POST requests behind the same Origin check, because a Lax cookie still goes with a cross-site link. The Admin entry uses a same-origin referrer policy and permits Google's OAuth form destination in CSP.
- Reload the active user and permission on protected requests, not from client state or old role claims. Mentors manage students, enrollment, missed checkouts and reports; System Admins also manage users, kiosks and integrations. The [Google Sheets sync implementation](GOOGLE_SHEETS_PRD.md) centralizes bulk CSV transfers, draft configuration, sample sync and explicitly activated student publication under Settings → Sync, System Admin only, with server-side permission enforcement.
- Kiosks authenticate separately with opaque, hashed, revocable device credentials. Enrollment uses a temporary hashed-link token, not a human session.
- Use bounded inputs, rate limits, no-store API responses and redacted server logs. Public entry points without a verified identity (OAuth start, kiosk pairing start) each have one shared budget ([deployment](DEPLOYMENT.md#traffic-protection)). Unexpected errors and database readiness failures are logged without request data or credentials.

The UI is not an authorization boundary. Never add public roster, attendance or audit access or unaudited attendance mutations.

# 5. Attendance and recovery

Attendance uses exact UTC instants and elapsed milliseconds. A meeting is a calendar day in America/Chicago. An accepted scan opens today's session, or closes an existing session for the same student; previous-day open sessions never close automatically. An unknown valid seven-digit ID creates a provisional student on the first accepted check-in; an inactive ID is rejected.

A missed checkout earns no hours until an authorized reviewer credits it. A stray check-in can be dismissed and earns no hours or participation. No check-in means no credited hours; general attendance creation, correction and reversal tools are deferred. Reviews are separate from raw sessions and events.

Browser storage adds recovery and throughput, but is not required for online attendance. Persist the request UUID and payload in IndexedDB when available, or per-request localStorage otherwise. Reconcile fallback records into IndexedDB when available, preserving the original UUID and payload; a crash during transfer can leave identical copies, which are deduplicated on the next launch. If durable storage cannot be used, hold the same request in memory and accept only one scan at a time until the server confirms it. Existing buffered requests accepted before a storage failure drain in order; no further buffering in memory-only mode. An unconfirmed memory request can be lost when closing or reloading the page; warn and defer automatic updates. If earlier stored scans are inaccessible, warn the mentor without preventing online scans. A failed write does not generate a new UUID, and a failed recovery-copy deletion does not invalidate a confirmed server receipt. A retry must use the original UUID, payload and device identity. The server commits the session, event and request outcome in one transaction. Uncommitted requests with stale capture time, closed activation or uncertain intervening changes are recorded as requiring review, not guessed or toggled. No workflow for turning stale-request outcomes into credit is implemented. Mentors can see these requests read-only: Pending lists review-required kiosk scans received in the last 14 days (GET /admin/attendance/reviews/scans, `attendance.manage`) with the student label, capture time, kiosk, reason and whether the student has other non-dismissed attendance that Central day. If an existing roster ID changed after capture, display the scanned ID and Unknown instead of attributing it to a different student. A creation audit or first provisional enrollment during a successful rescan is not an ID reassignment. A former unassigned ID cannot create a new provisional record; the scan is review-required with unknown attendance. Manual confirmation binds both known and unknown identity states. The immutable student UUID owns attendance; the unique (school ID, assignment slot) pair permits a single current assignment and multiple inactive former records. Approved enrollment with differing name and known graduation year releases an inactive prior assignment and creates a new student atomically under the roster lock, with both audit records. An active conflict is rejected. Graduation year is required in named-record application writes, with nullable storage retained for provisional and legacy incomplete records. The list reads `attendance_requests` without an index; one row per scan stays small, so measure before adding one. The kiosk retries transport and transient HTTP failures automatically with the same UUID and payload, after 5 seconds and then backing off to once a minute. Explicit invalid-input or mismatched-request rejections never earn attendance; the kiosk clears the rejected payload and displays a refusal. Other permanent or credential errors retain the original request for manual retry after a mentor checks the kiosk; no automatic retry loop.

## Review-required scans

`recordBarcode` (`apps/server/src/attendance.ts`, shared by barcode and keypad confirmation) checks a new request in this order and stops at the first match. Review outcomes store the request with `outcome = 'review_required'` and a `review_reason`, and create or change no session, event or student:

1. Activation closed or no longer the open slot → `activation_closed`.
2. `scanTimeIssue` (`attendance-scan.ts`): capture day, receipt day and decision day are not the same Central day → `meeting_day_changed`; decision time more than 60 seconds after `capturedAt`, or `capturedAt` more than 5 seconds after receipt → `scan_time`.
3. `capturedAt` more than 5 seconds before the activation's `openedAt` → `scan_time`.
4. Inactive student → rejected as `inactive_student` (not review). The kiosk HTTP routes answer `{outcome:'review_required'}` for it, the same response as a flagged scan, so a kiosk cannot tell that an ID belongs to an inactive student.
5. Last session event for the student today less than 5 seconds before the decision → rejected as `duplicate_scan` (not review).
6. The student's latest event today is after `capturedAt`, or the student row's `updatedAt` (bumped by any roster edit, CSV completion or enrollment approval) is after `capturedAt`, or, for an ID with no roster row, `student_audit` shows a student moved off that ID after `capturedAt` → `state_changed`.

Scans the kiosk refuses never reach this path: while attendance is showing but `useScanQueue` is not ready (offline, an unconfirmed request, storage clearing, or memory-only mode with a request outstanding), `useScanInput` still reads scanner frames and keypad digits but only calls `refuse()`, which shows "Scan not recorded · Try again" for 5 seconds and stores nothing. While it shows, `ScanFeedback` hides the other saved-scan warnings and the Retry button so the student reads one message. An immediate repeat read of an ID already queued is ignored. If it is still unconfirmed after five seconds, offline, or clock confirmation is unavailable, show "Waiting for confirmation" without creating another request. A revoked device fails authentication (401) before these checks; its saved requests stay on the kiosk. A replay of a request already stored returns its original outcome. The kiosk shows "Scan not recorded · Try again" for 5 seconds only if no newer scan was taken on that kiosk since. A flagged checkout leaves the open session open, so it becomes a missed checkout in Pending after Central midnight unless the student scans again. Mentor-facing behavior and examples are in the [PRD](PRD.md#when-a-scan-is-not-recorded) and [mentor guide](MENTOR_GUIDE.md#scans-not-recorded).

No new offline scans are accepted. Official attendance, live roster display and local synthetic barcode exercises are independently gated by server configuration. The standard hosted Compute entry does not enable official attendance. Test mode remains isolated from student records, hours and eligibility.

# 6. Development and deployment

Follow [Development](DEVELOPMENT.md) for the disposable local stack. Use synthetic data and test identities only. Local full-stack testing exercises the same attendance, enrollment, reporting and kiosk logic without writing to production.

CI runs lint, type checks, builds and bundle checks, unit tests, PostgreSQL integration tests, migration replay and Playwright. Require the PR `verify` job when configuring branch protection; `deploy` is not a PR check. Deployment is main-only, gated by verification and deployment configuration. The release job checks that the actual running app matches the expected version and passes database readiness.

Prefer backward-compatible migrations, and never assume rolling back application code also reverses the database. Keep credentials and production data out of the repository.

# 7. Validation and next decisions

Before real data or eligibility decisions, verify school network and sign-in acceptance, physical Pi and scanner behavior, phone failover, retention and independent backup restoration. Follow the [synthetic pilot checklist](PILOT_CHECKLIST.md). Camera scanning and full offline capture remain outside v1. The [Google Sheets integration](GOOGLE_SHEETS_PRD.md) implements one-way publication and the scheduled trigger, with school approval required before real-data publishing.

# 8. Logical data model

The [Prisma contract](../apps/server/src/prisma/contract.prisma) and reviewed migrations are authoritative.

| Model | Purpose |
| --- | --- |
| Student | Permanent UUID, seven-digit school ID, nullable assignment slot (one current assignment), name/class details, active flag |
| StudentAudit | Append-only roster snapshots and actor, time and change |
| AttendanceSession | Student, Central meeting day, check-in/out instants, credited milliseconds |
| AttendanceRequest | Idempotency UUID, device and activation, captured ID and time, terminal outcome |
| AttendanceEvent | Original committed check-in/out action, session and request |
| AttendanceReview | One immutable missed-checkout or stray-scan decision per session |
| User, AuthBootstrap, UserSession, SecurityAudit | Approved staff identity, one-time bootstrap, sessions and audited changes |
| KioskDevice, KioskPairing, KioskActivation, KioskAudit | Revocable credentials, challenges, per-device activation and history |
| KioskTestScan | Isolated test scans and outcomes |
| EnrollmentSession, EnrollmentSubmission | Temporary enrollment links, submissions and review decisions |
| SheetSyncConnection, SheetSyncSeason, SheetSyncRun | Approved workbook audience, draft/active/frozen seasons, publication and recovery metadata (no student rows) |
| DataTransferAudit | Bulk CSV and Sheets configuration/activation metadata |

Important constraints:

- Share seven-digit ID validation (`isStudentId` in the shared package) and student display names across the apps. Official routes, roster, CSV import and enrollment accept only seven digits; Test mode and the legacy pilot (`isTestStudentId`) also accept the two longer sample badges, which can never collide with a student. The kiosk masks IDs in SQL before returning roster rows, using the same masking constants as the frontend. Preserve leading zeros in student IDs. A provisional student has the same permanent identity and numeric-ID namespace as named students. Completing roster details must not replace that identity or its attendance.
- One open attendance session per student per meeting day; one open activation per kiosk. Multiple kiosks may be active at once.
- Keep immutable attendance requests and events. Use restricted foreign keys, unique request UUIDs, consistent session timestamps and nonnegative duration.
- Roster changes and audit inserts are one transaction. Recheck actor and expected record revision within the lock; reject duplicate IDs and stale edits.
- Keep supporting records in the schema instead of arbitrary student metadata. There is no separate school, meeting, reporting-period, adjustment or eligibility-credit model in the current implementation.

**Roster CSV.** System Admin only, via Settings → Sync. Export roster records with assigned IDs, including inactive and provisional students, with Student ID, First name, Last name, Preferred name, Graduation year and Active only. Treat IDs as text in spreadsheets. Quote fields and neutralize formula-like text. Import accepts UTF-8 CSV up to 250 rows and 64 KiB, with Student ID, First name, Last name and Graduation year required. Active defaults to true if blank; otherwise use true or false. Preview is read-only. Invalid rows must be fixed; matched rows are unchanged; conflicts are reported and skipped. An ID stripped of leading zeros (as after an Excel round trip) fails the seven-digit check and is invalid. When it is all digits and, padded back to seven digits, matches a roster ID or another ID in the file, `rosterPlan` names that ID in the row ("Check Student ID (7 digits) · Use …"). Completing active ID-only students requires opt-in. Confirm checks the preview revision and recomputes under the roster lock; every applied row is audited.

**Attendance by day.** The Attendance tab queries only the selected Central date (the server supports a bounded page of student/day rows, most recent day first if queried over a range). It groups non-dismissed official sessions before pagination, and calculates attendee and current checked-in counts over each full day, before paging. A month-scoped calendar endpoint returns only dates with non-dismissed attendance, not student records; dates with zero earned hours are marked. The shared picker keeps its selected date and sort independently of the Students date range and filters per account. Calendar markers and list rows remain in private query memory and are cleared when access ends. Both read endpoints use the same reports.read permission and no-store response policy. History is scoped to the chosen day. No new schema or eligibility tracking.

**Attendance.** Reports take inclusive Central dates. Aggregate exact milliseconds; approved credit replaces, rather than adds to, the raw credit for that reviewed session. The legacy totals read API and CSV export include active students even with zero hours, plus inactive students with non-dismissed attendance in range. The combined Students list uses POST /admin/students/search with optional attendance {from,to,minHours,maxHours} and requires both roster.manage and reports.read when hours are requested. It includes zero-hour active students by default, and can filter by inactive or all students regardless of attendance. It joins the same shared official-credit totals to the masked roster before the global search, status, hour bounds, sort and 25-row page boundary. Legacy search requests without an attendance range retain their prior response shape. Prior-day open, unreviewed sessions count as pending; current-day open sessions do not. Exclude dismissed scans. Admin name/ID search, bidirectional server-side column sorting and inclusive minimum/maximum total hours (two decimal places) apply to exact credited milliseconds in parameterized SQL before the 25-record page boundary. The response also carries the maximum total across the filtered report before paging; this is used only to scale the wide-screen comparison bars. Last attended is the maximum non-dismissed Central meeting day in range (null for no attendance); the Admin response includes it, with stable name/ID ordering for ties. Newest first places missing dates last; oldest first places them first. System Admin Attendance CSV uses one query for the full date range regardless of display filters. Individual attendance history loads a bounded page for the selected student and applied date range, with Central timestamps and the same credit calculation; dismissed sessions are shown with zero credit for transparency. No detailed sessions are published to Sheets. Student searches remain only in the active browser session; non-sensitive preferences persist per account. The roster list uses server-filtered 25-row masked pages and individual authorized detail reads. Private Admin data locks after 15 minutes without successful identity validation; report rows are not persisted in browser storage.

**Pending.** Approve whole hours (1–8) or dismiss one prior-day open session as a stray scan (zero hours). Bulk approvals are all-or-nothing; a stale selection rejects the whole batch. Keep the existing raw session unchanged and save the actor, time and decision in AttendanceReview. The reviewer can compare earlier completed sessions for that student and day. No general session editing.

# 9. Atomic transaction and manual confirmation

Attendance and administrative writers share PostgreSQL transaction-level advisory locks. Take the roster/staff lock first and activation lock second when both are needed. Under the lock, revalidate device, request identity, activation, age, local day and student state. Only then change attendance. Known recorded requests can acknowledge their original outcome, even if the activation has since closed; revoked devices cannot replay and closed activations cannot initiate new attendance. Do not disclose names to a disabled or testing kiosk on official replay.

Shared scan freshness and toggle helpers enforce the same 60-second age limit, five-second future tolerance, Central meeting day and duplicate window in both modes. Live additionally checks the activation and receipt time; the isolated Test ledger uses its processing time.

Distinct accidental scans inside five seconds of the previous action are suppressed per student. Reject invalid IDs; do not let an inactive student initiate attendance. An uncommitted captured request older than 60 seconds or inconsistent with current data must not toggle attendance. Use server time for official attendance and capture time only for freshness and conflict detection.

Manual entry shares one identity-review flow in Test mode and official attendance. The full-screen native modal blocks other screen controls and displays seven digit boxes backed by one accessible text input. Seven ASCII digits are required and leading zeros are preserved; reject whole oversized input rather than truncating it into a valid ID. First Enter requests a read-only lookup of the exact entered ID and displays the name (or a masked ID). Second Enter confirms identity, not a predicted check-in or checkout. The 15-second proof binds the kiosk, test/activation scope, entered ID, date and request UUID; a known official identity is also bound without exposing its internal ID. The kiosk only carries the proof back. It is encrypted and authenticated (AES-256-GCM with a key derived from the server secret) and padded to one fixed size, so its content and length don't reveal whether an active roster record exists. Unknown, unnamed and inactive IDs get the same review response; only a named active student's review shows a name. Test previews return synthetic sample names only. Official previews require an active paired kiosk, official attendance enabled and Test mode off.

Confirmation uses the same attendance transaction and toggle decision as a barcode in its corresponding ledger, based on the state when the confirmed request is committed. The normal freshness, duplicate and identity checks still apply. Confirmed checkout receipts optionally carry only the student’s credited milliseconds for the current Central meeting day through that checkout and, in official attendance, `missedCheckoutDay`: the most recent earlier meeting day (`YYYY-MM-DD`) whose check-in is still open and unreviewed, as counted in Pending. Check-in receipts never carry it, so the check-in path adds no lookup. Replay does not reveal later sessions or hours after the active scope/day ends; a replayed checkout reflects reviews made since. Test checkout uses only the isolated test ledger. The kiosk rounds at display and never persists the total. A cancelled review creates nothing; a committed retry returns its original outcome even after the proof expires. Official barcode and confirmed keypad entry share the same existing `kiosk_barcode` event source tag; separate entry-method attribution is deferred. Cached older clients can reconcile saved Test confirmations through compatibility aliases until they reload.

Persist unresolved requests, serialize sending and reconcile one student's in-flight request before sending another toggle for that identity. Other students can continue scanning while online. Use the native numeric keyboard, physical keypad or scanner; no separate custom keypad.

# 10. Self-service enrollment

Mentors and System Admins can open multiple named, expiring sessions and share a link or downloadable QR code. The Admin dialog accepts 1–7 whole days (default one, each day is a 24-hour period); the existing hours-based API accepts up to 168 hours for compatibility with older clients. Closing or replacing its link stops new submissions with the old token; replacement does not extend the session expiry.

The student route is `/enrollment/#TOKEN` (`/enroll/` redirects). Keep the token in the fragment, not an HTTP path/query. The browser posts it to the session and submission endpoints. Only the token hash persists; Admin receives the link at creation or replacement. Use independent rate limits keyed to verified enrollment sessions, no-store responses and a no-referrer policy. Public enrollment neither reads roster data nor returns private student values, progress or attendance.

Require a seven-digit ID, first and last name and graduation year. A new identity requires mentor review; the link alone cannot establish identity. An exact unchanged active record is a no-op. Each session accepts at most 250 distinct submissions; identical pending submissions collapse. Existing details, inactive records, provisional ID matches and possible duplicate names require review. Approval rechecks identity and revision, then updates or creates the roster entry with an audit record. For ordinary matching identities, approval preserves the student and attendance. A possible reassignment requires both a different name and a different known graduation year, with the former student inactive; one approval atomically releases the assignment and creates a new identity. Missing existing class information with a different name must be resolved on the roster before approval. Do not overwrite new details based on stale submissions. Team-issued ID requests are deferred.

Students has Roster and Enrollment sub-tabs. The main Pending badge combines attendance review counts with the pending enrollment count from GET /admin/enrollment/sessions/open. Pending has Attendance and Enrollment subtabs with separate counts and history buttons; read-only unrecorded scans remain under Attendance and are excluded from both counts. Students → Enrollment shows sessions only. The QR token remains in memory within the authorized account/role workspace across tabs and is lost on reload or sign-out. Session counts reflect distinct accepted students, including approved and unchanged records; they do not count retries or rejected submissions. Pending reviews remain available after sessions close or expire.

# 11. REST API routes and access

The Express app mounts the [API router](../apps/server/src/api.ts) at `/api`; current endpoints use `/api/v1`. All API responses are no-store; unknown paths return 404. Health and version are public probes. The health probe checks database readiness with a bounded timeout; it returns 503 when unavailable. A verified human session protects every Admin operation before route-level permissions and write-Origin checks.

Paths below are relative to `/api/v1`; they are not a public access grant.

| Area | Routes |
| --- | --- |
| Operational probes | GET /health, GET /version |
| Google sign-in | GET/POST /auth/google, GET /auth/google/callback, GET /auth/me, POST /auth/logout |
| Students | GET/POST /admin/students, POST /admin/students/search, GET/PATCH /admin/students/:id, GET /admin/students/:id/audit |
| System Admin bulk transfers | POST /admin/students/export.csv, POST /admin/students/import/{preview,confirm}, POST /admin/attendance/reports/export |
| Sync (System Admin) | GET/PUT /admin/sync/configuration, POST /admin/sync/test-connection, POST /admin/sync/sample-sync, GET /admin/sync/history, POST /admin/sync/live/{audience,activate,resume,pause,sync} |
| Scheduler (production only) | POST /internal/sheets-sync, short-lived GitHub Actions OIDC for the exact scheduled main workflow; no human session or student-data response |
| Attendance and Pending | GET /admin/attendance/reports, GET /admin/attendance/reports/days, GET /admin/attendance/reports/days/calendar, GET /admin/attendance/reports/students/:id/history, GET/POST /admin/attendance/reviews, GET /admin/attendance/reviews/count, GET /admin/attendance/reviews/scans |
| Enrollment management | GET /admin/enrollment/sessions, GET /admin/enrollment/sessions/open, GET /admin/enrollment/history, POST /admin/enrollment/sessions, POST /admin/enrollment/sessions/:id/{replace-link,close}, POST /admin/enrollment/submissions/:id/review |
| Student enrollment | POST /enrollment/session, POST /enrollment/submit (temporary token) |
| Users and audits | GET/POST /admin/users, PATCH /admin/users/:id, GET /admin/security-logs |
| Kiosk administration | GET /admin/kiosks, GET /admin/kiosks/audit, POST /admin/kiosks/pair, PATCH /admin/kiosks/:id, POST /admin/kiosks/:id/{activate,deactivate,revoke,test} |
| Kiosk device | GET /kiosk/status, POST /kiosk/pair/{start,claim}, GET /kiosk/attendance/roster, POST /kiosk/attendance/test, POST /kiosk/attendance/manual/{preview,confirm} (legacy Test aliases retained) |
| Gated local or official barcode | POST /kiosk/attendance/barcode (only mounted when explicitly enabled) |

Sync persists workbook identifiers, audience approval, season drafts and active/frozen seasons, publication markers and run metadata. Configuration and job claims serialize under the roster/staff and sync locks and reject stale revisions. DataTransferAudit records only actor, action, time, row counts and date range; transfer History includes bounded sample/live run summaries. Credentials stay server-side in the deployment secret.

Cover route permissions, sign-out, disabled accounts, paired/revoked devices, wrong host and write Origin in the [HTTP integration tests](../tests/human-auth.test.mjs). The former attendance integration API is retired; no machine-authenticated student-data feed exists.

[Google Sheets sync](GOOGLE_SHEETS_PRD.md) implements connection testing, stable synthetic publication, audience-reviewed activation, pause/resume, same-workbook rollover, manual sync and scheduled sync. The connection test uses the separate service account to write and verify a literal marker on a unique temporary hidden tab, then deletes only that verified tab. Sample runs write fixed fictional data and reconcile an ambiguous response read-only. Live runs use the official credit query, one atomic seasonal snapshot, protected Roster/Daily hours tabs and Seasons lookup, and an editable Hours report. The durable run coordinator fences revisions and concurrent writers, verifies the exact approved audience with read-only Drive metadata before every live write and rechecks an unconfirmed marker without another write. Active workbook replacement is deferred. The [scheduler](../apps/server/src/sheets-scheduler.ts) validates the signed scheduled-workflow identity and asks the same coordinator only whether publishing is due; it accepts no workbook, dates or rows and returns 204 with no job details. Real publishing is off until explicit school-approved activation, independent of official attendance.

# 12. Repository and delivery

- `apps/server`: Express API, business rules and static hosting
- `apps/admin`: React Admin data layer and Radix UI
- `apps/kiosk`: lightweight kiosk interface
- `apps/enrollment`: student-facing enrollment
- `packages/shared`: common schemas, helpers, styles and form controls
- `apps/server/src/prisma`, `migrations`: Prisma contracts, generated artifacts and migration plans
- `tests`: unit, PostgreSQL integration and Playwright tests
- `docs`: product, design, development and operational documentation
- `.github`: CI/deployment, daily sync trigger and contribution configuration

The [contributor instructions](../AGENTS.md) describe coding, testing and security conventions.

# 13. Implementation roadmap

The code includes roster management, enrollment, check-in/out with transient checkout feedback, Pending review and read-only unrecorded scans, combined Students totals and Attendance day/history, System Admin CSV transfers, and one-way seasonal Sheets publication with a daily trigger. Human/device authorization and isolated kiosk Test mode are implemented. The baseline is the December 29 release; see the PRDs and pilot checklist for current activation gates.

Before launch, complete the local end-to-end rehearsal, physical kiosk and school network checks, retention and restore tests, and deliberately enable official attendance on the chosen deployment. [Google Sheets sync](GOOGLE_SHEETS_PRD.md) has its own approval and first-live-publication acceptance; advanced reports and eligibility thresholds belong in the approved workbook. New offline attendance capture and general corrections are deferred. See the PRDs for detailed requirements, and avoid building speculative features ahead of demonstrated need.

# 14. Lightweight frontend and connectivity

## Frontend build and cache policy

Vite emits separate Admin, Kiosk and Enrollment bundles. Kiosk does not import the Admin runtime. Use native/system fonts, minimal rendering and no third-party runtime assets. Hashed static assets are immutable and cacheable; entry HTML, unversioned static files and sensitive APIs are no-store. Disable static validators to avoid stale HTML after a release.

A kiosk-scoped service worker can reopen a previously loaded static shell. It never caches API responses or enables background sync. Admin does not use a service worker.

## One responsive kiosk interface

One kiosk route serves the Pi, laptop, tablet and phone. Adapt controls and the roster to available screen size while preserving pairing, authorization, scanner, keypad and recovery behavior. The phone is an emergency alternative, not a separate application. Validate actual scanner performance, low-cost Pi Chromium and mobile screen sizes.

## ConnectivityManager

A browser's online status is only a hint. Trust validated same-origin API responses. Reject redirects, captive-portal HTML and malformed responses. Use bounded requests and show explicit connection or authorization state rather than claiming attendance is available.

## Kiosk clock

Do not depend on the kiosk's own clock. A Pi 3B+ has no hardware clock and a school network may block NTP. Every `/api/v1` response carries `X-STARK-Time`, the server's epoch milliseconds on receipt. The kiosk measures round trips using the monotonic browser clock and anchors server time to their midpoint. Ignore responses with no header or a round trip over three seconds (worst-case error 1.5 seconds, inside the server's 5-second future tolerance). A wall-clock correction cannot shift that anchor. Resume and a wall-time/monotonic-time gap invalidate the sample, so the kiosk obtains fresh server time before accepting another scan; the wall clock is used only to detect the gap. Scan `capturedAt`, the 24-hour pending-request retention check, keypad confirmation expiry, Test mode expiry and pairing expiry all use the corrected time. If the initial status response cannot establish time, use the lightweight version probe; if that also fails, retry connection. Do not accept new scans or expire saved scans until a valid sample arrives. The server still checks freshness and ordering against its own clock and never trusts the corrected value for authority.

## Scheduling and recovery

An unconfirmed scan retries automatically after 5, 10, 20 and 40 seconds, then every minute, and on resume or reconnection. The kiosk checks status every five visible minutes, or every five seconds while pairing and during the first two minutes waiting for activation. It refreshes on resume or reconnection, serializes status requests and retries failures with bounded backoff. The available attendance roster refreshes every 30 visible seconds and after committed attendance changes. Coalesce overlapping roster refreshes into one in-flight read and at most one trailing read; discard or abort on scope changes and when hidden or offline. Never delay a scan receipt to wait for a roster refresh. There is no WebSocket, artificial keep-alive or overlapping poll requirement.

The Admin Attendance and student roster views refresh through their data-fetching logic. Safe list reads retry once on transient failure; never retry writes automatically. Cancel obsolete reads and retain no private data in persistent cache.

## Offline boundary and privacy

The static shell can remain visible when offline, but no new attendance capture, lookup, enrollment or administrative write is allowed offline. Keep today's roster data only in memory. Clear it when hidden, offline or authorization fails, and refresh against the server's meeting day. Persist only actual in-flight requests for reconciliation. Timeouts or lost responses never justify generating a new toggle for the same request.

## Performance validation

Keep the kiosk bundles small, and test startup latency, idle CPU/memory and scanner throughput on the Pi 3B+. CI enforces bundle limits. Physical performance targets, captive-portal behavior, failover and network-loss acceptance remain pilot checks, not claims of validated hardware performance.

The optional kiosk soak diagnostic (`npm run test:kiosk-soak`, after a local build and Chromium installation) serves the packaged kiosk at a loopback-only fixture. It sends 1,200 synthetic barcodes, 40 manual-entry interactions, 20 reconnects and two accelerated idle hours, checks pending-record deletion, and samples retained JavaScript heap, DOM nodes and listeners after garbage collection. This is a diagnostic rather than a precise RAM budget or a substitute for a full-day Pi run. Keep observers/listeners and timers scoped to their ownership; abort outstanding requests at teardown and bound update probes. Failed service-worker installs remove only their newly created cache, preserving a working prior release.

December 28, 2026 local headless Chromium 158 results with 100 fictional roster entries: after 600/1,200 barcode scans, retained JavaScript heap was 4.23/4.23 MiB using IndexedDB, 4.11/4.21 MiB using localStorage, and 4.29/4.33 MiB with neither available. After manual interactions, reconnects and two accelerated idle hours, the same open document retained 4.66/4.64/4.70 MiB respectively. DOM node and listener counts stabilized, every receipt removed its queued record in the functioning storage cases, and all three runs had zero retained pending-storage keys, page errors or crashes. This is desktop browser JS heap after forced GC, not total process RAM or a verified Pi hardware result.

# 15. Provider-neutral deployment

Use managed HTTPS, one database and portable Node commands. Keep secrets in private configuration. The current provider adapter and authentication origin allowlist are deployment-specific. Follow [Deployment](DEPLOYMENT.md) and [Google sign-in setup](GOOGLE_AUTH_SETUP.md). A custom installation must update that allowlist and provider adapter, then configure the matching Google callback before serving protected routes.

Deploy main only after CI; use short-lived authentication where the provider supports it. Run reviewed migrations in the release step, not per request. Keep independently stored, encrypted backups and test actual recovery. Review current pricing and usage separately from architecture decisions.

# 16. Efficient requests and database access

Prefer ORM projections, batching and PostgreSQL aggregation over many individual reads. Use parameterized SQL for correctness or measured performance. No cached totals, unnecessary workers or generalized global synchronization. Security and data integrity take priority.

Attendance lookups index the meeting day and open-slot/day so current-day rosters, date ranges and missed checkout counts do not require scanning historical sessions. Test roster reads use inclusive Central midnight and exclusive next Central midnight bounds on the indexed processed timestamp, including daylight-saving transitions. Review approvals validate and insert the entire selection in one parameterized statement inside the existing authorization/roster transaction; a stale or missing row rejects the entire batch. CSV preview and confirmation parse the submitted file once each, before taking the write lock.

A local PostgreSQL 17 comparison (December 28, 2026) used 90,800 synthetic sessions across 100 students and ~5 years, with seven warm measurements of each lookup (median EXPLAIN ANALYZE runtime). On that fixture:

| Query kernel | Before indexing | After indexing |
| --- | ---: | ---: |
| Current-day latest sessions | 9.59 ms | 0.08 ms |
| Pending review count | 11.36 ms | 2.83 ms |
| Month-range session aggregation | 8.69 ms | 0.30 ms |

The last measurement isolates the date-range scan and aggregation, not the full Hours endpoint. These are database-only timings on synthetic data, not production latency or hardware benchmarks. The additional indexes have a small storage/write cost. A 100-session approval replaces 300 per-session read/write statements with one set-based statement (authorization and transaction overhead unchanged).

The release ID is compiled into the Admin and Kiosk builds and returned in `X-STARK-Version`. Admin checks on resume and every five visible minutes; Kiosk learns about updates from its existing API traffic. Verify the target version before reload. Defer automatic reload while hidden, offline, editing, pairing or handling unresolved input or requests. Guard editable fields and pending actions using the shared browser-update helpers. Preserve the selected Admin route and existing kiosk credential across reloads. Avoid repeated reload loops when old HTML is served.

## Approved implementation decision (2026-12-15)

Prisma 8 is the ORM and migration system. Use the native Prisma 8 contracts and generated artifacts, not Prisma 7 client APIs. Pin compatible releases, commit reviewed migrations, and verify the schema in CI. PostgreSQL remains portable. Use parameterized raw SQL through Prisma where locks, reporting or constraints require it.

## User account management implementation

Users is an allowlist, not an email invitation system. A System Admin approves a normalized email and assigns Mentor or System Admin. The Google subject binds on first verified sign-in; email and subject are immutable through Admin. “Pending” means approved but not yet signed in, and disabled accounts cannot sign in. Disable/reactivate invalidates existing sessions; role changes apply on the next protected request. Do not remove or demote the last active, Google-bound System Admin.

Audits retain actor/target IDs and action timestamps; account changes and audit events commit together. Staff lists are intentionally unpaginated for the small team; User and Kiosk audit APIs retain a bounded 100-record compatibility response when page is omitted, and Admin History uses 25-record pages.

## Mobile-first administration UI

See the [UI style guide](UI_STYLE_GUIDE.md) for layout and copy. Use Radix controls and layout props, not CSS overrides of library components; share form, audit and empty-state patterns. Kiosk has its own lightweight UI. Enrollment shares Radix form controls without the Admin data layer.

Attendance, Pending and Students are available to both roles. Settings groups Users, Kiosks and Sync for System Admins. The selected view is in the URL. Non-sensitive Students filters/sort, Attendance range/sort/bounds/sub-view/day and the Sync CSV export range are stored locally per account; student search text uses session storage and is cleared on access changes. Fetched private lists remain in query memory, not persistent browser storage. Recheck the current session on resume and every minute while visible. Preserve the current account’s draft and snapshots during short outages; after 15 minutes without verified identity, lock private content. Discard the old access scope and saved student search text on sign-out, confirmed expiry or role/account change.

Admin and Kiosk have distinct Home Screen icons and a responsive safe-area layout. Validate actual iOS viewport behavior on devices rather than adding an unverified platform-specific workaround.

## Kiosk device identity implementation

Setup creates a browser-held random secret and a separate ten-character pairing code valid for ten minutes. Only hashes persist. A System Admin confirms the code and names the device. The initiating browser claims its approval, turning the secret into its one-year, renewable HttpOnly device cookie. A valid registration cannot be replaced accidentally; a lost claim response can be retried until challenge expiry. Expired pairing challenges are removed when another pair starts.

Registration starts disabled (the API uses the internal state `standby`). Enabling creates a new per-device activation UUID; disabling closes it and revocation also invalidates credentials permanently. Multiple devices may be active. Activation changes require the expected current activation ID; test changes require the expected test ID. Stale changes return conflict. Last-seen timestamps update at most once per minute. All mutations recheck authorization and are audited; device revocation also ends Test mode.

### Synthetic barcode pilot

For local engineering tests only, set `STARK_BARCODE_PILOT=true` in a disposable database with local auth configured. The barcode route accepts only two reserved, prefixed fixtures in this mode. The standard hosted configuration does not opt in. See [Development](DEVELOPMENT.md) for the full-stack test configuration and the test fixtures in `packages/shared/src/barcode-pilot.ts`.

The regular local attendance path can be enabled with `STARK_KIOSK_ATTENDANCE=true`; `STARK_KIOSK_ROSTER=true` enables a view-only live roster. The Compute entry does not supply those flags. Do not confuse local flags with the launch decision.

### Test mode for a paired kiosk

System Admins can start a 30-minute isolated test or end it early. It works on a paired device regardless of activation; an active device in Test mode cannot create new official attendance. Test mode accepts the two reserved longer sample badges by scanner or exactly seven-digit ID by scanner or confirmed keypad entry, and uses a separate receipt store. It never creates students, hours or eligibility credit.

Use synthetic IDs for acceptance checks. Test start/end and revocation are audited; expired runs reject new requests. Retained receipts may acknowledge a previously committed request even after the test ends. Test receipts across all registrations are eligible for deletion after 24 hours. Sweep on server start, at 15-minute intervals while running, on overdue request activity, and when a new test starts. A suspended service cannot run a timer until it resumes; do not treat this as an exact wall-clock deletion guarantee. Backups remain subject to the separately approved backup retention policy. A successfully confirmed lost or superseded registration clears its unrecoverable local pending requests and leaves a non-identifying warning; temporary network failures and same-registration retries preserve requests.

Unconfirmed kiosk scans can be retried for up to 24 hours in either durable store. Older saved scans are removed on launch/resume or periodic cleanup, retaining only a non-identifying warning for mentor reconciliation. LocalStorage fallback entries contain only unresolved requests, not completed attendance, roster, or history; remove them on terminal receipts just as in IndexedDB. When IndexedDB is in use, best-effort UUID-only markers warn of inaccessible outstanding requests and are removed on reconciliation; they do not contain student IDs and never gate online attendance.
