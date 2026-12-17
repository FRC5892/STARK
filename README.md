# STARK

**Student Time and Attendance Record Keeping**

STARK is an attendance management system for two FIRST Robotics Competition (FRC) teams. It will help both teams track student attendance and participation hours.

- Team 5892 — Energy Heroes
- Team 6243 — Energy Nerds

## Development status

The hosted Phase 1 foundation is running at [app.energy-stark.com](https://app.energy-stark.com) with synthetic data only. Attendance is not yet available. The owner confirmed the initial Google administrator sign-in; the staff access screen supports role assignment, deactivation and security audit review.

## Project documentation

- [Product Requirements Document (v2.2)](docs/PRD.md)
- [Technical Design Document (v0.6)](docs/ARCHITECTURE.md)
- [Phase 1 foundation plan](docs/FOUNDATION.md)
- [Contributor and coding agent instructions](AGENTS.md)

The documentation baseline precedes application scaffolding. Hosting and release checks have passed; staff/device access management, backup/restore, hardware performance and production readiness remain to be validated.

## Local development

See [Development setup](docs/DEVELOPMENT.md) and [hosting feasibility](docs/HOSTING_FEASIBILITY.md). See [deployment setup](docs/DEPLOYMENT.md) for the CI-gated synthetic-only deployment; the identity migration and both live origins have been verified. See [Google sign-in setup](docs/GOOGLE_AUTH_SETUP.md) for the next owner setup.
