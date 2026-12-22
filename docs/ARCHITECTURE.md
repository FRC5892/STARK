S.T.A.R.K. — Student Time and Attendance Record Keeping

Technical Design Document \| v0.7 \| December 20, 2026

Architecture baseline • Companion to PRD v2.2 • Hosted foundation verified with synthetic data only

**Naming conventions:** STARK is the application brand; FRC5892/STARK is the GitHub repository; @stark is the npm workspace namespace. User-facing interfaces are STARK Kiosk, STARK Admin and STARK Enrollment.

# 1. Architecture

One repository, one deployable Express application, one managed PostgreSQL database. Vite builds separate lightweight React kiosk/enrollment and React Admin portal bundles; Express serves static assets and versioned REST endpoints. No Next.js, SSR, Redis, separate worker or hosted staging. Validate provider runtime compatibility; retain standard Node.js execution locally and on fallback hosting.

Separate attendance rules from transport and persistence. The server is authoritative; Prisma handles ordinary data access, with parameterized SQL where locking or reporting requires it.

# 2. Selected stack

| Frontend           | React, Vite, TypeScript                                                                        |
|--------------------|------------------------------------------------------------------------------------------------|
| Mentor portal      | React Admin `ra-core`, Radix Themes and Primitives, TanStack Query                                      |
| Server / data      | Express, Prisma 8, PostgreSQL, Zod                                                               |
| Human identity     | Passport.js Google OAuth strategy; express-session, connect-pg-simple                          |
| Kiosk recovery     | Native IndexedDB and Fetch                                                             |
| Utilities          | Helmet, express-rate-limit, Intl and Temporal                                            |
| Testing / delivery | Node test runner, Playwright, npm workspaces, Docker Compose, GitHub Actions, portable hosting |

# 3. Maintenance policy

Prefer packaged open-source functionality over handwritten generic code. No commercial library features; avoid redundant frameworks. Pin stable versions with lockfile, use npm ci, document direct runtime dependencies and gate Dependabot updates with tests.

# 4. Security and API boundaries

Google identity must be verified and matched to an approved account; verify email and bind stable provider identity. PostgreSQL-backed human sessions survive restarts. Successful OAuth sign-in rotates the session ID and sets a fixed cookie and store deadline: 24 hours by default or seven days with an unchecked-by-default “Keep me signed in” option. The opt-in requires a same-origin POST and is stored in the pre-sign-in server session until the OAuth callback validates state. Serve the Admin entry document with `Referrer-Policy: same-origin` so native form POSTs retain their Origin header while no referrer is sent to Google. The Admin document alone allows `https://accounts.google.com` as an additional CSP form-action destination so browsers can follow the OAuth redirect. Keep the exact Origin check; missing, null and foreign origins are rejected. Normal requests do not renew either lifetime. Keep the pre-sign-in OAuth state lifetime separate. Do not force account selection or store Google tokens; check the active account and permissions on each protected request. Kiosk tokens are separate, opaque, hashed at rest and revocable. Pairing and activation follow the PRD.

Use secure cookies, CSRF protection for mutations, rate limits, input validation and redacted structured logs. React Admin permissions are presentation only. Standard REST resources follow simple-rest conventions; missing-checkout approvals, dismissals and activation use explicit command endpoints. No generic attendance deletion or unaudited mutation.

# 5. Attendance and recovery

Persist scan UUID and payload in IndexedDB before sending. Atomic server transaction validates credential, activation and request identity, determines toggle and commits outcome with attendance event. Retries return the original result; stale or prior-activation uncommitted requests enter review. No new offline scans at launch.

Use UTC timestamps and exact elapsed milliseconds. The barcode engine derives the meeting day with the America/Chicago IANA time zone using Intl; confirm this policy before real data use. Keep raw events immutable and missing-checkout reviews auditable. The first implementation covers the barcode transaction, provisional student details and attendance storage. The opt-in synthetic kiosk pilot adds a device-bound HTTP route and scanner input using the existing kiosk page. Device-scoped Test mode exercises scanning and manual confirmation for numeric student IDs as well as the reserved sample IDs. Its records remain separate from the student roster and official attendance. Confirmed numeric kiosk entry and recognized barcode scanning use the same attendance engine. General-purpose corrections, reversals and human-created attendance are out of scope for v1 (PRD §7, December 21, 2026). The Pending tab handles prior-day missing checkouts only.

# 6. Development and deployment

Docker Compose starts app and matching PostgreSQL major version, applies migrations and seeds synthetic data. Support trusted local HTTPS for physical kiosk tests; development authentication must be unavailable in production.

GitHub Actions runs lint, type checks, unit tests, PostgreSQL integration tests, Playwright and a production build. Where branch protection is configured, require the PR `verify` job, not `deploy`. Automatic deployment runs reviewed migrations in a controlled pre-release step; health checks follow release. Prefer backward-compatible migrations; app rollback does not undo schema changes. Configure managed backups and test restoration.

