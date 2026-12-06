# G17.app evidence: owner, manager and front-desk screens on an Android emulator

Everything below was run on 6 Dec 2026 by me, on an emulator and a disposable backend. It is not a person's check and not a physical-phone check.

## Done (no device needed)
- **Timed setup (AC06), box 1: owner-gated, procedure ready.** `timed-setup-procedure.md` holds the steps, a blank timing sheet and the pass condition; `sample-150-members.csv` is 150 synthetic rows. No timing has been recorded and none is claimed. The sample was previewed through the real import command on a disposable replay: 150 rows, 150 valid. A unit test pins the file at 150 importable rows. The imported-id defect that blocked it is fixed on main and proved on a device (below and `defect/README.md`). A dry run by the implementer is recorded in the procedure; it is not a timing record.
- **Cold link to a deeper gym screen:** a decision, not a fix. On a device the router first reports only `/gym/<id>`, so a cold link to `/gym/<id>/more` lands on the gym's Today (`captures/fd-dark-cold-link-more-lands-on-today.png`). Navigator tests cover owner, manager and front desk opening members, dues, import and staff, a denied route behaving as a missing route, and mid-session revocation.

## Where this was run
- Emulator: AVD `fitlog-mb3` on `emulator-5558` (Android 14, 1080x2400). Only this serial was driven.
- Backend: my own disposable replay, project `fitlog_g17app_replay`, ports 590xx (`replay-app.mjs create|start|stop`), at the committed migrations; never the shared stack. It is stopped and its containers and volumes removed at the end.
- App: release APK from `build-apk.sh` (cleartext http to `10.0.2.2:59021`, local publishable key baked in; for this emulator only, not committed). `apps/mobile/package.json` was restored after each build. Captures up to the AC37 journey were taken on the build at 488cc66; the AC37 and receipt captures on the build at d305541 (see "A real defect the device found").
- Seed: `seed-gym.mjs` (owner English, owner Hindi, manager, front desk; three plans; twelve members made with `member.save`; memberships for eight; one payment and one prepared request by front desk). Read-back of payments and receipts: `readback.mjs`.

## Captures (`captures/`)
| Files | What they show |
|-------|----------------|
| `en-owner-dark-*.png`, `en-owner-light-*.png` (34) | Owner, English, both themes, 17 screens: today, members, money, more, import, dues, reports, staff, export, coverage, reconcile, member, requests, renew, request, correction, payment. Dark and light for each name differ (no duplicate images). |
| `hi-owner-dark-*.png`, `hi-owner-light-*.png` (18) | Owner, Hindi, both themes, 9 screens: today, members, money, more, import, dues, reports, member, payment. Devanagari renders with correct conjuncts. |
| `fd-dark-money.png`, `fd-dark-import.png` | Front desk: Money has no totals or corrections, only "Needs attention" and "Record received payment"; Import is open to front desk. |
| `fd-dark-staff-denied-lands-on-today.png`, `fd-dark-dues-denied-lands-on-today.png` | Front desk opening staff and dues links: the route is denied as if missing, so the user stays on Today. |
| `fd-dark-cold-link-more-lands-on-today.png` | The cold-link decision, on a device. |
| `fd-dark-more-roster-downloaded.png` | Front desk after "Download the list for offline use": "Last synced", the "no phone, email, notes" line, and the remove button. |
| `ac37-1` to `ac37-5` | The AC37 journey, below. |
| `receipt-1` to `receipt-5` | Receipt screen, Android share sheet, Android print preview of the generated PDF, English and Hindi. |

**Figma comparison.** Three Dark frames were fetched read-only into `figma/` (`O-01-Create-gym`, `O-01b-Workspace-switcher-sheet`, `O-02-Gym-today`). There is no Light frame for these (only "O-08a Light" exists), so the Light captures were checked against the Dark frame and the token table. Against O-02: same ground, tonal cards, volt-lime accent, five-tab bar and condensed numerals. Not matched, and not this goal's lane or phase: the gym chip and bell in the header (the app shows the gym name as a large title with a "Workspaces" link), "Today's calls", the "Ask the gym" phase-2 card, and the floating "Record payment" button. The owner Today shows outstanding dues, visits, active register, corrected collections and receipts instead.

