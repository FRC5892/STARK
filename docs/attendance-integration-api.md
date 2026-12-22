# Attendance integration API

`GET /api/v1/admin/integrations/attendance/hours?from=2026-12-01&to=2026-12-19&page=1`

This is a read-only preview of the reporting contract. Today it requires an existing STARK System session on the configured Admin host. It is not a public feed or a machine-authenticated endpoint. No Google Sheets integration, new credential, or change to Admin or kiosk behavior is included.

- `from` and `to` are required ISO calendar dates, inclusive in Central time. `page` defaults to 1 and each page contains up to 25 rows. Continue until `hasMore` is false.
- The response contains `from`, `to`, `page`, `rows`, and `hasMore`. Row fields are `studentKey` (STARK's internal opaque identifier), `completedMs`, `approvedMs`, `totalMs`, `pendingCount`, `meetingCount`, and `sessionCount`. No student names, badge numbers, or raw scans are in the payload. Identifiers and hours should still be treated as private.
- The same totals calculation powers the Admin Hours tab. Neither consumer can change attendance via these routes. Responses are not cacheable.
- The integration router requires an authorization middleware before any data handler. A future external mount can supply a separately approved and scoped machine policy without changing calculation or output. Do not reuse browser session cookies as an integration credential.

All API traffic enters through the shared `/api` router. Existing endpoints keep their `/api/v1` URLs. Health and version are explicit public probes, Admin always checks the human session before route permissions, and Google sign-in and kiosk pairing retain their separate policies.

## Manual Hours CSV in Admin

`GET /api/v1/admin/attendance/reports/export?from=2026-12-01&to=2026-12-19`

Mentors and System users with the existing `reports.read` permission can download a CSV via Hours → kebab menu → Export CSV. Both inclusive Central dates are required; the export covers every student in the selected range from one query, independent of the current page. It uses the same attendance totals as Hours. The UTF-8 CSV contains Student, Hours, Approved, Total, Pending checkouts, Meetings, and Sessions; hour columns display two decimals without grouping separators. The Student column uses the same displayed name or provisional ID label as Hours; formula-like text is escaped. The filename includes both dates. Do not add extra student IDs, raw scans, or audit details.

This is an authenticated, no-store, manual download, not a public feed or a Google Sheets connection. Use only an authorized destination for the exported student data.