# 7. Validation and next decisions

Validate exact stable dependency versions, Google strategy and session integration, React Admin API conventions, hosting plan and deployment gating. Test scanner compatibility on iPhone and kiosk performance on Pi 3B+. No camera scanning.

The repository, CI and hosted synthetic environment are in place. Remaining real-data gates include school approval, physical device validation, retention and recovery, independent restore, and reconciliation before eligibility cutover.

# 8. Logical data model

Student: permanent UUID, unique numeric string ID, first/last name, optional preferred name and graduation year, active flag and timestamps. No school field, arbitrary student metadata, or School entity. No Meeting or standalone participation credit entity.

StudentAudit: append-only per-student records with actor UUID, student UUID, timestamp, action and JSON before/after field snapshots. Student writes and audit inserts are one transaction. Serialize roster writers with the staff authorization lock (5892, 6245) and revalidate the actor within it; future enrollment must use the same lock and coordinate with attendance state. Reject stale edit timestamps and duplicate numeric strings. GET/POST /api/v1/admin/students, PATCH /api/v1/admin/students/:id, GET /api/v1/admin/students/:id/audit (latest 100), GET /api/v1/admin/students/export.csv, POST /api/v1/admin/students/import/{preview,confirm}, human roster permission and exact Origin for mutations. No public or kiosk roster reads. For the expected ~100 students, use React Admin’s data provider and list/create/update hooks for roster fetching, mutation state and cache updates. The provider adapts STARK’s response envelopes, runs through appFetch and retains the expected update timestamp. Writes are pessimistic so the UI only confirms after audited server success. Fetch the small roster as a batch and filter/sort locally; no extra request per search keystroke. User account listing, approval and access edits also use the provider and React Admin hooks; role changes retain confirmation and the existing current-user/session reload behavior. The Kiosks list and refresh use the provider, carrying the active activation ID as list metadata so explicit activate, deactivate and revoke requests still use the server’s concurrency check. Retain successful management lists in the signed-in page’s React Query memory for up to five minutes after leaving a tab. Revisiting shows the last list immediately and refetches in the background; background list requests do not block tab navigation. Retry transient list read failures once and preserve cached lists without an alert on a background refresh failure. If no list has been loaded, show a recoverable error. Never retry writes automatically. Header Reload preserves the selected view; server-confirmed writes still refresh the affected data. Clear the client on sign-out or authorization failure. Never persist fetched lists or drafts in browser storage. The signed-in account's Students filter/sort and last applied Hours range are stored separately as preferences. Keep audit, kiosk lifecycle and attendance-specific workflows custom.

AttendanceSession: student FK, a validated ISO local day key, original check-in/out instants and credited milliseconds (BigInt). A nullable unique open slot enforces one open session per identity per day; prior-day open sessions stay at zero credit. Keep raw sessions unchanged when approving missing checkouts. A separate AttendanceReview record credits the approved hours or records a zero-hour stray scan; it never fabricates a checkout. Future effective adjustments must not rewrite originals.

AttendanceEvent: immutable original student/session, check-in/out type, occurrence and recording timestamps, source, input method, request and activation references, optional mentor actor. A future separately approved AttendanceAdjustment would be append-only and auditable; it is not an implemented or required v1 workflow. Reports query sessions and their existing review decisions, not reconstructed event streams.

AttendanceReview: one immutable decision per prior-day open session, with an actor UUID, time, integer hours (1–8 for approval; zero for a stray scan), and a shared UUID for bulk decisions. The attendance write lock serializes approval with scans and staff changes; recheck the actor and the entire selection inside the transaction. A stale selection rejects the whole batch. Only human callers with attendance.manage can access /api/v1/admin/attendance/reviews (GET pending/resolved pages, POST decision) and its /count endpoint; mutations require the exact Admin Origin and all responses are no-store. A paged query exposes only review fields and earlier completed sessions of the same student/day. Pending raw sessions count as zero; the report query uses a review's approved hours instead of raw credited milliseconds for that session, never both. General corrections and reversals are deferred until justified by operational need. Stale scan request review remains a separate future design. No check-in means no credited hours; do not provide a retroactive creation endpoint.

Date-range attendance report: GET /api/v1/admin/attendance/reports requires reports.read and uses inclusive Central meeting-day keys, not UTC event cutoffs. The aggregate uses one row per active student plus inactive students with non-dismissed attendance in range. Keep completed and reviewed credit separate and sum exact milliseconds before displaying two decimals. Prior-day open, unreviewed sessions count as pending; current-day open sessions do not. A dismissed scan earns no credit and is excluded from counts. Provide deterministic alphabetical pages and keep exports, Sheets and eligibility targets out of this increment.

ScanRequest: UUID, authenticated device/activation, immutable payload, device timestamp, receipt time, terminal outcome and original response; separate audited review resolution. ReportingPeriod: inclusive dates, optional target milliseconds, kiosk visibility/order. Supporting entities: User, UserSession, KioskDevice, KioskActivation, KioskPairing, SystemSettings, AuditLog.