## AC37 device journey (front desk, offline payment, one receipt)
Run as front desk on the emulator against the replay. Member 5 (Rohan Iyer).
1. Online, More, "Download the list for offline use" (`fd-dark-more-roster-downloaded.png`). Airplane mode on (`adb ... airplane-mode enable`).
2. The payment link opens the form from the roster, with the banner "You are offline. Confirming saves this payment on this phone. It is not a receipt until you are online and the server accepts it." (`ac37-1`, `ac37-2`).
3. Review and confirm (`ac37-3`). The result is "Saved on this phone ... It is not a receipt." with an operation ID and **no receipt** (`ac37-4`). Read-back from the database at this point: **0 payment rows, 0 receipt rows** for the member (`ac37-readback-before-reconnect.txt`).
4. Airplane mode off. The app sent the saved operation by itself and showed "Payment confirmed", receipt `G17159B686C/2026/000002`, Rohan Iyer, ₹1,234 (`ac37-5`). Read-back: **1 payment row (123400 paise, received 01:18:28 offline), 1 receipt row (issued 01:18:55 on reconnect)** (`ac37-readback-after-reconnect.txt`). The Pending operations list was then empty.
- Not done on a device: a rejected or conflicted payment being reviewed by an owner or manager (covered by `reconcile-screen.test.tsx`), and a second send of the same operation (the server replaying the stored result is G17.api's, covered by its backend tests and by `gym-outbox-g17.test.ts` on the client).

## A real defect the device found (fixed)
The first offline attempt failed: the payment screen showed "Couldn't load this" instead of the roster form, and an offline import preview said "Couldn't save this" instead of "No connection". The Jest tests had used one assumed shape of a failed fetch, and the device's real failure was not read as "no connection". Fixed in `command-error.ts`: no answer from the server (an empty `code`, which postgrest-js always sets for a failed fetch) now counts by itself, and the platforms' own wordings are added; tests for ten shapes were added and a mutation of the new rule fails two of them. After the fix the same journey worked (above). A related, unfixed item: the shared `ErrorState` has its own anchored copy of the check, so a connection failure on a plain load still shows the general text (request for the shell lane).

## Receipt print, PDF and share on the emulator
- `receipt-1-screen-dark.png`: receipt screen. "Print or save receipt" builds a PDF and opens the Android share sheet: "Sharing 1 file", `<id>.pdf`, with Nearby Share, Print, Drive, Messages and Bluetooth (`receipt-2-share-sheet.png`).
- Choosing Print opens the Android print framework with the generated page: English `receipt-3-android-print-preview-en.png`, Hindi (Devanagari labels, from the owner Hindi account) `receipt-4-screen-hi-dark.png` and `receipt-5-android-print-preview-hi.png`. One page each, all fields present, no clipped glyphs.
- **Not checked, owner-side:** a print on a **physical phone** (a real printer, or a PDF viewer on a real device), the `Save as PDF` destination and the Drive and Messages targets. The emulator shows the sheet and the generated page only.

## Import with the fixed backend, on a device (attempt 2, 6 Dec 2026)
Fresh replay at the merged HEAD (it includes `20261212090600_g17_derived_uuid.sql`), seeded by `seed-gym.mjs` with `IMPORT_PROOF=1`:
- preview of the 150-row sample: 150 valid, 0 errors; commit: 150 saved, 0 errors; **imported members 150, ids that are not valid UUIDs 0** (before the fix: 138 of 150).
- Emulator, release build of the merged HEAD, signed in as the importing owner: the Members list loads (`captures/fixed-members-list-after-import-dark.png`) and a link to member 8 opens the member, not Today (`captures/fixed-member-detail-link-dark.png`). `defect/README.md` records the fix; the old screenshots stay as history.
- Dry run of the timed-setup steps by the implementer (not a timing record, box 1 not met): `captures/dryrun-1` to `dryrun-5` and the notes in `timed-setup-procedure.md`, which was corrected where a step was missing or wrong (step 7 had no plan step; the phone needs `+91`; the gym is reached through Settings, Workspaces).
- The 409 hint (M4): the outbox keeps the server's `duplicate_reference` or `stale_revision` hint instead of reading the message; covered by tests and mutations. Against the replay (not through the app UI) a front-desk duplicate reference returned 409 `{"code":"PT409","hint":"duplicate_reference"}` and a stale revision 409 `{"code":"PT409","hint":"stale_revision"}`, so the field the outbox reads is really on the wire; the duplicate-review journey itself was not walked on a device.

## Not captured on a device (so nothing here is claimed for them)
- **Screens with no capture at all:** O-08 freeze screen (never opened on a device); the import preview with errors and the import result screens as screenshots (the error rows were read as text only, and the 150-row preview summary was not seen on a device).
- **Screens with a single capture:** O-05 Add member (dark, English, dry run only: `dryrun-5`), O-07 Membership plans (dark, English: `dryrun-2`; no light, no Hindi). O-10 receipt exists in the dark theme only, English and Hindi; there is no light capture of it.
- **Hindi:** only the owner account, 9 screens, both themes (today, members, money, more, import, dues, reports, member, payment), plus the receipt and its print preview. Not captured in Hindi: coverage, reconcile, staff, export, requests, renew, request, correction, add member, plans, freeze, and every manager and front-desk screen.
- **Roles:** the manager role was not run on a device at all. Front desk: dark and English only (Money, Import, denied links, More with the offline list, the AC37 journey); no light and no Hindi.
- **Light theme:** owner English only (17 screens); none for front desk, none in the AC37 journey, none for the receipt.
- **States:** Needs attention with a conflicted or refused payment (tests only); a duplicate-reference review by an owner or manager; revocation of a role mid-session; the 24h stop and 72h purge of the roster (tests only, no clock change on a device); sign-out purge (not built, requested from another lane).
- **Print and share:** physical-phone print, Save as PDF, Drive and Messages targets.
- **Backend suites not run here:** `pnpm backend:test` (no backend change in this goal; the replay was exercised by the seed script).

## What a person still has to do
- The timed setup (box 1), by someone who did not build the app. The G17.api id fix has landed; follow `timed-setup-procedure.md`.
- A print check on a physical phone.
- Review of the Hindi copy (OW-13).
