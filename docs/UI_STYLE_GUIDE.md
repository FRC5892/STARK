# STARK UI style guide

Use these patterns across the app. [Shared CSS](../packages/shared/src/brand.css) defines design tokens; change values there, not separately in each app.

Admin uses stock Radix Themes and Primitives with React Admin's `ra-core` for data. Enrollment shares the Radix form controls. Kiosk uses native controls and shared CSS for compatibility with the Pi. The static landing and privacy pages use the same native brand styles and follow system theme; their shared layout is independent of the app bundles.

![Public landing page](screenshots/style/public-home.png)

[Mobile landing page](screenshots/style/public-home-mobile.png) · [Privacy and security](screenshots/style/public-privacy.png)

## Shared components and styles

Prefer existing components before adding a new pattern; fix shared behavior in one place instead of copying markup or CSS.

- Use `StarkPageTitle` and `RefreshIcon` for all three apps and `StarkRadixTheme` for the system-themed Admin and Enrollment. Keep the native Kiosk independent of Radix.
- Use `StudentIdentityTextField` for roster editing and enrollment review, and `EnrollmentIdentityTextField` for student self-enrollment. They share the labels, required fields, seven-digit ID rules and name limits; self-enrollment uses browser autofill, staff editing does not require it. Share `FormGraduationYearField` as well.
- Admin record listings use `AdminRecordList`, `AdminRecordCard`, `AdminIdentityActionCard` (identity with status and action) and `AdminDataTable` with `AdminTableRow`. Keep their record-specific content and accessible labels in each feature.
- Use `AdminSubmitActions` inside the shared evenly spaced dialog form for the Cancel and submit pair. Use `admin-date`'s `ReportDateField` for native date fields and date validation.
- For paged history, reuse `useAdminHistoryPage`, `AdminHistoryContent`, `AdminHistoryList` and `HistoryPagination` within the shared fixed-header dialog. Keep feature-specific record details, error language and permission rules.
- Admin tabs use `AdminTabPage` (hidden tab heading and standard rhythm), `AdminPageSection` for titled groups within a tab, and `AdminSectionCard` for Settings cards with a heading, status pill and description. Put card and row actions in `AdminCardActions`.
- Show label and value pairs with `AdminDetails` (records, histories and settings), record names with `AdminRecordIdentity`, and a record's title with its total or status with `AdminRecordTitle`. Use `AdminBadge` for status pills, `AdminStatusText` for status lines and `AdminRetryError` for a failed load with Retry. `useAdminAction` runs one write at a time and keeps its error beside the add, edit or list area that started it.
- Format meeting days, day ranges, hours, Central times and counts with `admin-format` (`displayReportDay`, `displayDayRange`, `formatReportHours`, `CentralTime`, `countLabel`), not new `Intl` formatters.
- Long emails, links and names use `AdminWrapText`/`FormWrapText` (the shared `stark-wrap-anywhere` class); dialogs render outside the page and do not inherit its wrapping. Enrollment uses `FormErrorText`; the native Kiosk uses `StarkPending` for status lines with a spinner.
- Share layout styles (such as `stark-heading-grid` and `admin-history-list`) and existing brand tokens; use stock Radix props for sizing and spacing. Only create a new abstraction when the pattern is genuinely shared. Inline `style` is reserved for values measured at runtime, such as the keyboard-safe dialog offset.

## Units and vertical rhythm

| Use | Shared spacing token |
| --- | --- |
| Icon and label, closely related details | `--stark-space-1` (4px) |
| Label and control | `--stark-space-2` (8px) |
| Adjacent controls and cards | `--stark-space-3` (12px) |
| Panel padding | `--stark-space-4` (16px) |
| Separate sections | `--stark-space-6` (24px) |
| Larger gaps | `--stark-space-8` (32px) |

Use shared spacing tokens and library spacing props. Use rem for type, unitless line height, and shared safe-area insets. Keep Kiosk touch targets at least 44px, with larger text supported. In Admin, use stock Radix sizing and variants. Do not override component CSS; CSS for app shell, layout and non-library content is fine.

## Kiosk browser compatibility

Checkout feedback displays the student’s credited hours today in the existing toast, with the amount bolder than its label. A compact dated missed-checkout reminder, when needed, stays on one line at normal phone widths. The isolated Test mode labels its hours as test hours and never displays the reminder.