Provisional attendance identity: an exact numeric ID with no roster details yet can carry attendance using a stable internal key. It shares the same logical ID namespace as named and inactive students; do not use placeholder names or a second identity for the same ID. The physical schema will be chosen with the attendance migration. Roster completion by an authorized mentor must retain the identity's original attendance history and record an audit entry. CSV preview distinguishes completing an existing unnamed identity from adding a new one. Enrollment is a separate flow, not a kiosk prerequisite.

Manual student CSV (Students → operations): export all roster rows, including inactive and ID-only records, with six fields only (Student ID, First name, Last name, Preferred name, Graduation year, Active). No attendance, timestamps, internal IDs or audit entries. The export quotes cells and neutralizes spreadsheet formulas. Keep Student ID as text when editing in a spreadsheet to preserve leading zeros. Import accepts UTF-8 comma-separated files up to 64 KiB and 250 records per batch, with the first three fields required as headers and the remaining columns optional. Blank Active defaults to true. Use `true` or `false` otherwise. Preview is read-only: invalid rows must be fixed, matched rows do nothing, conflicts are reported and skipped, and completion of active ID-only records is opt-in. Confirm recomputes the plan and rejects stale previews inside the existing roster lock; every applied row is audited, and a completion never replaces the student record or its attendance.

Constraints: unique external ID and request UUID; partial unique OPEN session per student/day and open activation per kiosk; foreign keys, restricted deletes, nonnegative duration, ordered timestamps and reporting dates. Use reviewed SQL migrations for constraints Prisma cannot express. No cached totals.

# 9. Atomic transaction and manual confirmation

Authenticate device and check revocation. Under a shared PostgreSQL transaction-level lock, revalidate authorization, replay existing request only if payload and ownership match, then validate activation, freshness and the numeric ID. Under that lock, resolve the existing identity or create a provisional one on the first accepted check-in. Invalid IDs and known inactive students do not create provisional identities. Use the same lock for activation changes and conflicting mentor mutations. Coordinate provisional ID creation with roster writers so concurrent first scans and roster edits cannot create duplicate identities. Commit session, event and immutable outcome together; acknowledge only after commit.

Use server time for accepted attendance and local meeting day; device time is diagnostic. Suppress distinct accidental scans per student (proposed five seconds). Same-day OPEN closes; otherwise create a new session, leaving earlier OPEN sessions pending. Retry original UUID after unknown outcome; never create a second toggle. The synthetic pilot uses a 60-second stale threshold; ambiguous uncommitted retries, cross-day or old activation go to review. The transaction stores a stable reason without creating attendance; a later slice supplies the mentor review UI. If no trustworthy evidence rules out intervening changes, review rather than toggle.

Manual lookup returns minimal identity and proposed action plus a short-lived server-bound confirmation token. For a new ID it allows the student to confirm the exact entered ID and proposed Check in without making a write. Bind the numeric ID and current identity or no-match state, device, activation, meeting day and relevant state version; revalidate on confirmation and require fresh confirmation if changed. Replay committed requests before checking token expiry. No custom keypad; native numeric keyboard, physical keypad, scanner prefix or explicit manual mode. Unknown input must not bypass confirmation.

The synthetic manual trial uses `POST /api/v1/kiosk/attendance/test/manual/preview` and `POST /api/v1/kiosk/attendance/test/manual/confirm`. A numeric ID and an authorized, unexpired device test run are required. Use synthetic IDs for acceptance testing. Preview is read-only and issues a 15-second confirmation bound to the device, run, ID, meeting day, request UUID, action and most recent successful synthetic event. Confirm checks these fields under the same lock as scans, or replays the original committed response. Old or changed confirmations never toggle attendance. Pending confirmations use the scanner's existing durable queue. Token signing is domain-separated from other uses of the configured session secret; without that secret a process-local key is used and an uncommitted confirmation must be refreshed after restart. No official attendance or student tables participate.

Persist pending UUID and payload in IndexedDB before send; same-student repeat retries pending request, other students independent. No new offline transactions. Standby may replay committed results; old uncommitted requests enter review; revoked device denied, local pending retained. Test lost response, concurrent retries, rollback, midnight/DST, manual state changes and failover races.

# 10. Self-service enrollment

EnrollmentSession: UUID, hashed random URL token, name, creator, expiry, closed timestamp. EnrollmentSubmission: session FK, submitted fields, request ID, review status, matched student if applicable, reviewer/time and decision. No school affiliation. Use a small open-source QR generator; validate exact dependency before adoption.

