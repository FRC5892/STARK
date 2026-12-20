# STARK

**Student Time and Attendance Record Keeping**

STARK tracks student attendance and participation hours for two FIRST Robotics Competition (FRC) teams.

- Team 5892 — Energy Heroes
- Team 6243 — Energy Nerds

## Development status

The hosted app at [app.energy-stark.com](https://app.energy-stark.com) is for synthetic validation. Admin supports approved Google sign-in, student roster management, Hours, Pending checkout review and audit, plus System-only user and kiosk settings. Paired kiosks support isolated Test mode. Official kiosk check-ins and the classroom roster are not enabled in the standard hosted configuration. Public enrollment and Google Sheets integration are planned, not available.

## Project documentation

- [Product requirements](docs/PRD.md)
- [Architecture and API routes](docs/ARCHITECTURE.md)
- [Attendance integration API preview](docs/attendance-integration-api.md)
- [Phase 1 foundation plan (historical)](docs/FOUNDATION.md)
- [UI style guide](docs/UI_STYLE_GUIDE.md)
- [Contributor and coding agent instructions](AGENTS.md)

Hosting and release checks have passed. Use the [synthetic pilot checklist](docs/PILOT_CHECKLIST.md) to record physical kiosk failover, an independent restore rehearsal, and the remaining checks before using real data.

## Local development

See [development setup](docs/DEVELOPMENT.md), [dependency policy](docs/DEPENDENCIES.md), [deployment operations](docs/DEPLOYMENT.md), and [Google sign-in setup](docs/GOOGLE_AUTH_SETUP.md). The [hosting feasibility study](docs/HOSTING_FEASIBILITY.md) records the original evaluation.