![Checkout with personal hours](screenshots/style/kiosk-checkout-hours.png)

Use established Grid, Flexbox and CSS columns, with ordinary gaps/margins where needed. Avoid container queries, subgrid, CSS anchoring, `:has()`, scroll-driven animations and new color functions for critical layout. Provide fallbacks for fluid type, dynamic viewport height and focus indicators. The build checks CSS compatibility and bundle size; actual Pi browser startup, pairing and scanner behavior still need hardware verification.

## Color, type and feedback

- Admin and Enrollment follow system theme; Kiosk stays dark. Keep shell, header and theme colors consistent.
- Use orange STARK followed by the neutral app name. Use one page heading and meaningful subordinate headings.
- Admin on desktop-sized viewports (1024px and above with a fine pointer) uses the stock Radix 90% theme scale for text, controls, spacing, cards, tables and dialogs. Wide record tables use stock size-1 cell spacing while retaining their normal text size at that scale. The Admin shell uses matching spacing tokens and expands up to 1440px; touch-first Admin, public enrollment and kiosk retain the original density.
- Use the single shared `--stark-orange` token for the STARK wordmark, tab indicators, attendance markers, comparison bars and light-mode primary actions. The stock Radix theme maps its accent scale to that token; do not hard-code colors on individual components. Normal-sized colored text, keyboard focus and the existing dark-mode primary-button treatment retain their contrast-specific colors.
- Dialog Add, enabled Save, Apply, Approve and Update use the shared brand orange. Secondary actions use neutral, soft backgrounds. Confirm destructive actions in red with a clear label. Keep icon buttons square, and use visible labels for Sign out and Reset.
- Use stock Radix Switch controls: jade for Active, amber for Test mode. Show the state in text as well as color. Admin badges use Active, Disabled, Pending (first sign-in) or Revoked; student records use Active or Inactive. Kiosk uses the same jade, amber, gray and red meanings, with a distinct readiness label when check-in is closed, view-only or in Test mode.
- Use clear verbs, plain English and concise copy. Omit final periods in short labels and standalone messages. Use normal punctuation, including final periods, for multi-sentence copy. Use Users, Mentor, System Admin and Settings consistently.
- Use shared AdminLoading, AdminError and AdminEmptyState for loading, errors and empty lists/history. Distinguish an empty roster from no filter matches, no reviews from no audit history, and no data from failed loading. Explain what to do next if a screen is unavailable.
- Keep contrast high, focus visible and motion optional. Don't rely on color alone. Announce real state changes, not background polling.

## Plain-English terminology

Write for the person on that screen. Kiosk and public enrollment copy should be immediately readable by students; mentor copy should give a clear next action. System Admin setup can use exact Google/CSV labels where needed, with technical troubleshooting in the setup guide. Use sentence case and short, direct sentences. Omit periods in standalone labels and short messages; punctuate multi-sentence copy normally, including its final period. Use bulleted lists for multiple names or steps when these are easier to scan. Preserve exact data formats in instructions when required (CSV column names, numeric student IDs, dates). Use recorded hours for scan-based hours, approved hours for mentor-approved hours and total hours for their sum; distinguish meetings from sessions. Avoid repeating the visible title or status in explanatory text. Explicitly describe what a confirmation changes, what it leaves unchanged, and whether data is sent.

| Concept | Use | Avoid |
| --- | --- | --- |
| Google account access | Sign in, Sign out, Google sign-in | Login/logout as button verbs, OAuth |
| People and access | User, Mentor, System Admin | Actor, administrator without a role |
| Kiosk setup | Pair, Pairing code, Activate, Active, Disable, Disabled, Revoke | Enable, standby, registration token |
| Attendance | Check-in and checkout (nouns); check in and check out (verbs); Checked in / Checked out | Mixed title case, toggle |
| Unresolved prior-day attendance | Missed checkout, Attendance reviews, Hours to approve | Flagged check-in, credited hours in the approval form |
| Student information | Student ID, Student details, Preferred first name, Graduation year | Provisional identity, roster record |
| Enrollment | Add session, Open session, Share enrollment, Replace link, Download QR code, Close session | Invalidate QR, download PNG |
| History | User history, Kiosk history, Student history, Review history, Enrollment history; Changed by; readable event labels | Audit log, actor, raw action codes or booleans |
| Recovering from errors | Explain what failed or could not be confirmed, then the next safe action | Raw exception text, unexplained request or storage errors |

