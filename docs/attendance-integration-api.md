# Attendance integration API

This read-only preview shares its calculations with the Admin Hours tab. It requires a signed-in System Admin on the configured Admin host. It is **not a public feed or a machine-authenticated API**. Google Sheets integration is planned separately in the [Google Sheets sync PRD](GOOGLE_SHEETS_PRD.md).

```http
GET /api/v1/admin/integrations/attendance/hours?from=2026-12-01&to=2026-12-19&page=1
```

- Both dates are required, inclusive Central calendar dates in `YYYY-MM-DD` format; `from` must not be after `to`.
- `page` defaults to 1. Each page contains up to 25 students. Continue until `hasMore` is false.
- The response has `from`, `to`, `page`, `rows` and `hasMore`.
- Each row has `studentKey` (an opaque internal identifier), `completedMs`, `approvedMs`, `totalMs`, `pendingCount`, `meetingCount` and `sessionCount`. No names, badge numbers or raw scans are returned. Identifiers and hours are still private data.

Responses are no-store. The shared `/api` router applies authorization before protected handlers. A future machine-authenticated integration should use separately approved, scoped and revocable credentials; do not reuse browser session cookies, put secrets in spreadsheet formulas, or expose a public attendance feed.

## Manual Hours CSV in Admin

```http
GET /api/v1/admin/attendance/reports/export?from=2026-12-01&to=2026-12-19
```

Currently mentors and System Admins can download CSV through Hours → menu → Export CSV. The planned [Google Sheets sync release](GOOGLE_SHEETS_PRD.md) moves this action and roster CSV imports/exports to Settings → Sync and will restrict bulk transfers to System Admins at the API boundary; that permission change is not yet implemented. Both dates are required; the export selects every student in the applied range in one query, not just the current page. Do not include a page parameter.

The UTF-8 CSV has Student, Hours, Approved, Total, Pending checkouts, Meetings and Sessions. Hours use two decimal places, the Student column uses the same label as Hours, and formula-like text is escaped. The filename includes the date range.

This is an authenticated, no-store download, not an automated Sheets connection. Share exported student records only with authorized recipients.
