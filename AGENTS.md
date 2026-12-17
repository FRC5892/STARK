# STARK contributor instructions

STARK (Student Time and Attendance Record Keeping) serves FRC teams 5892 and 6243. Read [PRD](docs/PRD.md) and [architecture](docs/ARCHITECTURE.md) before changing code. The PRD controls product behavior; the technical design controls implementation choices unless an approved decision supersedes it. Record disagreements, proposed changes and unresolved decisions explicitly rather than silently altering requirements.

## Development
- Follow the phased roadmap. Work on a branch, open a pull request against main, and summarize scope, validation and remaining risks. Do not merge or deploy without the agreed review process.
- Use TypeScript, npm workspaces, React/Vite, React Admin OSS/MUI for administration, Express REST, Prisma and PostgreSQL. Keep a single deployable application and the kiosk, enrollment and admin entry bundles separate. Use mature packaged functionality; avoid unnecessary abstractions, dependencies and paid library features.
- Build admin and mentor tools mobile-first: core tasks work on a 320 CSS-pixel portrait viewport without horizontal page overflow. Adapt to desktop with wider layouts; test light and dark contrast, long student/staff names and touch-friendly controls. Keep kiosk requirements separate. Use the shared 4px-based spacing tokens; keep closely related labels and controls grouped, separate distinct sections and expanded disclosures by at least 24 CSS pixels, and maintain consistent vertical rhythm at every viewport. Prefer layout gaps to ad hoc margins.
- Pin compatible versions through the lockfile; use npm ci. Owner-approved exception: Prisma 8 release candidate is the ORM and migration system for the entire app. Pin exact compatible CLI/runtime versions, use synthetic data only until production gates are approved, and do not introduce Prisma 7 APIs. Prefer schema validation via Zod and ORM-native queries. Use reviewed parameterized SQL where locking, constraints or measured performance requires it.
- Test through Docker Compose with synthetic data and PostgreSQL matching production. Use the Node test runner, PostgreSQL integration tests and Playwright. Add or update tests for changes; report commands actually run and failures. Do not represent unrun hardware or cloud tests as passing.
- Update affected docs, API contracts, migrations and acceptance criteria in the same PR. No production secrets, student roster, real student IDs, or production exports in Git, fixtures, logs or CI artifacts.

## Non-negotiable behavior and security
- Authorize every protected operation on the server. Human Google authentication and kiosk credentials are distinct. Mentors operate attendance and roster; system administrators additionally manage roles, devices and technical settings.
- Only one active kiosk can mutate attendance. Store immutable UUID/payload and original committed outcome atomically with attendance transition. Replay is not a new toggle. Standby reconciliation, stale requests and activation races must follow the PRD; ambiguous unseen requests are reviewed, not guessed.
- Missing checkout earns zero approved time until mentor approval. Never fabricate checkout timestamps. Preserve original events, source and kiosk identity; adjustments, approvals, reversals and roster changes are auditable. Store and calculate exact durations before display rounding.
- IDs are numeric strings, not numbers. Manual entry requires identity/action confirmation; recognized barcode scans are fast and do not require confirmation. Preserve leading zeros.
- Public enrollment is a separate temporary-token flow; do not implement public attendance QR, public hours lookup, rankings on the kiosk, location collection, camera scanning, or new attendance while offline.
- Keep the Pi 3B+ a thin browser terminal: no local roster, no service worker at launch, no admin UI libraries in kiosk bundle, no busy polling. Persist only unresolved in-flight requests before dispatch; never indicate success until server confirmation.
- Enforce secure credentials/cookies, CSRF protection, rate limits, minimal data exposure, no sensitive API caching, redacted logs and revocation. No real student data until school/team privacy and operational requirements are approved.

## Release workflow
- One production environment, no hosted staging. Prefer Prisma Compute + Prisma Postgres, with Heroku fallback; compatibility, cost and migration/deployment workflow must be validated before provider commitment.
- Protected main, required CI gates and automatic merge-triggered production deployment are the goal. Control migration execution; verify readiness. Do not create paid resources, configure production OAuth, change DNS, upload real student records or assume provider credentials without owner authorization.
- Prioritize correctness, privacy, maintainability and throughput over marginal network or database savings. Measure before adding infrastructure.