Keep **Reload app** (loads the current app again) distinct from **Refresh** (updates kiosk status and roster) and **Reset** (resets/reloads the kiosk screen). Use **Cancel** for abandoning an editable dialog, **Close** for read-only dialogs, and **Retry** for a safe retry. A scan or write that was not confirmed may already have succeeded: say so, and direct users to retry the saved scan or reload to check the result, not to create a second entry. Never promise attendance was saved until the server confirms it. Distinguish disabled kiosks from active kiosks with check-in closed, and Test mode from official attendance.

Use explicit display labels for history events and statuses while retaining original audit records. Do not change existing API error codes or CSV column names for a copy edit. For example, the Hours export retains the established `Pending checkouts` column, while the app displays **Missed checkouts**.

![Plain-English User history with role names and changed-by details](screenshots/style/admin-user-history-language.png)

![Plain-English Kiosk history with named users and readable renames](screenshots/style/admin-kiosk-history-language.png)

## App headers

Use shared heading and identity patterns. Put Reload and Sign out (Admin) or Refresh and Reset (paired Kiosk) at the right of the title. On compact desktop Admin, put the signed-in name and role badge in the top row immediately before Reload and Sign out. Center the name, role badge and buttons on the same vertical axis, using matching stock Radix typography for the name and badge. On narrow or touch-first Admin and all Kiosk screens, keep the name and role/status badge under the title. Allow long names to wrap without pushing the controls off screen. Update replaces the normal reload icon and uses orange, without a separate banner.

![Compact desktop Admin identity beside top-row controls](screenshots/style/admin-header-desktop.png)

Use upper golden-section placement for Admin sign-in and its loading state, with scrolling on short screens. Keep “Keep me signed in” below the button.

## Reference patterns