The student entry is `/enrollment/#TOKEN` (`/enroll/` redirects). Keep the token out of HTTP paths and queries; the browser posts it in the JSON body of `/api/v1/enrollment/session` and `/api/v1/enrollment/submit`. Only the hash persists; Admin shows the share link immediately after creation or replacement. Copy, downloadable PNG, and native Web Share use the same session URL. A replacement invalidates the earlier QR. Admin session and review routes live under `/api/v1/admin/enrollment` and enforce `enrollment.manage`. Public enrollment accepts only enrollment submissions; no roster reads, attendance or progress. Validate token and expiry server-side, rate-limit and redact logs; avoid token leakage via referrer or analytics. No student authentication. Mentor-only session management and review. Multiple sessions may be open. `GET /api/v1/admin/enrollment/sessions/open` returns only open session IDs, names, expiry timestamps, per-session distinct accepted student counts and the total pending enrollment review count to Students; no tokens or submission records. Pending review count includes closed and expired sessions. The management list includes the same counts for closed and expired sessions. Counts aggregate distinct student identities from enrolled, approved and unchanged submissions in the database. The summary refreshes when sessions change, on focus and while Students is open.

Atomically create and activate new nonconflicting student; unique ID constraint and transaction prevent concurrent duplicate creation. Identical active records are no-op. A submission with an exact ID match to an unnamed attendance identity may propose missing roster details and enters mentor review. Approval completes the same identity atomically with its audit entry, without rewriting attendance or creating a second student. Existing edits, inactive records and suspected duplicate names also enter review. Self-service requires a numeric student ID; team-issued ID requests are deferred. Recheck conflicts at approval and do not overwrite fields filled since submission without explicit review. Preserve permanent student identity and attendance history, and audit decisions. Use a generic public receipt even when a submitted ID matches an unnamed identity. Public response must not reveal existing record values; use generic confirmation for duplicate/unchanged cases as needed to limit enumeration.

Proposed defaults: 24-hour session, 15-second manual confirmation, five-second duplicate window, 60-second stale threshold, whole-hour 1–8 approval selector. Confirm timezone, retention, bootstrap/recovery, scanner prefix and exact conflict detection before production. Test concurrent enrollment, closed/expired tokens, unauthorized access and approval races.

# 11. REST API routes and access

The Express app mounts one [API router](../apps/server/src/api.ts) at `/api`; current endpoints keep the `/api/v1` prefix. All API responses use `Cache-Control: no-store`. Health and version are explicit public probes. Admin requires a verified human session before any operation-specific role or write-origin check. OAuth bootstrap and paired-device routes have distinct policies. Unknown paths do not fall through to a browser shell.

Paths below are relative to `/api/v1` and describe the code in this revision, not a public API grant.

| Area | Routes |
| --- | --- |
| Operational probes | GET /health, GET /version |
| Google sign-in | GET/POST /auth/google, GET /auth/google/callback, GET /auth/me, POST /auth/logout |
| Students | GET/POST /admin/students, PATCH /admin/students/:id, GET /admin/students/:id/audit, GET /admin/students/export.csv, POST /admin/students/import/{preview,confirm} |
| Hours and Pending | GET /admin/attendance/reports, GET/POST /admin/attendance/reviews, GET /admin/attendance/reviews/count |
| Integration preview | GET /admin/integrations/attendance/hours (System only; [contract and limitations](attendance-integration-api.md)) |
| Users and audits | GET/POST /admin/users, PATCH /admin/users/:id, GET /admin/security-logs |
| Kiosk administration | GET /admin/kiosks, GET /admin/kiosks/audit, POST /admin/kiosks/pair, PATCH /admin/kiosks/:id, POST /admin/kiosks/:id/{activate,deactivate,revoke,test} |
| Kiosk device | GET /kiosk/status, POST /kiosk/pair/{start,claim}, GET /kiosk/attendance/roster, POST /kiosk/attendance/test and /kiosk/attendance/test/manual/{preview,confirm} |
| Local barcode pilot only | POST /kiosk/attendance/barcode, gated by the local synthetic pilot flag |

The registration bootstrap and minimal status read do not substitute for a device credential. The roster and attendance operations verify device and mode, activation, and origin as applicable. The standard hosted configuration does not enable the live roster or official barcode pilot. Test mode is isolated. Sheets and other expanded reporting are planned capabilities, not available routes. General attendance corrections, reversals and human-created sessions are deferred, not v1 deliverables. Enrollment is separate from attendance.

Cover new protected operations in the HTTP integration matrix in [human-auth.test.mjs](../tests/human-auth.test.mjs): signed out, revoked, device credential, Mentor, System, wrong host and write origin as applicable. Keep explicitly public probes, sign-in and setup behavior covered separately.

# 12. Repository and delivery

apps/server — Express API, business logic and static hosting

apps/admin — React Admin data layer and Radix UI

apps/kiosk — Lightweight React kiosk and enrollment UI

packages/shared — Shared Zod schemas, types and pure attendance rules

apps/server/src/prisma — Prisma 8 contract and emitted artifacts; migrations/ — reviewed migration plans and snapshots

