# Development setup

Use Node 24 LTS (24.11 or newer, below 25), npm and Docker Compose. STARK uses Prisma 8 RC for persistence and migrations; the approved pins are CLI 8.0.0-rc.45 and PostgreSQL ORM 8.0.0-rc.29. Use synthetic records only.

Choose the setup that suits your task:

| Setup | Best for |
| --- | --- |
| Admin fixture preview | UI changes with no database or Google sign-in |
| Full-stack sandbox | Real database writes and local end-to-end testing |
| Host-run app | Testing real Google OAuth with a separate development client |

`docker compose up --build` starts PostgreSQL 17, migrations and an unauthenticated app on localhost. Open the [landing page](http://localhost:3000/) or go directly to [Kiosk](http://localhost:3000/kiosk/), [Enrollment](http://localhost:3000/enrollment/) or [Admin](http://localhost:3000/admin/). Without auth configuration, the shells cannot submit attendance or enrollment. [Health](http://localhost:3000/api/v1/health) returns 503 if the database is unavailable.

### Admin UI fixture preview

```sh
npm ci
npx playwright install chromium
npm run dev:admin
# Or exercise Mentor access:
npm run dev:admin -- --role mentor
```

This opens the real Admin UI with synthetic API responses and live source updates in isolated Chromium. Changes reset on close; the browser cannot reach the live API or Google. Use pairing code `DEADBEEF01` in this preview only. Close the window or press Ctrl+C to stop.

Run `npm run dev:admin -- --check` for a headless smoke check of both roles. Use the full-stack sandbox or integration tests for permissions and persistence.

### Full-stack sandbox without Google credentials

```sh
npm ci
npx playwright install chromium
npm run dev:full-stack
```

Keep port 3000 free. The sandbox opens independent System Admin, Mentor and unpaired kiosk browser windows. It starts the real app and a freshly migrated, disposable PostgreSQL 17 database. Pair and activate the kiosk to test regular check-in, checkout, keypad entry, enrollment review, Pending and Attendance with synthetic data. Edits persist across reloads and are discarded when the sandbox stops.

The local harness simulates only Google's provider exchange; sessions, authorization, pairing and persistence use the real app. It binds to loopback, blocks external browser requests and doesn't use your production database or .env. Close the windows or press Ctrl+C to stop and clean up.

Run `npm run dev:full-stack -- --check` for the headless attendance, roster, Pending and Attendance smoke test.

### Host-run app with a dev OAuth client

1. Start PostgreSQL: `docker compose up -d db`.
2. Run `npm ci` and `npm run build`.
3. Copy `.env.example` to `.env`. Use the approved local Google OAuth client from [Google sign-in setup](GOOGLE_AUTH_SETUP.md). Export `DATABASE_URL` (and the optional `DIRECT_URL`) in the shell for migration commands.
4. Run `npm run db:migrate`, then `npm run db:validate`.
5. Start the app: `node --env-file=.env apps/server/dist/index.js`. The normal production start command is `npm start` with environment variables supplied separately.

Do not point local development at shared or production databases.

## Checks and migrations

Run the affected checks before opening a PR:

```sh
npm run lint
npm run typecheck
npm test
npm run build
npm run check:bundle
```

With `DATABASE_URL` set to a fresh, migrated disposable database, run `npm run test:integration`. Install Playwright Chromium and run `npm run test:e2e` with port 3000 free. For a kiosk-only memory diagnostic, run `npm run build` followed by `npm run test:kiosk-soak`. The soak creates a synthetic localhost-only server and uses Chromium developer tooling to measure post-GC JS heap, DOM nodes and listeners across 1,200 scans, manual entry, reconnection and accelerated idle polling. Set `STARK_SOAK_NO_INDEXEDDB=1` to exercise the durable localStorage fallback with the same workload, or `STARK_SOAK_NO_STORAGE=1` to exercise one-at-a-time online confirmation without storage. It does not contact production, and is intentionally not a normal CI timing benchmark.

For schema changes, edit `apps/server/src/prisma/contract.prisma`, run `npm run db:generate`, then `npx prisma migration plan --from <latest committed migration target hash> --name descriptive_name` using the actual target hash. Review generated operations and SQL before applying. Commit generated contract JSON/types, migration and snapshot. Verify the full chain on a fresh database. Never use automatic schema synchronization on production.

CI uses PostgreSQL 17, checks migration replay, builds the Composer service artifact, and exercises the headless preview, browser tests and full-stack sandbox. New commits cancel older CI runs on the same PR. Pushes to `main` and manually dispatched runs are independent. See [deployment operations](DEPLOYMENT.md) and [dependency policy](DEPENDENCIES.md).

### Keep tests useful

- Test attendance rules, time boundaries, permissions and data integrity in unit and database tests. Keep real database and full-stack tests; a mocked browser response cannot prove an API is secure.
- Test user-visible actions, keyboard access, error recovery and responsive layouts in browser tests. Exercise each distinct mobile/desktop workflow once; check layout and contrast at other sizes without repeating every write.
- Use a fixed clock for date or expiry rules, and wait for the actual ready state or response instead of a delay. Keep real-time waits only when an actual boundary in the full-stack workflow needs it.
- Never run integration tests against a production or populated database. They require a fresh disposable database and may delete test records.
- Prefer assertions on observable behavior: request payloads and counts, persisted state, accessible controls, record identities, and explicit UI state. Use shared state attributes for otherwise indistinguishable empty/recovery states. Avoid matching complete help or error sentences unless the wording is a safety or privacy guarantee; check the essential meaning rather than punctuation.
- Keep browser layout coverage for clipping, overlap, keyboard access, contrast and responsive breakpoints. Test relative geometry and minimum usable sizes rather than exact design-token values or library-generated class names. Run the full screenshot matrix with `STARK_PREVIEW_DIR`; routine CI uses representative widths. Remove duplicate tests when another test covers the same behavior and failure mode.
- To investigate a browser failure, repeat the relevant test without retries: `npm run test:e2e -- --grep "test name" --repeat-each=10 --retries=0`. Use the same build version when testing automatic updates.

## Human identity foundation

Approved User accounts bind a trusted Google subject to a verified email. Initial bootstrap requires the configured email, no existing users and no prior bootstrap marker. The identity service protects concurrent writes with a transaction lock, resolves the current role from the database, protects the last active System Admin and audits changes.

The integration suite requires a fresh disposable PostgreSQL database without existing user accounts or sessions. It checks bootstrap, duplicate identity rejection, role changes and revocation with synthetic fixtures.

## Human OAuth and session testing

Compose alone supplies the database and port, not OAuth variables. The host Node app uses all five human-auth settings in .env.example or none. The optional Sheets key is separate and only for a disposable test workbook; leave it disabled for ordinary tests. Local sign-in must use `http://localhost:3000`. Use verified Gmail or Google Workspace identities; external-email Google accounts are rejected.

Sessions use signed HttpOnly, SameSite=Lax cookies and a migrated PostgreSQL store. They last 24 hours by default or seven days with **Keep me signed in**; activity doesn't extend the deadline. Production cookies are Secure. The app does not persist provider tokens or create session tables automatically.

Integration tests simulate Google token and userinfo responses to verify PKCE, state, identity binding, session rotation, restart, revocation and logout. Test real sign-in separately with the approved dev OAuth client.

## Kiosk pairing and activation (synthetic only)

1. Open `/kiosk/` on the target browser and generate its pairing code.
2. In Admin as System Admin, open Settings → Kiosks → ⋮ → Add kiosk. Enter the code and device name.
3. The original browser claims approval and shows **Disabled**; use **Check approval** if needed.
4. Open Edit, turn on Kiosk status (Active), save and confirm Activate. The kiosk becomes **Active** in the full-stack sandbox with official attendance enabled. Without that local flag, it shows **Check-in closed**. Use Refresh or wait for the automatic status check.
5. Register another device the same way. Active kiosks can coexist without switching in Admin. Edit also allows renaming, disabling or revoking a device; revocation requires pairing again.

Test mode is isolated from official attendance, and works independently of kiosk activation. Test barcodes are the two longer scanner-only samples; enter an invented seven-digit ID for manual tests. Confirm the seven digit boxes, identity review, name-first receipt, numeric hours and missed-checkout reminder in the appropriate mode. See [local attendance flags](DEPLOYMENT.md#classroom-kiosk-roster) for a disposable regular-attendance rehearsal. Physical scanner, keypad, reconnect and browser credential persistence checks remain [pilot acceptance steps](PILOT_CHECKLIST.md).

For reproducible documentation previews, set `STARK_PREVIEW_DIR` to a local directory and run the relevant Playwright specs on the current build using synthetic fixtures. Only commit screenshots that represent the current UI; never capture real accounts, student records or keys.

CI checks tracked files for high-confidence credential patterns and fails on high or critical npm vulnerability advisories. Keep service-account JSON, private keys and all student exports outside the repository and Docker context; use the approved secret store. The scan is a safeguard, not proof that every credential format is detected.
