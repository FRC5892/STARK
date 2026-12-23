# STARK synthetic pilot checklist

Use a Raspberry Pi 3B+ with Chromium, laptop or iPhone backup, an approved test administrator and synthetic records only. Don't change an operational device or record real student IDs, OAuth codes, cookies, pairing secrets or database URLs in test evidence.

## 1. Sign-in and physical kiosk failover

- [ ] On school Wi-Fi, verify Admin Google sign-in (including district-approved access) and kiosk domain reachability. Test Safari and the installed Home Screen Admin app. Reopen the app to confirm the session is recognized; test sign-out. CI checks the 24-hour and seven-day lifetimes; a short pilot doesn't verify elapsed expiry.
- [ ] Open the Pi kiosk. Pair it via Admin → Settings → Kiosks → Add kiosk. It should show Standby on the kiosk and Disabled in Admin. Enable Kiosk status in Edit and verify Active.
- [ ] After opening the kiosk URL, disconnect the full keyboard and mouse. With the actual keypad, use Enter to generate/check pairing and retry connection; use + to reload when idle, not during pairing. Record keypad model and Num Lock behavior.
- [ ] Pair and enable the backup kiosk without disrupting the Pi. Both should be Active. Switch between them without an Admin action; check each device's audit entries.
- [ ] Disconnect Pi Wi-Fi. Verify Offline, then Active only after reconnection and server verification. Restart/reload Chromium and confirm the device remains registered. Revoke the test backup and confirm Needs setup.
- [ ] Record Pi/browser versions, idle and startup performance, and screenshots with synthetic data. Measure scan latency in the local sandbox.
- [ ] Enable Test mode for a test device. Scan a synthetic badge and use the number pad to preview/confirm an ID, correct a typo and cancel. Verify the test roster and feedback, and that Pending and Hours are unchanged. Test rapid scans.

The hosted configuration does not enable official attendance. Use the [local full-stack sandbox](DEVELOPMENT.md#full-stack-sandbox-without-google-credentials) for the following regular attendance checks.

## 2. Attendance policy (local disposable full-stack rehearsal)

- [ ] Check a known student in and out, then confirm today's roster, status and hours. Try a new numeric ID and confirm a provisional record can be completed later.
- [ ] Repeat the Test mode keypad flow in local official attendance: first Enter reviews the name or masked ID, second Enter confirms identity, cancel and erase write nothing, and the server determines check-in or checkout using the same rules as a barcode.
- [ ] Confirm a student who forgot to check in earns zero hours; Admin cannot create or backdate attendance.
- [ ] A prior-day open session earns zero until approval. Approve an individual and a bulk missed checkout, dismiss a stray check-in for zero, and verify the original scan and review audit remain intact. General corrections and reversals are out of v1 scope (see [requirements](PRD.md)).
- [ ] Export Hours for an applied date range and verify the CSV includes all matching students. Preview a synthetic roster CSV with new and conflicting records, commit only expected rows, and verify the audit and existing attendance are unchanged.

## 3. Backup and independent restore

- [ ] Use a disposable PostgreSQL database. Apply all current migrations, seed synthetic roster and audit fixtures, and record the revision, PostgreSQL version, expected fixture counts and audit relationships. Never use the hosted database for this drill.
- [ ] Create a custom-format PostgreSQL dump in approved encrypted storage. Confirm the target is a **different empty disposable database** before restoring.
- [ ] Verify migration metadata, fixtures and audit relationships in the restored database. Point an isolated instance of the same app revision at it and check readiness, authorized sign-in, roster and audit. Record backup age, restore time and evidence. Remove the temporary copy under the test retention rule.
- [ ] Separately confirm hosted backup schedule, retention, ownership and recovery objectives; a local restore does not verify those.

> Historical local rehearsal, December 18, 2026: PostgreSQL 17.12. A dump restored the then-current migration SQL, ten application tables, a synthetic roster fixture and its audit relationship into a separate database. The rehearsal did not verify the current migration chain, Prisma migration ledger, restored app sign-in or hosted recovery. No physical-device results were recorded.

## 4. Record the go/no-go

Record date/time (Central), reviewer, release, pass/fail and sanitized evidence for each step. Leave unrun items unchecked.

Before real data, obtain school/team approval, confirm retention and backup ownership, and complete the [production gates](DEPLOYMENT.md#release-operation-and-rollback). Begin the January attendance period at zero hours. A roster import is optional; don't import historical HeroHours attendance or hours.

## Self-service enrollment

- [ ] As Mentor, open Students → Enrollment from the menu. Open a named session. Download/share its QR or copy the link and open it on a signed-out phone.
- [ ] Submit a new synthetic ID and an ID with provisional attendance. Verify both public receipts are identical. Review the existing provisional record without changing its attendance. Check the student count for the session and the independent Enrollment reviews prompt.
- [ ] Close the session and verify its link stops accepting submissions. Review pending requests afterward in Admin. Confirm kiosk check-ins and Hours are unchanged; enrollment is not attendance.
