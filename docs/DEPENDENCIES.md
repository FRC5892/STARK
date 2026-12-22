# Dependency policy

Keep STARK small enough for the team to maintain. Reuse a dependency we already ship, a platform feature that meets the supported browser and Node targets, or a small piece of project code before adding a package. Do not write our own OAuth, session security, input validation framework, or database toolchain just to lower the count.

## What earns its place

| Area | Keep | Why |
| --- | --- | --- |
| Admin | React Admin `ra-core`, Radix Themes and Primitives, TanStack Query | `ra-core` handles list/mutation wiring, Radix supplies consistent controls, and TanStack Query owns the in-memory cache. Use the existing stack for standard admin work instead of layering on a second library. |
| Kiosk | React and React DOM; native controls and shared CSS | Keep Admin dependencies out of the kiosk and enforce its existing bundle check. |
| Enrollment | React and React DOM; Radix Themes | Reuse Admin's form controls without pulling in the Admin app, data layer, or QR generator. |
| Server and shared contracts | Express, Zod, Helmet, Express Rate Limit | Keep HTTP routing, boundary validation, security headers, and throttling on established, reviewed packages. |
| Sign-in and session storage | Passport and its Google strategy, Express Session, connect-pg-simple, pg | Keep the tested Google flow and PostgreSQL-backed sessions. These packages cover separate responsibilities. |
| Persistence and deploy | Prisma ORM and migration tools, Prisma Composer and cloud integration, required peer dependencies | Keep the owner-approved matched Prisma release-candidate stack. The root pins for Effect and Temporal support the Prisma toolchain; don't remove them just because app files don't import them. |
| Development only | TypeScript, ESLint and its TS integration, Vite, Playwright, Nock, and type declarations | Use the built-in Node test runner where possible. Playwright tests real browser behavior; Nock isolates Google exchanges in integration tests. Keep tools out of production bundles. |

The manifests and lockfile are the exact inventory. The December 18 audit found 39 distinct direct external package names across the workspace manifests, including 19 declared in runtime dependencies (some are toolchain peers) and 23 in devDependencies, with 3 names in both. This is a baseline, not a target; what ships to each client matters more than the raw count.

## When a PR changes dependencies

- Say what the package replaces, why existing code or platform APIs aren't enough, and where it will ship. Prefer fewer direct and transitive packages, no duplicate libraries, and the smallest usable scope.
- Inspect the manifest and lockfile diff and use `npm explain <package>` for surprising entries or potential removals. Check entry points, configuration, generated code, CLI usage, and peer requirements before marking a package unused.
- Separate dependency updates from unrelated feature changes. No blanket version bumps or auto-merging dependency PRs. Review security and compatibility fixes in scope; upgrade the matched Prisma stack deliberately as a unit.
- On removal or replacement, run `npm ci` and the affected checks. For browser paths run the relevant end-to-end tests and `npm run check:bundle`; for identity and database paths run integration and migration checks before merging.

## Temporary overrides

Prisma's packaging toolchain currently resolves `tar` through `@mapbox/node-pre-gyp`. The root override is scoped to that parent to use a patched version. Remove it once the supported upstream dependency chain resolves a patched `tar` on its own and the clean-install and Composer artifact checks pass.

### Enrollment QR

Admin uses `qrcode-generator` 2.0.4 (MIT, no runtime dependencies) to encode temporary enrollment links locally. The browser renders the code to PNG using Canvas; no third-party request receives the link. Neither the kiosk nor the student enrollment entry imports the QR library.
