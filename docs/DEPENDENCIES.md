# Dependency policy

Keep STARK maintainable for the team. Prefer an existing dependency, supported platform feature or small piece of code. Don't reinvent OAuth, session security, input validation or database tooling just to lower the count.

## What earns its place

| Area | Use |
| --- | --- |
| Admin | React Admin `ra-core` for resource/list wiring, Radix Themes and Primitives for controls, TanStack Query for caching. |
| Kiosk | React, React DOM, native controls and shared CSS. Keep Admin dependencies out of its bundle. |
| Enrollment | React, React DOM and shared Radix form controls. |
| Server/contracts | Express, Zod, Helmet and Express Rate Limit for routing, validation, security headers and throttling. |
| Identity | Passport's Google strategy, Express Session, connect-pg-simple and pg for sign-in and database-backed sessions. |
| Persistence/deploy | Approved matched Prisma ORM, migration tools, Composer, cloud integration and required peers. Effect and Temporal support the toolchain even if app code doesn't import them. |
| Development | TypeScript, ESLint, Vite, Playwright, Nock and type declarations. Use the built-in Node test runner where practical. |

The manifests and lockfile are the exact inventory. Optimize shipped bundles and maintenance, not raw dependency count.

## When a PR changes dependencies

- Explain what the package replaces, why existing code is insufficient and which bundle will ship it. Prefer a small scope without overlapping libraries.
- Inspect manifests and lockfile. Use `npm explain <package>` and check imports, generated code, configuration, CLI and peer requirements before removal.
- Keep dependency updates separate from feature work. Don't blanket-update or auto-merge them. Upgrade matched Prisma packages together.
- Run `npm ci` and affected checks; browser changes need relevant end-to-end tests and `npm run check:bundle`, while identity/persistence changes need integration and migration checks.

## Temporary overrides

Prisma's packaging toolchain resolves `tar` through `@mapbox/node-pre-gyp`. A scoped override pins a patched version. Remove it once upstream resolves a supported patched version and clean installs and Composer artifact checks pass.

### Enrollment QR

Admin uses `qrcode-generator` 2.0.4 (MIT, no runtime dependencies) to encode temporary enrollment links locally. Canvas renders the PNG; no third-party QR service sees the link. The kiosk and student enrollment bundles do not import this library.
