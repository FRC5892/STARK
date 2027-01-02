# STARK mentor guide

Plain-language notes for mentors using Admin. The [PRD](PRD.md) is the authoritative product description.

## Sign in and navigate

Open STARK Admin and sign in with your approved Google account. Keep me signed in extends the fixed session from 24 hours to seven days; use it only on an appropriate personal device, and sign out on shared devices. If sign-in is denied, contact a System Admin rather than creating another Google account.

- **Attendance**: student totals, attendance on a particular day and individual History
- **Pending**: forgotten checkouts to approve or dismiss, review History and scans not recorded
- **Students**: Roster and Enrollment
- **Settings**: System Admin only (Users, Kiosks and Sync)

The hosted validation release is not recording official attendance yet. Work with synthetic records in Test mode until the school/team has approved real use and official attendance is separately enabled.

## Student check-in and checkout

Use an active paired kiosk. Students scan the school badge once on arrival and once when leaving. A successful scan alternates check-in and checkout automatically; rapid repeated scans are suppressed. The kiosk shows who is currently checked in and who has attended today. A laptop or phone can be a backup kiosk without disabling the first device.

Student IDs contain exactly seven digits, including leading zeros. On a phone select **Scan or use keypad**; on a physical number pad begin typing. The seven-digit dialog blocks the underlying screen. Use Enter to review the name (or masked ID), then Enter to confirm the student. The server determines whether this is check-in or checkout. Correct a digit with Backspace or minus; cancel with Escape, multiply or decimal. On-screen Review ID, Confirm and Cancel also work. A preview expires after 15 seconds; start again if it expires. Review and cancellation do not record attendance. A valid new ID can check in with details pending; do not invent a different ID.

Wait for the confirmation. The student's name is the largest text on the green or red toast. Checkout displays **Hours today** with the numeric total in bold and, if a previous meeting day still needs review, a compact reminder such as **Dec 22 · Checkout missed**. The notice does not mean today's checkout failed: the older day's hours are still pending. If the kiosk shows **Waiting for confirmation**, do not repeatedly scan; wait for the saved scan to resolve. If it shows **Scan not recorded · Try again**, make sure the kiosk is ready and scan again. Never assume a network failure recorded attendance.

Test mode is separate from official attendance. A System Admin can start it for 30 minutes on a paired kiosk and show the two longer printed sample barcodes; scan those, rather than typing them into the seven-digit manual dialog. For manual testing use an invented seven-digit ID. Test hours and its roster never count toward official hours.

## Attendance

Use **Students → Roster** for the combined student list and total hours. Choose inclusive From/To dates (valid changes update immediately); search by name, ID or graduation year, choose Active, Inactive or All students, and use Filters to set a minimum/maximum total or sort. On wide screens, select a column heading to sort; select it again to reverse the order. Filters also offers sorts for the grouped ID, class year and recorded/approved hours. The widest screens show proportional comparison bars after the numeric total; these are relative values, not eligibility targets. Active students with zero hours are included, and All students includes former/inactive students. Check the applied date range and status filter before using a total.

Use **Attendance** to answer who attended on a particular Central calendar day. Open the date picker; highlighted days have recorded, non-dismissed attendance, even if the hours are zero. Choose a date or select **Today** beside it. The view shows actual attendees, hours and status (including who is checked in today). It does not say who was absent, since STARK does not know who was expected.

Select **History** on a student's Roster row/card for the applied range, or on an Attendance row for that day. Review the actual check-in/out times, credited hours and statuses, including missed or dismissed sessions. History is read-only. Custom hour targets and eligibility calculations belong in an approved Google Sheets report; STARK does not decide eligibility.

## Students and enrollment

Under **Students → Roster**, use the same search, status and date filters described above. Use the kebab menu → **Add student** to create a known student. To correct details or change active status, open **Edit**; use History there to inspect changes. If a new check-in created a student with details missing, complete that existing record rather than adding a second student. The preferred first name replaces the first name in the displayed name, not the last name. Graduation year is required when adding or completing a student. Correct a changed school ID on the existing record to retain attendance. Graduation year helps verify identity but does not automatically expire a student ID.

Use exactly seven digits in roster and enrollment forms. If pasting an ID, compare the displayed value to the original; the browser limits the field to seven characters and can truncate an oversized paste. The kiosk and submitted-value/CSV validation reject wrong lengths.

To enroll a group:

1. Open **Students → Enrollment → ⋮ → Add session**. Name the session, choose how many days the link is valid (1–7, default 1), then select **Open session**.
2. Share the enrollment link or QR code. Students open it on a phone without sign-in, enter their seven-digit ID, first/last name, optional preferred first name and required graduation year, then submit.
3. Use **Pending → Enrollment** to review new students or changed details, including a provisional record. Compare submitted and current values and approve the correct identity. Existing attendance stays with the student. Enrollment itself never grants hours.
4. **Close session** ends submissions; **Replace link** invalidates the old QR/link, not earlier submissions. Pending reviews remain available after closure or expiry. The Enrollment subtab History menu retains the submission decisions. The Pending badge includes both attendance and enrollment reviews; each subtab has its own count.

If enrollment shows a possible reused student ID, verify the names and graduation years against the school roster. If both differ and the existing student is inactive, approving creates a new student without changing the previous student's attendance. An active ID conflict cannot be approved; verify the old record first. No IDs expire automatically.

## Missed checkouts

Open **Pending**. A check-in still open from an earlier Central day earns zero until reviewed. A student still checked in today is not yet pending. Choose **Approve** to award 1–8 whole hours after reviewing the check-in and any earlier completed sessions. Select multiple rows and **Approve selected** for the same amount across those sessions. Select **Dismiss** only for a stray check-in that should earn zero; dismissed sessions do not count toward participation. Use the review History menu to see who decided what and when.