tests — Integration and Playwright e2e tests

docs — PRD.md, ARCHITECTURE.md, DEVELOPMENT.md, DEPLOYMENT.md, KIOSK_SETUP.md, OPERATIONS.md

.github — CI workflows and Dependabot

Root — AGENTS.md, README.md, package.json, package-lock.json, compose.yaml, Procfile, .env.example, .gitignore

One repository, npm workspaces and one deployable modular monolith. AGENTS.md records architecture, coding conventions, testing, security boundaries and dependency policy. Keep documentation synchronized with implementation. The private team-owned GitHub repository FRC5892/STARK has been initialized.

# 13. Implementation roadmap

1\. Foundation — First validate Prisma hosting and merge-to-production pipeline; then establish workspaces, TypeScript, Express health endpoint, frontend shells, Prisma/PostgreSQL, Docker Compose, CI and portable hosting configuration.

2\. Authentication — Google login, fixed roles, pairing, activation and revocation.

3\. Roster — Student management, generated IDs, CSV preview/import/export.

4\. Attendance engine — Atomic transactions, duplicate suppression, manual confirmation, retries and integration tests.

5\. Kiosk — Scanner, live presence, checkout progress, network recovery and iPhone failover.

6\. Enrollment — Temporary QR sessions, automatic enrollment, exception review.

7\. Attendance administration — Missing-checkout approvals, bulk operations, stray-check-in dismissals and audit; general corrections/reversals deferred.

8\. Reporting — Overlapping periods, thresholds, dashboards and CSV exports.

9\. Production readiness — Hardware tests, security review, backups, recovery and documentation.

Phase 1 exit criteria: clean install, local migration and seed, readiness endpoint, all three frontend shells, passing CI, verified merge-triggered deployment and migration, custom domain HTTPS, Google OAuth and persistent sessions, PostgreSQL transaction/locking tests, backup/restore and Pi performance baseline. No real student data in development. The pinned stack runs on the hosted foundation, and CI verifies the deployed release. Physical Pi testing and independent backup restoration remain acceptance checks; see the [synthetic pilot checklist](PILOT_CHECKLIST.md).

# 14. Lightweight frontend and connectivity

## Frontend build and cache policy

Vite emits separate kiosk, enrollment and admin entry bundles; kiosk excludes the Admin runtime and enrollment code. Use native CSS, system fonts, SVG, compressed responses, minimal rendering and no third-party runtime assets. The kiosk-only service worker caches static shell resources for recovery after a successful warm launch; never cache API data or enable background sync. Serve hashed static assets with Cache-Control: public, max-age=31536000, immutable; entry HTML and unversioned static files with no-store; disable static ETag/Last-Modified validators to prevent stale conditional responses; sensitive APIs with no-store. Retain old assets during deployment where practical or recover from missing chunks via controlled reload without losing pending requests.

## One responsive kiosk interface

Use a single kiosk route and lightweight Vite entry bundle for the Pi and authorized mobile browsers. Apply responsive CSS to adapt scan input, native numeric keyboard and touch submit, confirmations, presence and network/recovery controls to narrow portrait and landscape widths. Share all runtime state, API calls, pairing, activation, authorization and idempotent recovery paths; no separate phone kiosk route, bundle, feature flag, or device-specific attendance workflow. The Pi remains the primary optimization target and phones are emergency alternatives. Device registration identifies a browser instance, not a distinct application. Test the same route at mobile and monitor widths, and verify handheld scanner throughput on the physical Pi and manual entry on iPhone.

## ConnectivityManager

Use one lightweight manager per loaded kiosk. Browser online/offline events trigger reassessment; actual same-origin API responses are authoritative. Presence success establishes application/database readiness; otherwise use a minimal health/readiness endpoint with expected JSON marker and database check. Reject unexpected redirects, HTML and invalid response shapes; use bounded request timeout. Distinguish connecting, online, unreachable, service unavailable (e.g. 503), and unauthorized/standby (401/403 or explicit activation state). Do not treat authentication errors as network failure. No redundant heartbeat during successful polling.

## Scheduling and recovery

Proposed presence polling: 5 s with students present, backing off to five minutes when empty (including extended inactivity); retain a lightweight periodic status/readiness check for unattended deployment discovery. Before accepting a scan when readiness is stale, verify readiness and activation. Hidden tabs pause presence polling but may reconcile pending requests while running; browser suspension may delay recovery. One presence/probe in flight, cancel obsolete requests. Retry failures with jittered exponential backoff 2, 4, 8, 16, 30, 60 s capped at 60 s; reset on success. No busy loops, WebSockets or artificial keep-alives.

## Offline boundary and privacy