The cropped screenshots below show the actual app rendered locally with synthetic fixture data. Use current components and the [local Admin preview](DEVELOPMENT.md#admin-ui-fixture-preview) to explore the patterns.

### Admin navigation and filters

- [Sync](GOOGLE_SHEETS_PRD.md): System Admin-only Sync is the third Settings sub-tab. Group Google Sheets setup, roster CSV and Hours CSV in separate action cards. Before activation, Sync writes only the explicitly confirmed sample data; Test connection is a separate synthetic test. Keep the primary Sync action last, after Edit and Activate sync (or Activate next season). Active connections have a live status card with Sync, Pause and Review access (Resume when paused), and a separate next-season setup card. The manual Sync confirmation explains automatic daily sync after 1:15 AM Central and offers an immediate update; the sample confirmation states that samples are manual only. Activation requires the exact school-approved workbook audience, and the fixed-header confirmation explains what data is published, when, to whom, and the effect of pausing. Use shared dialogs for date range, configuration and roster import. The Google Sheets setup dialog explains restricted sharing, shows the configured service account email for copying, and uses the shared text-field trailing action for Test connection beside the spreadsheet link on wide screens and immediately below a full-width link on mobile, with feedback below the group. Test the entered workbook before saving; feedback is bound to that workbook. Save closes the dialog. The transfer history button stays at the right, and bulk transfer permissions are enforced by the API.

- [Admin shell](../apps/admin/src/main.tsx): Attendance, Pending, Students; System Admins also see Settings with Users, Kiosks and Sync. Use Radix Tab Nav underline, divider and shell stickiness for the primary tabs. Within Pending, Settings and Students, use the shared stock Radix SegmentedControl (size 3 normally, size 2 for counted Pending subtabs below 360px; horizontal scrolling is available if labels and counts exceed the width) for Attendance/Enrollment, Users/Kiosks/Sync and Roster/Enrollment, full-width on phones and natural width on wider screens; keep the existing deep-link routes and draft guard. Preserve routes on reload. Don't duplicate tab headings or add separate tab refresh controls.
- Use the shared size-3 surface Radix fields for filters and forms alike. Attendance From, To and Apply share a row when space allows. Stacked date inputs and student-filter fields retain the standard vertical pitch. The Attendance date-range toolbar is an exception to the dialog footer rule: when Apply and Filters wrap below the dates, leave only 12px between the last date field and the action row. Keep Attendance search and total-hours bounds in a stock Radix filter popover on desktop. Sort from the shared AdminSortColumnHeader (native ghost button with direction indicator and aria-sort); repeat a header click or keyboard activation to reverse, reset to page one and preserve the order per account. On cards, keep Sort by in the filter dialog or roster toolbar. On tables, do not duplicate the sort control or sort badge in filters. Use the shared dialog on narrow or touch-first screens, aligned at the top. Constrain its scrollable content only when a focused editable field has a plausible keyboard-reduced visual viewport; fall back to the native modal when a device reports stale or collapsed viewport metrics. Focus its heading rather than opening the keyboard automatically. Show applied criteria in softly tinted orange pills; show Last attended as a sortable date column on tables and in cards only when sorting by it. Apply filters commits and Reset restores defaults. Close with the top-right X to discard unapplied changes; use the same close control in the mobile dialog and desktop popover. Persist applied filters per account, clearing sensitive searches when access ends.
- Keep the Sync History icon button on the right. Use shared AdminMenuFlow so its description shares the same row as the trailing action. Text wraps alongside and beneath the button; lists and forms remain full-width. Use AdminPageText or the page variant of shared empty, error and loading states for standalone page copy. Inset it 16px on both sides to align with card content; alongside a menu, inset 8px vertically (4px below 360px) so a single text line centers with the stock button. Dialog copy keeps its existing dialog padding; controls, cards and menus keep their existing outer alignment. Use sentence-case titles followed by a middle dot and count consistently (for example, Users · 3, Kiosks · 1, Attendees · 0); omit unknown counts on initial loading or errors. Use a shared full-width table title row for the Roster result count (Students · x of n) with a right-aligned Add student button and for Sessions · count with Add session. Users and Kiosks use the same title row with the total count, a direct History icon button, and Add user or Add kiosk. On phones and empty states, use the shared standalone section heading and the same direct action. On narrow layouts, align standalone titles and their subtitles with the outer card border, not the inset card text; leave desktop table title insets unchanged. Use stock Radix primary buttons with the shared plus icon, and restore focus to the button when a dialog closes. Use the shared AdminDataBadge for applied Hours filters. Soft orange pills use the stock Radix accent tint, not the saturated action fill. They are compact, fully rounded, non-interactive labels without an outline, hover or focus states; action buttons remain larger rounded rectangles. Empty states remain plain explanatory copy. Separate titled sections by the larger 32px rhythm (scaled on desktop); the first heading follows its introduction by 24px. Group descriptions directly beneath their headings with a 4px gap, and keep 12px between the heading group and its first card or table. Pending uses the same titled section layout for “Attendance reviews · count”, “Enrollment reviews · count” and “Scans not recorded · count”. In tables, place headings, description and the History button in the shared full-width AdminTableTitleRow above column labels; the title group uses equal vertical insets independent of line count or the optional menu. The History button stays right-aligned, and selected-row actions stay inside the Pending table title row. Keep Dismiss and Approve side by side in each attendance review, and keep Clear selection and Approve selected on the same line even on phones. On cards and empty states, keep the standalone headings. Enrollment keeps its short page description above the Sessions title row. Attendance keeps its existing compact date toolbar. The Add buttons are direct actions in the Roster, Sessions, Users and Kiosks title rows. Students → Roster has one responsive inline row for From, To, name/ID/year search, status and Filters. Valid date changes apply immediately; an invalid range keeps the last valid result. Export all students for explicit dates under Settings → Sync. Each combined student row has the shared History icon button for the applied range and Edit; Attendance rows use the same History icon button for the chosen day. Use the shared fixed-header, paged History patterns; show timestamps in Central time and credit/status without editing controls. Roster change history remains in the Edit student dialog. Restore focus to the action that opened an Add dialog. Use stock Radix menu hover, spacing and matching icons.
- Roster is the default Students sub-tab. Use the shared compact soft amber AdminPendingCountBadge with stock high-contrast text on Pending, combining attendance and enrollment requests but not read-only scan notices. The Pending Attendance and Enrollment subtabs use the same count badge with their respective count. Keep independent reviews and History buttons in each subtab, and session management in Students → Enrollment. Show an empty review section when no submissions need review; keep the Sessions list and its empty state visible. Show distinct student counts per session; use phone cards and wide tables, with Add session, Share enrollment, Review enrollment and History in shared dialogs. On Enrollment reviews and Sessions tables, use the shared AdminTableTitleRow for a larger full-width heading above the column headers; label the Sessions leading column Name. Keep standalone headings on cards and empty states.

The Students Roster combines the roster and hour totals in one record list/table; it retains date, name/ID/class-year, status, hour bounds and sort filters. Keep the masked ID, class year and official name together with the display name; for an ID-only student show an amber Details missing badge in place of the name, with the masked ID below and independent Active/Inactive status; show total hours with recorded and approved detail. Keep each participation number with its meeting or session unit, allowing wrapping only between the groups. Use the shared AdminTimestamp, CentralTime and ReportDate formats for timestamps and meeting dates: the date and clock time (including AM/PM) each stay intact, with wrapping allowed between date and time. The Attendance tab opens a shared date-picker dialog with month controls, an evenly sized seven-column calendar, and orange markers on days that have attendance. Selecting a date immediately updates the day list; the Today shortcut sits immediately beside the date picker and restores the Central calendar day. Use the same card/table, data badge, status badge and History components for actual attendees; place the attendee count in the shared full-width table title row (or standalone section heading for cards and empty states), with any checked-in count in a trailing informational badge. Do not repeat the visible date heading. Use AdminActionsColumnHeader for all action columns: visually blank, accessible as Actions, with right-aligned row controls. Use AdminSortColumnHeader on sortable combined roster columns and Attendance (Student, Status, Hours, Sessions). In the combined roster Filters menu, allow sorting by other identity and credit fields as well. Use Sort by on narrow day cards. Keep the day sort independent of the Students sort, persist per account and sort the full results before pagination.

![Attendance by day on a wide screen](screenshots/style/admin-attendance-days-1280.png)

![Attendance by day on a narrow phone](screenshots/style/admin-attendance-days-320.png)

![Calendar picker with attendance dates highlighted](screenshots/style/admin-attendance-calendar-320.png)

Wide Attendance tables (1100px and up) and combined Students tables (1280px and up) use the shared [relative value bar](../packages/shared/ui/relative-value-bar.tsx) immediately after each exact total. Scale every row to the largest credited total across the whole filtered result (Students) or selected meeting day (Attendance), before pagination. Label both numeric columns Hours. The chart column heading shows the zero-to-maximum scale; the bars do not indicate eligibility or progress toward a target. Below that width, retain the existing numeric table/card layout.

![Combined Students table with proportional total-hour bars](screenshots/style/admin-attendance-wide.png)

![Combined Students on a phone](screenshots/style/admin-attendance-mobile.png)

![Combined Students date filters and compact table layout in light mode](screenshots/style/admin-navigation-filters.png)

![Student filters with sort and total-hours bounds](screenshots/style/admin-hours-filter-menu.png)

![Readable wide-touch Hours filter dialog even when the visual viewport reports a stale height](screenshots/style/admin-hours-filter-wide-touch.png)

![Individual attendance History opened from a combined Students row](screenshots/style/admin-hours-student-history.png)

![An inset Attendance empty state leaves the day picker unchanged](screenshots/style/admin-hours-empty.png)

![Pending Attendance subtab with its count and read-only scans](screenshots/style/admin-pending-flow.png)
![Desktop Pending Attendance subtab with full-width title rows, counts and review actions](screenshots/style/admin-pending-tables.png)

![Pending Enrollment subtab on a phone](screenshots/style/admin-pending-enrollment-phone.png)

![Pending Enrollment subtab on a wide screen](screenshots/style/admin-pending-enrollment-wide.png)

![Unrecorded scans explain that past scans earned no hours and only today’s scans can be retried](screenshots/style/admin-scans-not-recorded.png)

![Desktop scan table aligns its first column with the section title and description](screenshots/style/admin-scans-not-recorded-desktop.png)

![Users description above the count and direct actions](screenshots/style/admin-users-flow.png)

![Kiosks description above the count and direct actions](screenshots/style/admin-kiosks-flow.png)

![Roster title and Add student; CSV transfers are under Sync](screenshots/style/admin-operations-menu.png)

![Empty enrollment section with Add session](screenshots/style/admin-enrollment-menu.png)

![Users title row with History and Add user](screenshots/style/admin-users-menu.png)

![Empty Kiosks section with History and Add kiosk](screenshots/style/admin-kiosks-menu.png)
![Kiosk table with vertically centered cells and grouped details](screenshots/style/admin-kiosks-table.png)

![Enrollment session management on a phone; Pending count remains visible](screenshots/style/admin-enrollment-phone.png)

![Enrollment page on a wide screen with compact session table](screenshots/style/admin-enrollment-wide.png)

![Enrollment session list after reviews are completed](screenshots/style/admin-enrollment-no-pending.png)

### Forms and lists

- [Dialogs](../apps/admin/src/admin-dialog.tsx): all Admin modals use AdminDialog (directly or through AdminHistoryButton or AdminConfirmationDialog), never screen-specific Radix dialogs. Use AdminDialog’s shared closeButtonLabel for a top-right X; these dialogs also dismiss on outside clicks or taps, through the same dismissal handler. Other dialogs keep outside dismissal blocked, including guarded edit forms with title actions. Browser-native unsaved-change guards are separate from application dialogs. Use labels above fields and switches; use the shared [Radix form controls](../packages/shared/ui/radix-form.tsx) for text, date, number and select fields throughout Admin and Enrollment. The components own the size-3 surface appearance; do not pass per-screen sizing or variant overrides. Use the shared FormEvenControlForm/FormEvenControlPanel layout (AdminEvenControlForm/AdminEvenControlPanel in Admin) for labeled forms, including Add/Edit, Hours filters, approvals and enrollment. At normal density, standard controls are 40px tall; the 24px label track and 24px between groups give an 88px top-to-top pitch (desktop uses the same scaled rhythm), including the action row. Keep 24px after form descriptions; switches retain stock appearance centered in a 40px row. Short hints can sit in the regular gap; longer names, errors, previews, QR images and audit content expand naturally rather than clipping. Keep labels close to their controls and use 24px between grouped footer text actions. Keep the Total hours group compact, with its heading directly above two side-by-side fields with inline min and max labels. Empty bounds are unbounded. Use AdminFileField for native CSV file selection with a stock Radix button and selected filename. Keep compact checkboxes and status switches appropriate to their distinct purpose. Separate the bottom action bar from the fields. All dialog text actions (including Cancel, Close, Save, confirmations and History paging) and the Hours filter form use the same stock size-3 Radix buttons (40px). Shared AdminDialog and AdminFormActions supply the size; don’t override it per screen. Keep Cancel and Save together at the right; destructive actions at the left when present. Let action groups wrap on narrow screens rather than shrinking buttons; wrapped rows keep the same control pitch. Public enrollment uses the same 40px control rows and a full-width Submit button. Share the graduation-year dropdown; preserve historical values in staff forms. In Review enrollment, show each matched student’s current value inline beside its field label using the shared optional label detail, with the submitted value in the input immediately below. Keep the accessible field name unchanged and describe it with the current value. Move the entire “Current:” prefix and value to the next line when they do not fit alongside the label. Only values longer than a full field row may wrap internally, without clipping. Do not show a current value for unmatched students. Use “Preferred first name (optional)” across roster and enrollment forms. Edit students in the same dialog pattern as Users and Kiosks; put Cancel and Save together at the right. Use a jade status switch and explicit Active/Inactive student labels.
- [Controls](../apps/admin/src/admin-controls.tsx): use stock Radix cards, tables, fields, switches, badges and buttons. All table rows, including headings, center their cell content vertically through AdminTableRow; stacked details remain grouped within centered cells. Use the shared leading-column and row-header cells (and the leading option on a sortable header) to align the first column with section copy using the stock Radix space-4 inset. All other cells retain the library’s normal density; no content-dependent cell padding.
- [Kiosks](../apps/admin/src/kiosks.tsx): keep status badges at the top right on phone cards and Edit at the bottom right. Show Last seen directly beneath the kiosk name in both cards and table rows; keep Registered and Activated in the activity details. Keep Test mode inline; the barcode icon appears during a test. Activate, Disable and Revoke are in Edit. Use Activate for the positive Active status change. Match Users card and dialog patterns.
- Use a shared Radix confirmation dialog for access changes, activating/disabling or revoking kiosks, starting Test mode on an active kiosk, and closing/replacing/rejecting enrollment. Keep the existing unsaved-draft and app-reload guards. Direct History icon buttons open a contextual dialog with a fixed title and top-right X; only the history records and paging controls scroll. Use a title-row History button for tab-wide history and a dialog title History button for student change history. Use shared Previous/Next paging, with 24px of space above the paging controls, bounded 25-record pages and return to the first page on reopening. Keep history records in compact Radix Data Lists with full-width Radix Separators rather than nested cards.

![Phone kiosk card with Last seen beneath the name, green Active badge, compact activity details, Test mode switch and right-aligned Edit](screenshots/style/admin-kiosk-card.png)

![Add user dialog with equal-height, evenly spaced email, role and action rows](screenshots/style/admin-add-user.png)

![Edit user dialog with an even role, status and action rhythm](screenshots/style/admin-edit-user.png)

![Import CSV dialog under Sync with shared Radix file selection button and filename](screenshots/style/admin-import-csv.png)

![System Admin Sync sub-tab with disconnected Google Sheets and CSV transfers](screenshots/style/admin-sync-phone.png)

![Google Sheets setup draft with the shared form layout](screenshots/style/admin-sync-configuration.png)

![Spreadsheet sharing and setup instructions on a narrow phone](screenshots/style/admin-sync-setup-narrow.png)

![Configured draft on wide screens; sample Sync is separate from activation](screenshots/style/admin-sync-wide.png)

![Confirm a temporary synthetic write test](screenshots/style/admin-sync-test-confirmation.png)

![Connection result inside Edit before saving](screenshots/style/admin-sync-connection-result.png)

![Synthetic Google Sheets read and write access verified on a phone; real student publishing remains off](screenshots/style/admin-sync-access-verified.png)

![Saved draft with activation available and primary Sync last](screenshots/style/admin-sync-ready-to-activate.png)

![Confirm sample-only seasonal publication](screenshots/style/admin-sync-sample-confirmation.png)

![Sample publication status and last successful sync on a phone](screenshots/style/admin-sync-sample-success.png)

![Configured Sync on narrow phones](screenshots/style/admin-sync-narrow.png)

![Activation explains data, daily timing, access and pausing before approval](screenshots/style/admin-live-sync-approval.png)

![Scroll to confirm the exact approved audience; the close button stays visible](screenshots/style/admin-live-sync-approval-controls.png)

![Manual Sync explains the automatic daily schedule](screenshots/style/admin-live-sync-manual-confirmation.png)

![Live sync and next-season setup, wide synthetic preview](screenshots/style/admin-live-sync-wide.png)

![Live sync and next-season setup on a narrow phone, synthetic preview](screenshots/style/admin-live-sync-narrow.png)

![Edit kiosk dialog in dark mode with labels above fields, active switch, red Revoke and orange Save actions](screenshots/style/admin-edit-dialog.png)

![Desktop roster showing the same student status, details and Edit action in table rows](screenshots/style/admin-roster-table.png)

![Edit student dialog with a status switch, History button, Cancel and Save](screenshots/style/admin-edit-student.png)

![The History title and close button stay fixed while records and paging scroll beneath them](screenshots/style/admin-history-fixed-header.png)

![Kiosk activation confirmation matches the Active status field](screenshots/style/admin-activate-kiosk.png)

![Kiosk disable confirmation with a shared Radix dialog](screenshots/style/admin-confirmation.png)

![Dismiss confirmation with a clearly marked destructive action](screenshots/style/admin-dismiss-dialog.png)

![Approve hours with the shared credited-hours field and action row](screenshots/style/admin-approve-dialog.png)

![Add session uses the same evenly spaced dialog form](screenshots/style/admin-enrollment-dialog.png)

![Enrollment review groups the current roster details before evenly spaced editable fields](screenshots/style/admin-enrollment-review.png)

![Review enrollment on a wide screen with the current values inline beside the field labels](screenshots/style/admin-enrollment-review-wide.png)

![Narrow review enrollment where the complete current value wraps together](screenshots/style/admin-enrollment-review-narrow.png)

Enrollment verifies name and graduation year together. Approving a possible reused ID only after its previous owner is inactive retains the old attendance and creates a new record. Use the existing review dialog with explicit outcome copy, not a separate transfer screen.

![Reused ID review on a phone](screenshots/style/admin-enrollment-reused-id-phone.png)

![Reused ID review on a wide screen](screenshots/style/admin-enrollment-reused-id-wide.png)

![Enrollment form with evenly spaced Radix fields and a full-width Submit button](screenshots/style/enrollment-form.png)

![Confirmation tells students to check in to log attendance](screenshots/style/enrollment-submitted.png)

### Kiosk

- [Kiosk shell](../apps/kiosk/src/main.tsx): a single responsive screen. Refresh status and roster; Reset reloads with draft and pending-request safeguards. Keep paired device name and badge under the title. On narrow screens, wrap the device name without moving the badge onto a separate row. Active means ready for real check-in; show Check-in closed when a configured active kiosk cannot accept attendance, Disabled when it is not enabled, and Test mode or View only as applicable.
- Keep the scanner and keypad usable without a separate device-specific page. Follow the [input contract](PRD.md#barcode-and-numeric-entry). Barcode scans are one-step; manual entry opens the shared native full-screen dialog with the Student ID title, seven digit boxes backed by one accessible text control, visible identity review and explicit confirmation. Keep digit boxes and actions uniformly at least 52px high, without restricting variable instruction or identity-review content. Preserve leading zeros, reject wrong-length input rather than truncating, and account for the on-screen keyboard while blocking background interaction. Show **Scan or use keypad** on touchscreens and a typing hint on non-touch displays.
- [Roster](../apps/kiosk/src/checked-in-roster.tsx): put the count/scan tile first, even before the first scan. Use the standard neutral panel border around a roster summary; a standalone scan action needs no surrounding panel. Native primary buttons are solid orange, with a separate contrasting keyboard focus ring. Show counts of zero only after a successful roster response; distinguish loading and unavailable counts. Use the same primary scan action with or without entries. Match the Admin slate surfaces and soft status colors while retaining the native kiosk controls. Fill each column downward before starting another. Maintain consistent row spacing. Show the same student name or masked ID in the roster and confirmation.
- [Scan feedback](../apps/kiosk/src/scan-feedback.tsx): large green Checked in toast from the top, large red Checked out toast from the bottom. The student name (or masked ID) is the largest, boldest text, followed by the outcome. Both use a down arrow, slide in and back out, and disappear after about three seconds. Respect reduced motion; do not block rapid scanning.
- The pre-launch active kiosk shows **Check-in isn’t open yet** without redundant title or keypad hints. Use meaningful status/recovery actions during pairing or connection failure.

![Narrow kiosk header with a wrapping device name and an unbroken readiness badge](screenshots/style/kiosk-header-narrow.png)

![Kiosk scan panel before the first scan with confirmed zero counts](screenshots/style/kiosk-empty.png)

![When saved-scan recovery is unavailable, students wait for confirmation before scanning again](screenshots/style/kiosk-scan-confirmation-required.png)

![Kiosk count and scan tile above compact attendance rows](screenshots/style/kiosk-roster.png)

![Kiosk keypad entry with seven digit boxes](screenshots/style/kiosk-keypad-entry.png)

![Kiosk keypad identity review with the same primary and secondary actions](screenshots/style/kiosk-keypad.png)

![Kiosk keypad identity review on a wide screen](screenshots/style/kiosk-keypad-wide.png)

![Confirmed check-in with missing student details](screenshots/style/kiosk-student-details-missing.png)

![Green Checked in feedback with an arrow above the student name](screenshots/style/kiosk-checked-in.png) ![Red Checked out feedback with an arrow below the student name](screenshots/style/kiosk-checked-out.png)

## Checks

Check 320px and wide layouts, both supported themes, larger text, wrapped copy and keyboard focus. Test mobile safe areas and fold/rotation on hardware when changing those edges. See [cross-entry design checks](../tests/e2e/design-system.spec.ts) and [responsive Admin checks](../tests/e2e/admin-responsive.spec.ts).
