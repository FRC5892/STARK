# STARK mentor guide

Plain-language notes for mentors using Admin. The [PRD](PRD.md) is the authoritative product description.

## Student IDs

Student IDs must contain exactly seven digits, including any leading zeros. Scan the school badge or use the kiosk keypad to enter all seven digits, review the student, then confirm. The manual-entry dialog blocks other screen controls until it is confirmed or cancelled. Longer printed sample badges work by scanner in Test mode only.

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

Not in this list: scans the kiosk refused before sending, because it was offline or still waiting on an earlier scan. The kiosk shows **Scan not recorded · Try again** and nothing reaches STARK, so ask the student to scan again once the kiosk is ready. Also not listed: a repeat scan within 5 seconds (the kiosk shows "Already scanned"), an inactive student (the kiosk shows "Inactive student"), and saved scans on a revoked kiosk, which can't reach STARK at all.

### What the student sees

The kiosk shows **Scan not recorded · Try again** for about 5 seconds, with no name or hours, so the student can scan again on the spot. If other students scanned right after, the kiosk may show nothing for that scan, so the student may not know. The list in Pending is how you catch those.

### What to do

Ask the student to scan again while they're still at the meeting. The new scan works like any scan, at the time of the new scan:

- **If the missed scan was a check-in**, the student isn't checked in. Scanning again checks them in. If they don't, they have no attendance that day and earn no hours.
- **If the missed scan was a checkout**, the student is still checked in from earlier. Scanning again checks them out. If they don't, their check-in shows as a missed checkout in Pending after midnight, and a mentor can approve 1–8 hours or dismiss it as usual.

### How this differs from a missed checkout

A **missed checkout** is a real check-in from an earlier day that never got a checkout. You can approve hours for it in Pending. Until you do, the student sees "Forgot to check out Dec 22 · Hours pending" (with that day's date) each time they check out. A **scan not recorded** never became attendance at all, so there is nothing to approve. The list is there so you know to ask the student to scan again.