Loaded UI and local clock continue; retain last presence only in memory with stale label and last successful timestamp; clear on known revocation or local meeting-date rollover. No offline roster, new attendance queue, identity lookup, hours, enrollment or admin mutations. Persist only in-flight UUID/payload in native IndexedDB before dispatch; recover after reload once app is reachable. Same student retries same UUID; other students independent when online. Reconcile before allowing another toggle for that student. Definitive outcomes clear pending data; revoked credentials preserve unresolved data for authorized recovery. Fresh offline launch not guaranteed.

## Performance validation

Proposed compressed initial kiosk JS ≤100 KB and CSS ≤10 KB; cached startup ≤500 ms, typical warm scan acknowledgement ≤500 ms, idle CPU ≤2% (document process scope, sampling window and CPU normalization). CI checks bundle sizes; physical Pi 3B+ measures startup, memory, CPU and scan latency. Test captive portal HTML/redirect, database outage, hosting cold start, inactive/revoked device, network loss before/during submission, restart and idle wake. Targets are unvalidated.

# 15. Provider-neutral deployment

Preferred platform: Prisma Compute + Prisma Postgres, initially free with a paid upgrade path; Heroku is fallback. Single-provider hosting and CI-gated automatic deployment on merge to main are mandatory selection priorities. Target \$10–15/month as a planning budget, not a guaranteed ceiling. Validate current pricing, quotas, runtime compatibility (including Express, Passport and sessions), cold starts, team ownership and privacy approval. Use team-owned domain, managed HTTPS, environment configuration, standard Node commands and PostgreSQL connection URL. Isolate provider-specific deployment configuration; prefer short-lived OIDC credentials where supported. Automate migrations in a controlled release step, never per request. Verify readiness after release; serialize deployments and use backward-compatible migrations. Daily encrypted independent backups to school-approved storage; validate scheduling, monitor failures and test restoration. Document rollback and DNS cutover. No artificial keep-alives.

# 16. Efficient requests and database access

Efficiency through simplicity: minimize unnecessary network requests, SQL operations, data transfer and client processing where practical. Prefer framework-native capabilities, efficient queries, request consolidation and standard browser caching. Correctness, security, reliability and maintainability take precedence over marginal savings. Do not introduce disproportionate complexity or additional infrastructure solely to reduce usage.

Consolidate related response data when useful: presence, activation/configuration version and application version; include updated presence and checkout progress in scan responses where efficient. Avoid redundant follow-up requests and overlapping polls. Preserve immutable idempotent scan outcomes; do not treat replayed presence as fresh.

Use Prisma projections, relation queries, batching and PostgreSQL aggregation; avoid N+1 patterns. Index common filters and joins based on actual query plans. Prefer ORM-native queries unless correctness or measured performance justifies parameterized SQL. Do not add Redis, complex cache synchronization, WebSockets or denormalization solely for savings. Never weaken authorization revocation or transactional guarantees.

Application version updates: compile the release ID from STARK_VERSION into admin/kiosk bundles (local builds use local); the server advertises the same ID in X-STARK-Version on API responses. Admin checks existing responses and a lightweight no-store GET /api/v1/version on resume and every five visible minutes; kiosk reuses status/attendance responses and adds no version polling. The probe is public release metadata only and does not query the database. Before an automatic reload verify the target version is still reachable with one probe. Defer reload while hidden, offline, editing, in-flight mutations, pairing, scan/manual confirmation, unsaved changes or unpersisted pending requests. On failed probe keep the loaded UI; later normal API activity may retry. A timestamp in sessionStorage per old/new build pair limits automatic reload attempts to once per five minutes if stale HTML or a rolling deployment serves the old bundle. Retry through existing API responses after the cooldown, rather than requiring manual intervention. A healthy idle visible kiosk discovers a release on its normal five-minute status cycle; preserve this behavior when replacing status with attendance presence/readiness polling. Automatic and manual reloads replace the document URL with an updated stark_reload query value, preserving other query parameters and fragments to bypass stale Home Screen HTML without adding history entries. Production release verification checks actual HTML and bundle cache headers and the current release ID inside the admin/kiosk JavaScript. Both screens offer Reload app; the kiosk uses a low-emphasis, labeled 44px icon button in the same header row as the title to preserve attendance space at mobile and monitor widths; manual reload waits for active operations and pairing, and confirms before discarding admin drafts. Persist kiosk requests before dispatch and reconcile after reload; preserve existing credentials. No service worker or additional dependencies. Future editable screens must explicitly declare reload-dirty/busy state (data-reload-dirty/data-reload-busy), annotate editable controls with their last saved baseline (data-reload-value), and use appFetch or equivalent guarded request plumbing. The reload guard checks both rendered draft flags and live input/select/checkbox values against their baseline, including autofill and changes awaiting a React commit; protect pending attendance requests and manual confirmation before enabling updates on the attendance screen. Distinguish an empty, ready scanner input with persistent focus from actual entry in progress so normal scanner focus cannot indefinitely suppress unattended updates. Authorization-triggered removal of privileged state is independent of these guards.

