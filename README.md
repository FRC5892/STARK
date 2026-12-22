# STARK

**Student Time and Attendance Record Keeping**

STARK tracks student attendance and participation hours for two FIRST Robotics Competition (FRC) teams.

- Team 5892 — Energy Heroes
- Team 6243 — Energy Nerds

## Features

- Student roster management, self-enrollment and CSV import/export
- Kiosk check-in and checkout, including scanner and keypad support
- Attendance hours reporting and missed-checkout review
- Google sign-in, role-based access and audit history

Google Sheets integration is planned.

## Project documentation

- [Product requirements](docs/PRD.md)
- [Architecture and API routes](docs/ARCHITECTURE.md)
- [Attendance integration API preview](docs/attendance-integration-api.md)
- [Phase 1 foundation plan (historical)](docs/FOUNDATION.md)
- [UI style guide](docs/UI_STYLE_GUIDE.md)
- [Contributor and coding agent instructions](AGENTS.md)

Use the [synthetic pilot checklist](docs/PILOT_CHECKLIST.md) to record physical kiosk failover, an independent restore rehearsal, and the remaining checks before using real data.

## Local development

See [development setup](docs/DEVELOPMENT.md), [dependency policy](docs/DEPENDENCIES.md), [deployment operations](docs/DEPLOYMENT.md), and [Google sign-in setup](docs/GOOGLE_AUTH_SETUP.md). The [hosting feasibility study](docs/HOSTING_FEASIBILITY.md) records the original evaluation.
