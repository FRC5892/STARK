# STARK

**Student Time and Attendance Record Keeping**

STARK is an attendance management system for two FIRST Robotics Competition (FRC) teams. It will help both teams track student attendance and participation hours.

- Team 5892 — Energy Heroes
- Team 6243 — Energy Nerds

## Development status

The hosted Phase 1 foundation is running at [app.energy-stark.com](https://app.energy-stark.com) with synthetic data only. Attendance is not yet available. Google sign-in is enabled for approved team accounts. Admin includes student roster management and audit history, plus account roles, deactivation and security audit review. Kiosk device management supports pairing, standby/activation, renaming, revocation and device audit; the kiosk shell remains non-operational for attendance.

## Project documentation

- [Product Requirements Document (v2.2)](docs/PRD.md)
- [Technical Design Document (v0.6)](docs/ARCHITECTURE.md)
- [Phase 1 foundation plan](docs/FOUNDATION.md)
- [UI style guide](docs/UI_STYLE_GUIDE.md)
- [Contributor and coding agent instructions](AGENTS.md)

Hosting and release checks have passed. Use the [synthetic pilot checklist](docs/PILOT_CHECKLIST.md) to record physical kiosk failover, an independent restore rehearsal, and the remaining checks before using real data.

## Local development

See [Development setup](docs/DEVELOPMENT.md) and [hosting feasibility](docs/HOSTING_FEASIBILITY.md). See [deployment setup](docs/DEPLOYMENT.md) for the CI-gated synthetic-only deployment; the identity migration and both live origins have been verified. See [Google sign-in setup](docs/GOOGLE_AUTH_SETUP.md) for the next owner setup.
