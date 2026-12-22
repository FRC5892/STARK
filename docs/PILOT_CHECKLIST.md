# STARK synthetic pilot checklist

Run this with a Raspberry Pi 3B+ running Chromium, an iPhone backup, an approved test administrator, and synthetic records only. Use only test device registrations; do not change activation or revoke a device in operational use. Do not collect real student IDs, OAuth codes, cookies, pairing secrets, or database URLs in results. This checklist does not authorize importing real data or changing production.

## 1. Sign-in and physical kiosk failover

- [ ] In Safari and the iPhone Home Screen Admin app, sign in with an approved test account. Test the default and “Keep me signed in” flows, then reopen the app and verify the active session is recognized. Check sign-out separately. CI verifies the configured lifetimes; a short pilot cannot verify elapsed seven-day behavior.
- [ ] Open the kiosk on the Pi and add it through Admin → Settings → Kiosks → Add kiosk. Verify the Pi claims the pairing and shows Standby before activation. Open Edit for the Pi, set Kiosk status to Active, and save. Verify the Pi shows Active.
- [ ] After opening the kiosk URL on the laptop or Pi, unplug the full keyboard and mouse. On the actual USB number pad use Enter to generate and check pairing, refresh status, and retry after reconnecting. Use keypad + to reload when idle, and confirm it cannot reload during pairing. Administrator approval and activation still happen separately. Record the keypad model and Num Lock behavior. Pairing is separate from the Test mode attendance check below.
- [ ] Pair the iPhone as a second kiosk. It must start in Standby without disrupting the Pi. Enable the iPhone in Edit and verify both devices show Active. Switch between the already-active Pi and iPhone without any Admin action; check the per-device audit entries.
- [ ] With the Pi active, disconnect Wi-Fi and verify the status shows Offline, then returns to Active only after reconnecting and verifying with the server. Reload/restart Chromium and verify registration persists. Revoke the test backup and verify it returns to Setup required.
- [ ] Record Pi and browser versions, startup and idle baseline, and screenshots with test data only. Use synthetic IDs only; record scan latency in the local sandbox. Official attendance is not enabled in the hosted environment.

- [ ] On the test device, start Test mode from Settings → Kiosks. Scan a synthetic test label and use the number pad to review and confirm a synthetic ID, including a typo correction and cancel. Verify the kiosk roster reflects only test activity and Hours/Pending remain unchanged.

## 2. Attendance policy (local disposable full-stack rehearsal)

- [ ] Confirm an enrolled synthetic student with no check-in has zero credited hours. No admin action creates or backdates an attendance interval. Confirm a prior-day open session remains at zero until an individual or bulk approval; dismiss a stray check-in for zero hours and verify the original scan and review audit remain intact. General corrections and reversals are deliberately out of v1 scope (PRD §7).

## 3. Backup and independent restore

- [ ] Use a disposable synthetic PostgreSQL database. Apply the pinned migrations and seed a distinctive synthetic roster record and audit entry. Record the release revision, PostgreSQL major version, fixture counts, and expected audit relationship. Do not use the hosted database as a source or target for this drill.
- [ ] Make a custom-format PostgreSQL dump using the approved encrypted backup storage, then restore to a **different empty disposable database**. Verify the database identities before the restore. Do not overwrite an existing database.
- [ ] Confirm migration metadata, expected fixture counts and the audit relationship match the source. Point an isolated instance of the same app revision at the restored database; check readiness and confirm the synthetic roster and history from an authorized test account. Record dump age, restore time and what was verified. Remove the temporary copy under the test data retention rule.
- [ ] Separately confirm the hosted backup schedule, retention and who can run a restore. A local dump/restore does not verify the hosted backup process or recovery objectives.

> **Local database rehearsal, December 18, 2026:** PostgreSQL 17.12. Applied the committed STARK migration SQL to a disposable database, inserted synthetic roster and audit fixtures, and restored a custom-format dump into a separate empty database. The same 10 application tables, roster fixture, linked audit entry, and audit constraints were present after restore. This did not exercise Prisma’s migration ledger, sign-in against the restored database, the hosted backup process, or recovery objectives. Physical-device tests are still unchecked.

## 4. Record the go/no-go

For each item record date/time (Central), reviewer, version, pass/fail, and sanitized evidence. Leave unrun items unchecked. Before real data, obtain school/team approval, confirm retention and backup ownership, and complete the [production gates](DEPLOYMENT.md#release-operation-and-rollback). Start the January attendance period at zero hours. A roster import is optional; do not import historical HeroHours attendance or hours.

## Self-service enrollment

- [ ] With a synthetic roster only, open Students → Enrollment as a mentor. Open a named session and open the downloaded QR or copied link on a signed-out phone.
- [ ] Submit a new numeric ID, then an ID with existing provisional attendance. Check that public receipts are identical and that review completes the same provisional student record. Team-issued ID requests are deferred.
- [ ] Close the session and verify the old link stops taking submissions. Still review pending requests in Admin. Confirm the kiosk and Hours are unchanged.