A student who forgot to check in earns no credited hours. There is no create/backdate-attendance, direct adjustment or review reversal tool in v1. Review carefully before confirming.

## Scans not recorded

Sometimes a kiosk scan reaches STARK but is not recorded as attendance. STARK does this when it can't apply the scan safely, rather than guess. These scans earn **no hours**, and nothing in Admin can turn them into attendance.

### Where to see them

Open **Pending**. Below the missed checkouts, **Scans not recorded** lists scans from the last 14 days. The section is hidden when there are none, and these scans don't add to the Pending badge. Each row shows:

- **Student**: the name, or the full student ID if the student has no name on the roster yet.
- **Scanned**: when the student scanned, in Central time.
- **Kiosk**: which kiosk the scan came from.
- **Reason**: why it wasn't recorded (below).
- **That day**: **Attended** if the student has a non-dismissed check-in that day (before or after this scan, for example because they scanned again), or **No attendance**. If an existing roster ID changed after the scan, STARK shows that ID and **Unknown** rather than guessing who attended.

### Why a scan isn't recorded

| Reason | What happened | Example |
| --- | --- | --- |
| Kiosk turned off | A System Admin disabled the kiosk (or disabled and re-enabled it) while the scan was still being sent. | The Pi is disabled while scans from the line are still sending. |
| Crossed midnight | The scan was made before midnight and reached STARK after midnight. | Scanned at 11:59:50 PM, arrived at 12:00:20 AM. |
| Arrived late or clock wrong | The scan reached STARK more than a minute after it was made, or its time didn't make sense (ahead of STARK's clock, or before the kiosk was enabled). | School Wi-Fi drops mid-line and the kiosk sends the saved scans two minutes later. |
| Changed while sending | While the scan was on its way, the student checked in or out somewhere else, or a mentor changed the student's roster record. | Wi-Fi is down at the Pi, so the student also scans on the backup phone kiosk. When the Pi's older scan arrives, the phone's newer scan has already counted. |

Not in this list: scans the kiosk refused before sending, because it was offline or still waiting on an earlier scan. The kiosk shows **Scan not recorded · Try again** and nothing reaches STARK, so ask the student to scan again once the kiosk is ready. Also not listed: a repeat scan inside the duplicate window ("Already scanned" if the server receives and rejects it; immediate repeats of a queued scan can be ignored), an inactive student (the kiosk shows the same **Scan not recorded · Try again**, so it doesn't reveal that the ID belongs to an inactive student; reactivate the student if they're back), and saved scans on a revoked kiosk, which can't reach STARK at all.

### What the student sees

The kiosk shows **Scan not recorded · Try again** for about 5 seconds, with no name or hours, so the student can scan again on the spot. If other students scanned right after, the kiosk may show nothing for that scan, so the student may not know. The list in Pending is how you catch those.

### What to do

Ask the student to scan again while they're still at the meeting. The new scan works like any scan, at the time of the new scan:

- **If the missed scan was a check-in**, the student isn't checked in. Scanning again checks them in. If they don't, they have no attendance that day and earn no hours.
- **If the missed scan was a checkout**, the student is still checked in from earlier. Scanning again checks them out. If they don't, their check-in shows as a missed checkout in Pending after midnight, and a mentor can approve 1–8 hours or dismiss it as usual.

### How this differs from a missed checkout

A **missed checkout** is a real check-in from an earlier day that never got a checkout. You can approve hours or dismiss a stray scan in Pending. Until resolved, the student sees "Dec 22 · Checkout missed" (the most recent unresolved day) at their next official checkout. Test mode never shows this notice. A **scan not recorded** never became attendance at all, so there is nothing to approve. The list is there so you know to ask the student to scan again.


## System Admin tasks

- **Settings → Users**: approve exact Google addresses with the Mentor or System Admin role, edit the role or activate/disable access, and inspect User history. The approved user must sign in with that account; this is not an emailed invitation.
- **Settings → Kiosks → ⋮ → Add kiosk**: enter the pairing code from the kiosk and a name. After it claims approval, use Edit to activate/disable it. The hosted validation release shows Check-in closed even after activation; a local regular-attendance rehearsal shows Active. Devices are independent. Test mode is controlled on the kiosk card; revoke a lost or retired device and pair again if needed.
- **Settings → Sync**: export the student roster or all attendance totals for an explicit date range as CSV, or preview and confirm a roster import. These are restricted to System Admins for student privacy. Roster import requires graduation year; roster CSV contains current ID assignments, not records whose IDs were released. Those students and their attendance history remain in STARK. Preserve Student ID as text in spreadsheets; opening CSV directly in Excel can drop leading zeros. Invalid short IDs are rejected and the preview suggests a matching padded ID where it can; do not silently fix or import conflicts.
- **Google Sheets** under Sync: Test connection in Edit verifies the entered workbook with synthetic data before saving; Save closes Edit and stores the draft spreadsheet/season; Sync before activation writes only the stable sample tabs. Real publication requires a school-approved workbook and exact audience plus **Activate sync**. After activation, Sync and the daily trigger publish only approved roster and daily totals. Use Pause to stop future syncs and Review access/Resume after checking sharing; prepare the next season in the same workbook. Never edit the managed read-only tabs, broaden workbook sharing or activate a personal test sheet. See [setup and operations](DEPLOYMENT.md#google-sheets-connection-test) and the [sync requirements](GOOGLE_SHEETS_PRD.md).
- Transfer History shows CSV and sync activity. It is not a complete database backup; use the approved [recovery procedure](PILOT_CHECKLIST.md#3-backup-and-independent-restore).