Measure HTTP requests and SQL statements per scan and presence refresh, including authentication and transaction overhead. Establish baseline in Phase 1 for available endpoints and later for attendance; monitor monthly projected usage, latency and Pi CPU/memory. Set usage budgets after measurement. Do not log student IDs or sensitive payloads in metrics.

## Approved implementation decision (2026-12-15)

Prisma 8 is the single ORM and migration system throughout STARK, not a temporary provider experiment. Pin compatible CLI and PostgreSQL ORM release-candidate versions explicitly; use the native Prisma 8 data contract, generated JSON and types, and reviewed migration plans. Commit contract artifacts and migrations and verify them in CI. Do not introduce Prisma 7 client APIs. PostgreSQL remains the portable database; parameterized raw SQL through Prisma is permitted where advisory locks or constraints require it. Validate release candidates using synthetic data only; provider deployment, eligibility correctness, security, school approval, and operational readiness remain mandatory before real student data.

## User account management implementation

The system administrator's Users tab approves a normalized Google email and a fixed role. This is an allowlist, not an email invitation service. The existing Google testing audience restriction still applies. Security logs return the latest 100 records. The user account list returns only ID, email, display name, role, enabled state and whether a Google subject is bound (not the subject itself). Email and Google subject are immutable through administration; no hard deletes.

GET /api/v1/admin/users returns {users}; POST accepts {email, role}; PATCH /api/v1/admin/users/:id accepts {role?, active?}. Mutations require exact canonical Origin and an active system administrator. The identity-binding advisory lock also serializes user account mutations, including an actor permission recheck under lock. Removing or demoting the final active, Google-bound administrator returns 409 even if other administrators have been invited but have not signed in. Role changes apply at the next authenticated request; disabling/reactivating deletes existing sessions for that account. Audit events are committed atomically with each change: USER_ADDED_<role>, USER_ROLE_<old>_TO_<new>, USER_DEACTIVATED and USER_REACTIVATED. No-op changes create no audit event. GET /api/v1/admin/security-logs returns {logs}; actor and target IDs remain linked to existing accounts. Both endpoints are no-store. Staff lists are intentionally unpaginated for the small staff count; historical log pagination is deferred.

## Mobile-first administration UI

The [STARK UI style guide](UI_STYLE_GUIDE.md) is the source of truth for visual and interaction conventions. Shared values live in `packages/shared/src/brand.css`. The entries share CSS but not the Admin runtime. Kiosk keeps native controls; Enrollment shares Radix form controls with Admin without importing the Admin data layer.

Home Screen builds declare their palette in theme-color metadata and use safe-area environment values. The outer Admin tab dock reaches the viewport's top edge; only the inner strip scrolls horizontally. iOS or foldable system chrome can be outside the drawable viewport, so validate it on physical devices. Admin does not use a service worker or a proprietary viewport-reset workaround.

The admin entry advertises a full-bleed PNG Apple touch icon (180×180) and a simplified PNG favicon (32×32), packaged as static assets under /admin/. The Home Screen mark uses a brighter blue diagonal gradient on an eight-tooth solid gear, a vertical navy background gradient, and subtle drop shadows on the gear and bright orange speedometer needle centered on the gear, pointing 22.5° above horizontal between teeth and extending beyond its silhouette. The needle is one continuous tangent shape. The favicon retains the same needle over a simple translucent circle to improve readability at small sizes. Editable SVG masters are kept in `apps/admin/branding/`; export the corresponding PNGs at the specified sizes when changing them, without adding runtime dependencies. iOS applies its own rounded mask. Existing Home Screen shortcuts may need to be removed and re-added to refresh their icon; do not change the application identity or add a service worker for icons.

The kiosk entry uses its own Home Screen title (STARK Kiosk), full-bleed 180×180 Apple touch icon and 32×32 favicon under `/kiosk/`, distinguished from the admin gear by a blue barcode and orange scan line on the same navy gradient. Both PNG sizes use the editable master `apps/kiosk/branding/home-screen.svg`. The shortcut opens the existing kiosk route on every device and does not create a separate phone application or bypass kiosk pairing. A kiosk-scoped worker can restore the static shell but cannot restore an API connection or authorize offline check-ins.

Settings is System-only and groups Users and Kiosks; legacy Users, Kiosks, and Settings bookmarks still open their respective screens. Fetch the device list only when Kiosks is the active Settings view. Hours, Pending, and Students are available to both roles at the top level. The shared Add dialog uses the draft guard; Admin controls keep native validation and reload-baseline data on the actual input. See the [UI style guide](UI_STYLE_GUIDE.md) for layout, responsive forms, and copy.

## Kiosk device identity implementation

