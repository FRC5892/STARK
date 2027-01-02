# Attendance CSV export

The dedicated read-only attendance integration API has been retired. Use the [Google Sheets sync](GOOGLE_SHEETS_PRD.md) reporting copy or the authenticated manual CSV export below. No public or machine-authenticated attendance feed exists.

## Manual Hours CSV in Settings → Sync

```http
POST /api/v1/admin/attendance/reports/export?from=2026-12-01&to=2026-12-19
Origin: <STARK origin>
```

System Admins can download CSV through Settings → Sync → Attendance hours → Export CSV. The endpoint requires the System Admin report-export permission; mentors cannot request a bulk export directly. Roster CSV transfers are also under Sync. See the [Google Sheets sync PRD](GOOGLE_SHEETS_PRD.md). Both dates are required; the export selects every student in the applied range in one query, not just the current page. Do not include a page parameter. The export writes a transfer audit record, so it is a POST that requires STARK's exact Origin: a link on another site cannot start a download or record a false export for a signed-in System Admin. The roster export (`POST /api/v1/admin/students/export.csv`) follows the same rule.

The UTF-8 CSV has Student, Student ID, Hours, Approved, Total, Pending checkouts, Meetings and Sessions. Hours use two decimal places, the Student column uses the same label as Hours, and formula-like text is escaped. Student ID is the full seven-digit ID of every student in the file, as a quoted text cell like the roster export, so students with the same name can be told apart and rows matched back to the roster. The file keeps leading zeros; a spreadsheet app may drop them on open (Excel does when the file is opened directly), so import the column as text to keep them. The combined Students list shows masked IDs; the legacy paged attendance totals API only shows an ID for ID-only students. The filename includes the date range.

This is an authenticated, no-store download, not an automated Sheets connection. Share exported student records only with authorized recipients.
