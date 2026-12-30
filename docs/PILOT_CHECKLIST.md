# STARK synthetic pilot checklist

Use a Raspberry Pi 3B+ with Chromium, laptop or iPhone backup, an approved test administrator and synthetic records only. Don't change an operational device or record real student IDs, OAuth codes, cookies, pairing secrets or database URLs in test evidence.

[Google Sheets sync](GOOGLE_SHEETS_PRD.md) is a separate follow-on project with its own school approval and synthetic acceptance criteria; it is not a launch prerequisite.

## 1. School network, sign-in and kiosk failover

- [ ] On school Wi-Fi, verify the kiosk URL loads on a school-managed device. A page-load check is not a scan test. Track domain reachability in [issue #112](https://github.com/FRC5892/STARK/issues/112).
- [ ] Separately verify Admin Google sign-in using a district-approved account on school Wi-Fi ([issue #80](https://github.com/FRC5892/STARK/issues/80)). Test Safari and the installed Home Screen Admin app, session persistence and sign-out. CI checks the 24-hour and seven-day lifetimes; a short pilot doesn't verify elapsed expiry.
- [ ] Verify per-client rate limits on the hosted release as described in [deployment traffic protection](DEPLOYMENT.md#traffic-protection) before deciding whether to set `STARK_TRUSTED_PROXY_HOPS`. Record the result.
- [ ] Open the Pi kiosk. Pair it through Admin → Settings → Kiosks → ⋮ → Add kiosk. The paired kiosk should show **Disabled** until activated. Activating it on the hosted synthetic release shows **Check-in closed**, not Active. In the isolated regular-attendance sandbox, an activated and verified kiosk shows **Active**.
- [ ] After opening the kiosk URL, disconnect the full keyboard and mouse. With the number pad, use Enter to generate/check pairing and retry connection; use + to reload when idle, not during pairing. Record keypad model and Num Lock behavior.
- [ ] Pair and activate the backup kiosk without disrupting the Pi. Verify each device can run Test mode independently. In the local regular-attendance sandbox, both can be Active. Check device History in Admin → Settings → Kiosks → Kiosk actions menu.
- [ ] Disconnect Pi Wi-Fi. Verify **Offline**, then the correct readiness badge only after reconnection and server verification. Restart/reload Chromium; confirm pairing persists and the first scan is accepted only after scanner readiness. Revoke the test backup and confirm **Needs setup**.
- [ ] Record Pi/browser versions, idle and startup performance, and screenshots with synthetic data. Measure scan latency in the local sandbox. Leave the actual Pi kiosk page open without reloading for a full meeting/day. Use fresh 30-minute synthetic Test mode sessions at the start and end; compare Chromium memory and scan responsiveness after equivalent scan bursts and idle periods. Record restarts separately. The local synthetic soak does not certify Pi RAM usage. In the disposable local sandbox, disable both storage APIs and confirm that online scans work one at a time, wait for each server receipt, retry the original UUID and cannot be newly captured offline.
- [ ] On the actual school network, enable Test mode for a paired test device. Verify the kiosk shows **Test mode**. Scan a synthetic badge; use the number pad to review/confirm an ID, correct a typo and cancel. Verify the test roster and feedback, and that Pending and Hours are unchanged.
- [ ] On the Pi, record whether Chromium's clock is synced on school Wi-Fi (compare with a phone). Then, in the local sandbox, set the Pi's clock at least five minutes wrong, reload the kiosk and scan: the scan must be accepted, not sent to review. Restore the clock while Chromium stays open and scan again. In the sandbox, delay initial status beyond three seconds and block the time probe: the kiosk must wait without deleting a recent saved scan. Restore the probe and verify replay with the original UUID.
- [ ] With the actual hands-free scanner in presentation mode, scan several different synthetic IDs rapidly. Verify one confirmation per scan, in order, and the correct roster count. Hold one badge in view for 15 seconds; it must not check the student back out. If it does, adjust scanner presentation settings or use trigger mode and retest. Test the backup scanner too.

The hosted synthetic release does not enable official attendance. Use the [local full-stack sandbox](DEVELOPMENT.md#full-stack-sandbox-without-google-credentials) for the following regular attendance checks.

## 2. Attendance policy (local disposable full-stack rehearsal)

- [ ] Check a known student in and out, then confirm today's roster, status and hours. Try a new seven-digit ID and confirm a provisional record can be completed later. Confirm a six- or eight-digit ID is rejected at the kiosk without a server request.
- [ ] Repeat the Test mode keypad flow in local official attendance: first Enter reviews the name or masked ID, second Enter confirms identity, cancel and erase write nothing, and the server determines check-in or checkout using the same rules as a barcode.
- [ ] Confirm a student who forgot to check in earns zero hours; Admin cannot create or backdate attendance.
- [ ] A prior-day open session earns zero until approval. Approve an individual and a bulk missed checkout, dismiss a stray check-in for zero, and verify the original scan and review audit remain intact. General corrections and reversals are out of v1 scope (see [requirements](PRD.md)).
- [ ] Disable the kiosk while a scan is queued (or hold a scan offline for over a minute), scan two more synthetic badges while it is unconfirmed and confirm each shows **Scan not recorded · Try again** with the hands-free scanner alone, then reconnect without pressing Retry, and confirm the first scan retries by itself and appears under Pending → Scans not recorded with the right reason. Confirm it earns no hours and offers no way to create attendance.
- [ ] As a System Admin, use Settings → Sync to export Hours for a date range and verify the CSV includes all matching students, each with the right seven-digit Student ID. Preview a synthetic roster CSV with new and conflicting records, commit only expected rows, then open the roster export in Excel, save it and preview it again to confirm IDs with lost leading zeros show as invalid with the matching ID named, not as new students, and verify Transfer history and existing attendance. Confirm mentors cannot access Sync or direct bulk transfer endpoints.

## 3. Backup and independent restore

- [ ] Use a disposable PostgreSQL database. Apply all current migrations, seed synthetic roster, attendance, enrollment and audit fixtures, and record the revision, PostgreSQL version and expected counts. Never use the hosted database for this drill.
- [ ] Create a custom-format PostgreSQL dump in approved encrypted storage. Confirm the target is a **different empty disposable database** before restoring. Verify backup integrity and record backup age and restore time.
- [ ] Verify the migration ledger, schema, all table counts and fixture relationships in the restored database. Point an isolated instance of the same app revision at it and check readiness, unauthenticated denial, authorized sign-in, roster, Hours and History. Remove temporary copies and encryption keys under the test retention rule.
- [ ] Separately confirm hosted backup schedule, retention, point-in-time recovery, and who can restore. Agree on the maximum acceptable data loss and recovery time before real attendance. Arrange a named backup recovery administrator and a school-approved, encrypted backup strategy that covers the agreed recovery window. A local restore does not verify hosted recovery.

> Latest synthetic restore rehearsal, December 25, 2026 (revision `da26e53`, PostgreSQL 17.12): applied all 12 migrations, encrypted a custom-format dump, restored it into a separate empty database, and matched all 21 tables (17 application and four migration metadata tables). Schema validation, fresh mocked Google sign-in, unauthorized denial, roster, enrollment, kiosk and audit relationships all passed. Hours showed two credited hours, including a missed-checkout approval; the original check-in was retained. Restore took approximately 0.6 seconds for this small fixture, not a production estimate. Both temporary databases, backup and key were removed. Hosted recovery was not performed. Repeat after relevant schema or recovery-process changes.

## 4. Record the go/no-go

Record date/time (Central), reviewer, release, pass/fail and sanitized evidence for each step. Leave unrun items unchecked; the dated rehearsal is evidence for the current schema, not a substitute for hardware and school-network tests.

Before real data, obtain school/team approval, confirm retention and recovery ownership, complete the [production gates](DEPLOYMENT.md#release-operation-and-rollback), and get explicit approval to enable official attendance in a separate release. Verify the official path only after that release and a reachable, paired, active kiosk is ready; have a reachable backup. Agree on the first counted meeting in advance. Test scans are not attendance. Begin the January attendance period at zero hours. A roster import is optional; don't import historical HeroHours attendance or hours.

## Self-service enrollment

- [ ] As Mentor, open Students → Enrollment → ⋮ → Add session. Open a named session. Download/share its QR or copy the link and open it on a signed-out phone.
- [ ] Submit a new synthetic ID and an ID with provisional attendance. Verify both public receipts are identical. Review the existing provisional record without changing its attendance. Check the student count for the session and the Enrollment pending-review badge and independent review section.
- [ ] Close the session and verify its link stops accepting submissions. Review pending requests afterward in Admin. Confirm kiosk check-ins and Hours are unchanged; enrollment is not attendance.