Pair start generates a 256-bit random browser secret in a ten-minute HttpOnly SameSite=Strict cookie (Secure on the canonical HTTPS origin), with a separate ten-character hexadecimal human code derived from that secret. Store only hashes of the secret and code. The authenticated system administrator approves the code and names the device under the staff identity and activation transaction locks; registration begins in standby. After the initiating browser generates a pairing code, it checks for approval automatically on resume and through its existing visible status cycle, with Check approval available as an immediate manual check. The kiosk title row displays a compact, live, explicitly labeled activation badge using semantic colors (green Active after confirmed authorization, amber Standby/Pairing, neutral Checking/Needs setup, red Offline for failed reachability, red Unavailable for a failed server response); it wraps if needed without adding a permanent separate status row. Offline takes precedence over cached activation. Browser offline events immediately clear green and abort a pending status cycle; online events trigger a serialized status check, with Checking shown until a valid response arrives. The provisional shell uses a ten-second timeout per operation and rejects redirects, HTML and malformed status payloads (e.g. captive portals); API errors do not imply working attendance. Skip polling and manual reload while browser-reported offline, allow retry once connectivity returns, and do not introduce extra periodic requests. Future attendance recovery/pending and update notifications remain separate from the activation badge. A labeled waiting indicator and decorative spinner show the pending approval state; after claim, standby displays a waiting-for-activation spinner and transitions to active automatically. Honor reduced-motion preferences. The browser calls the same server-validated claim operation; without administrator approval the response remains pending. After approval the browser secret becomes its persistent one-year renewable HttpOnly device cookie. No changes to pairing authorization or activation; no additional kiosk polling loop. Server credential validity is not time-limited. Reclaim by the same browser is idempotent until challenge expiry to tolerate a lost response. Expired challenge rows are removed during pair start; permanent device history is retained. Exact Origin/Host checks protect mutation and credential boundaries. Initial rate caps per instance per minute: pairing start 30, approval 20, claim 100, status 300. Reassess caps during hardware/load acceptance. The provisional setup shell checks status every five minutes while visible and immediately on foreground/focus, back-forward restoration or network reconnection. Use a single cadence-controlled timer: every five seconds during an unexpired pairing (claim instead of status) and for the first two minutes after entering standby, then return to five minutes. Active kiosks use normal cadence. Do not poll while hidden or overlap requests. Coalesce resume events and serialize checks with user actions; replace the status cycle with normal presence/readiness activity in the attendance phase. Throttle last-seen persistence to once per minute per device.

Activation uses a nullable unique open_slot constrained to 'active' for open rows, null for closed rows; the database allows one open activation. All activation and future attendance transactions must acquire pg_advisory_xact_lock(5892,6244). Human administrative mutations take the identity lock (5892,6245) first, revalidate the actor, then acquire the activation lock. Commands require the expected current activation ID, rejecting stale confirmation with 409. Switching closes the previous activation and creates a new UUID in one transaction, never reusing the old ID. Device revocation closes any active activation; separate immutable kiosk audit rows identify actor, device, action and details. The hosted default does not enable official kiosk attendance mutations or classroom roster reads.


### Synthetic barcode pilot

Use a disposable local database, the approved local kiosk configuration, and `STARK_BARCODE_PILOT=true` to enable the scanner UI and same-origin POST `/api/v1/kiosk/attendance/barcode`. The normal cloud release does not opt in. A paired, active device can start new scans; standby can only reconcile original payloads from its own earlier activation. The endpoint rate-limits barcode requests separately from status and pairing, does not return ID/name data, and rejects all but two reserved fixtures before writing. Reconnection retries the same payload with the original activation and request UUID; it never substitutes new credentials or guesses a result.

Use Code 128 test labels whose exact payload is `STARK:00000000001234` or `STARK:00000000001235` and configure the scanner to send Enter after the barcode. Encoding the prefix in the synthetic label avoids changing scanner settings for this pilot. Unprefixed input and keypad Enter are not accepted as barcode scans. The kiosk must be online when a scan is captured; it writes unresolved scans to IndexedDB before sending. User-visible check-in or checkout requires a valid committed response. Nothing in this pilot enables a live school ID test.

### Test mode for a paired kiosk

System administrators can start a 30-minute test for one registered kiosk or end it early. A standby kiosk can test while the main kiosk remains active; setting an active kiosk to test mode does not move the active slot, but that device cannot make new official attendance transitions during the test. The existing device cookie and Origin rules still apply. Starting or ending a test is audited, and requests carry the expected test ID so a stale Admin view cannot end a newer session.

The kiosk uses the same page, scanner input and persisted-request handling as the local barcode pilot, but routes these requests to a separate test endpoint. On each scan the server verifies the paired device, current test ID and expiration. Test mode accepts reserved printed samples and numeric badge or manually entered IDs. Use synthetic IDs in acceptance checks. A test has fresh check-in/out state, duplicate suppression, and same-device original-request replay; its receipts are stored solely in the kiosk test table, with no roster, attendance session, reporting, or eligibility writes. Old test receipts are pruned for that device when another test starts after the retention window. Device revocation ends its test. Ended or expired tests cannot accept new scans; a previously recorded request can return its original result while the receipt is retained.
