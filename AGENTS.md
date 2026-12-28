# STARK contributor instructions

STARK (Student Time and Attendance Record Keeping) serves FRC teams 5892 and 6243. Read the [PRD](docs/PRD.md) and [architecture](docs/ARCHITECTURE.md) before changing code. The PRD defines product behavior; architecture guides implementation. For Google Sheets work, consult the separate [sync PRD](docs/GOOGLE_SHEETS_PRD.md). Record proposed changes and unresolved decisions instead of silently changing requirements.

## Development

- Work on a branch and open a PR against main. Explain what changed, how it was tested and any remaining risks. Do not merge until CI passes and the agreed review is complete.
- Use TypeScript, npm workspaces, React/Vite, React Admin's `ra-core` data layer, Radix Themes and Primitives, Express REST, Prisma and PostgreSQL. Prefer existing resource controllers and data-provider hooks for ordinary CRUD. Use focused logic for attendance, kiosk lifecycle and audited operations.
- Keep one deployable application with separate Admin, Kiosk and Enrollment entry bundles. Keep the kiosk free of Admin libraries. Follow the [dependency policy](docs/DEPENDENCIES.md); reuse mature, free library and platform features before adding dependencies.
- Follow the [UI guide](docs/UI_STYLE_GUIDE.md). Use stock library components, props and styling; do not override their CSS. App shell and responsive layout CSS are fine. Match shared patterns across screens.
- Keep a single responsive kiosk for the Pi and mobile browsers. Support rapid scanning, number-pad-only operation after setup, touch input, narrow portrait and landscape. Avoid device-specific pages and newer, unsupported CSS.
- Use `npm ci` and the lockfile. Prisma 8 RC is approved for the entire application; keep exact compatible versions and generated contract files. Use Zod validation and ORM queries, with parameterized SQL where locking, constraints or performance require it.
- Use the [development guide](docs/DEVELOPMENT.md) for the disposable full-stack sandbox, Node tests, PostgreSQL integration tests and Playwright. Test critical behavior, authorization, auditability and data integrity. Use accessible locators and condition-based assertions; avoid arbitrary sleeps, redundant mutations and brittle geometry checks. Check mobile, wide and both supported themes. Report commands actually run, failures and unverified hardware behavior.
- Update affected docs, API contracts, migrations and acceptance criteria with the change.

## Non-negotiable behavior and security

- Mount API routes under `/api`, with versioned `/api/v1` URLs. Enforce server-side authorization before accessing protected data. Health and version are public; Admin requires a human session and role permissions. OAuth, enrollment and device access have separate policies.
- Mentors manage the roster, enrollment, attendance review and hours. System Admins also manage users and kiosks.
- Only an active, paired kiosk can create official attendance events. Multiple kiosks may be active; enabling one must not disable another. Commit the immutable request UUID, payload and outcome atomically with attendance. Replay is not a new toggle. Reconcile stale, disabled or interrupted requests according to the PRD; don't guess an ambiguous outcome.
- No check-in means no credited hours. A missed checkout earns zero hours until approved; a dismissed check-in earns none. No administrative attendance creation, general corrections or direct hour adjustments in v1. See [PRD](docs/PRD.md) for the rationale. Preserve event timestamps, source, kiosk identity and audit history. Calculate exact durations before display rounding.
- Student IDs are numeric strings; preserve leading zeros. Barcode scans are fast and one-step. Manual entry uses the same identity review in Test mode and official attendance, followed by the same toggle decision as a barcode; never ask the student to select or confirm an attendance action. Do not fabricate names or timestamps.
- Self-enrollment uses temporary session tokens. No public attendance QR, public hours lookup, kiosk rankings, location collection, camera scanning or new attendance while offline.
- Use shared `appFetch` for UI API requests and the `data-reload-busy`, `data-reload-dirty`, and `data-reload-value` guards for editable or in-flight work. Never auto-reload over unsaved edits or unresolved attendance requests. Preserve device credentials and reconcile pending requests after reload. Discover updates through existing kiosk responses, including normal five-minute idle polling. An empty scanner input with focus must not block updates; retry stale-bundle reloads after the cooldown.
- Keep the Pi 3B+ a thin browser terminal. Cache only static shell/assets, not roster or API responses. When durable browser storage is available, persist only unresolved requests before dispatch. Storage is an optional resilience/throughput layer, not a prerequisite for online attendance: without it, hold one request in memory and wait for a server-confirmed receipt before accepting the next scan. Preserve the UUID on retries, warn about lost recovery on reload, and defer automatic reload over unconfirmed scans. Never indicate successful attendance until the server confirms it.
- Keep credentials and sessions secure, protect writes against CSRF, rate-limit public entry points, minimize data exposure and sanitize unexpected-error logs. No credentials, real student IDs, roster data or production exports in Git, fixtures, logs or CI artifacts. Use only synthetic data until school/team privacy and operational requirements are approved.

## Releases

- One production environment; no hosted staging. Prisma Compute and Prisma Postgres are the selected deployment stack. Follow the [deployment guide](docs/DEPLOYMENT.md), review migrations, and verify actual release readiness.
- Require green CI before normal merges. Main branch protections are the goal; verify configuration rather than assume it. The production workflow runs only from eligible main commits.
- Do not create paid resources, change DNS, configure production OAuth or upload real student records without owner authorization.
- Prioritize correctness, privacy, maintainability and scanner throughput. Measure before adding infrastructure.
