# STARK

[![CI](https://github.com/FRC5892/STARK/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/FRC5892/STARK/actions/workflows/ci.yml)

**Student Time and Attendance Record Keeping**

STARK helps FIRST Robotics Competition teams track student attendance and participation hours. It was built for Team 5892 (Energy Heroes) and Team 6243 (Energy Nerds).

## Features

- Student roster, temporary QR self-enrollment and review
- Paired kiosks with barcode or seven-digit keypad check-in/checkout, current-day presence and isolated Test mode
- Attendance totals, day view, marked meeting calendar, individual history and missed-checkout review
- Google sign-in, role-based access and paged audit history
- System Admin-only CSV import/export and one-way seasonal Google Sheets reporting

**Release status (December 29, 2026):** The attendance workflows and [Google Sheets sync](docs/GOOGLE_SHEETS_PRD.md) are implemented. The hosted validation release does not record official attendance; Test mode is isolated. Real Sheets publication requires a separate approved workbook and explicit activation. The [pilot checklist](docs/PILOT_CHECKLIST.md) tracks what still needs acceptance before using real student data.

The public landing page explains STARK’s purpose and links to Kiosk, Admin and privacy information. It displays no attendance data.

## Screenshots

All screenshots use synthetic sample data.

**Admin · Attendance hours**

![STARK Admin showing date-range attendance totals and inline hours comparisons](docs/screenshots/style/admin-attendance-wide.png)

**Kiosk · Daily attendance**

![STARK Kiosk showing check-in counts, scan controls and student attendance status](docs/screenshots/readme/kiosk.png)

**Admin · Mobile roster**

<img src="docs/screenshots/readme/admin-students-mobile.png" width="320" alt="STARK Admin on a phone showing Roster and Enrollment tabs, filters and roster cards">

## Try it locally

You'll need Node 24 LTS, npm and Docker Compose.

```sh
npm ci
npx playwright install chromium
npm run dev:full-stack
```

This opens Admin and Kiosk with a disposable database and synthetic accounts. No Google credentials are needed. See the [development guide](docs/DEVELOPMENT.md) for other ways to run and test STARK.

## Documentation

- [Product requirements](docs/PRD.md) — what STARK should do
- [Google Sheets sync PRD](docs/GOOGLE_SHEETS_PRD.md) — implemented one-way roster and daily hours publishing; school approval pending
- [Architecture and internal API](docs/ARCHITECTURE.md) — how it works
- [Mentor guide](docs/MENTOR_GUIDE.md) — using kiosk, Attendance, Students, Pending and optional System Admin transfers
- [Attendance CSV export](docs/attendance-integration-api.md) — authenticated manual reporting
- [UI style guide](docs/UI_STYLE_GUIDE.md) — shared design patterns
- [Deployment](docs/DEPLOYMENT.md) — hosting, production variables, domain, releases and recovery
- [Google sign-in](docs/GOOGLE_AUTH_SETUP.md) and [Google Sheets service account setup](docs/DEPLOYMENT.md#google-sheets-connection-test) — separate Google credentials and connection testing
- [Pilot checklist](docs/PILOT_CHECKLIST.md) — checks before using real data
- [Dependency policy](docs/DEPENDENCIES.md)
- [Contributing](CONTRIBUTING.md) and [security reporting](SECURITY.md)

For background, see the [foundation plan](docs/FOUNDATION.md) and [hosting evaluation](docs/HOSTING_FEASIBILITY.md).

## License

STARK is licensed under the [MIT License](LICENSE).
