# AC06 timed setup: upload 150 members and set up the gym in 90 minutes or less, by someone who did not build the app

AC06: *an owner can set up a gym with 150 members in 90 minutes or less.*

**Status: not run. This procedure belongs to goal G17.app.timed (lane "You"), which the owner split out of G17.app on 6 Dec
2026.** G17.app builds and proves the screens and the file upload; this page is what the timed run follows. The run counts
only when a person who did not build the app follows it, fills the timing sheet below, and the owner accepts it. No agent
can satisfy it, and nobody should write times into this file on their behalf. The filled sheet goes to
`docs/evidence/G17.app/timed-setup-record.md` (this file stays the blank procedure).

## What changed from the first version of this page

The first version had the tester paste the member list into a text box, and the emulator could not take 150 rows (typing them
with `adb` took about 23 minutes, estimated). **Nobody types or pastes 150 rows now.** The owner picks a file, CSV or Excel
(.xlsx), from the phone's storage with the system file picker. The typing and paste route, its 23-minute allowance and the
`type-csv.sh` script are gone. The timing budget below is rewritten for the upload route.

## What is being proved

A new gym owner, working alone on a phone, can get from an empty gym to a working register of 150 members, each on the right
plan with the right dates and any opening dues, in at most 90 minutes of working time. The tester is not a developer of
FitLog and has not seen these screens before. They may read this page and the in-app copy, nothing else.

## Timing budget (estimates, not measurements)

No time has been taken. These are the implementer's guesses from walking the screens, to help the owner plan the session; the
pass bar is the 90 minutes, not these numbers.

| Part | Estimate | Counted in the 90 minutes? |
|---|---|---|
| Developer: backend, empty gym, build, install, push the sample file to the phone, hand over the credentials | 45 to 90 minutes (the first build is the slow part) | no (before the clock) |
| Tester, step 1 (find the gym, read the four tiles) | 2 to 5 minutes | yes |
| Tester, step 2 (three plans by hand: about 2 minutes each, the form scrolls) | 6 to 12 minutes | yes |
| Tester, step 3 and 4 (choose the file, read the preview, save) | 3 to 8 minutes | yes |
| Tester, step 5 (coverage) | 1 to 3 minutes | yes |
| Tester, step 6 (check the register: scroll, search, open two members, Dues) | 8 to 15 minutes | yes |
| Tester, step 7 (a walk-in member and one payment) | 6 to 12 minutes | yes |
| Total working time for a careful first-time user | roughly 30 to 55 minutes | yes |

A whole session, with the developer's setup and a short debrief, is about 2 to 3 hours. If the preview shows problems (step 3),
fixing them is the tester's time and counts.

## Before the clock starts (the owner or a developer does this, not the tester)

Use a **disposable gym on a disposable backend**. Never the shared development stack, and never a real gym.

**Route that was run, and the one to use: an Android emulator on the developer's Mac** (AVD `fitlog-mb3` as `emulator-5558`,
Android 14, 1080x2400, started with `emulator -avd fitlog-mb3 -port 5558`). A real phone is **untested and not the supported
route** until someone proves the steps in "Real phone (untested)".

1. **Backend.** Bring up your own disposable backend and create an empty gym with one owner account for the tester:
   `node docs/evidence/G17.app/replay-app.mjs create <empty directory>`, then `start <directory>`, then
   `REPLAY_DIR=<directory> EMPTY_GYM=1 node docs/evidence/G17.app/seed-gym.mjs <credentials file>`. That makes a tester owner
   and a gym with no plans and no members. Use a fresh replay every time, at a commit that includes migration
   `20261212090600_g17_derived_uuid.sql`.
2. **Build.** `REPLAY_DIR=<directory> zsh docs/evidence/G17.app/build-apk.sh <out directory>` makes a **release** build
   (`assembleRelease`; it is not a debug build) that talks to `http://10.0.2.2:59021`, the emulator's name for the Mac. For
   this evidence build only the script adds `usesCleartextTraffic="true"` to the generated manifest, because a release build
   otherwise refuses plain http and the local backend has no TLS. Then `adb -s emulator-5558 install -r <out directory>/fitlog-app.apk`.
   After building, run `git checkout -- apps/mobile/package.json` (the build edits its scripts) and check `git status` is clean.
3. **Sign-in handoff.** The credentials file is the `<credentials file>` path given to the seed script. Keep it outside the
   repository (mode 0600; the seed script writes it that way). It is JSON; the tester account is `users.tester`, with
   `email` (`g17app-tester-<run>@example.invalid`) and `password` (a random string of letters and digits ending in `aA1`),
   and the empty gym is `emptyGymId`. Give the tester the email and password on paper or in a message, not in the repo.
   On the device the tester taps Email, types the email, taps Password, types the password, and chooses Sign in; type slowly
   on the emulator's keyboard (a long string can lose characters when sent with `adb`). For the developer, `zsh
   docs/evidence/G17.app/signin.sh <credentials file> tester` does it by `adb` and works **only** on `emulator-5558` (it
   refuses any AVD not named `fitlog-mb3`); it clears the app's data first, and prints "no Today tab" in Hindi, which is harmless.
   After sign-in the gym must have **no members and no plans**, and "Register coverage" left at its default.
4. **Put the member file on the phone.** The tester uploads a file; the developer puts it where the phone's file picker can see
   it. On the emulator: `adb -s emulator-5558 push docs/evidence/G17.app/sample-150-members.csv /sdcard/Download/` and the same
   for `sample-150-members.xlsx` (both files hold the same 150 rows; the tester may use either, and writes which on the
   sheet). If the picker's Downloads list does not show them at once, open the picker's menu and choose another place and back,
   or run `adb -s emulator-5558 shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/sample-150-members.csv`.
   On a real phone, copy the file into Downloads (cable, cloud drive or message to yourself) and check it opens in the Files app.
   The file is synthetic: 150 invented names, phones `9000000001` to `9000000150`, `@example.invalid` emails, three plans (`MON`
   1 month, `QTR` 3 months, `ANN` 12 months), start dates in November 2026. **18 of the 150 rows carry an opening due**
   (every eighth member: numbers 8, 16 and so on up to 144; amounts 500 to 3,500). The tester can tell from the `opening_due`
   column of the file (non-empty), and later from Dues, which must list exactly those 18 members. It has no row that is wrong on
   purpose. `make-sample-xlsx.mjs` rebuilds the `.xlsx` from the CSV byte for byte.
5. Tell the tester the three plans the gym sells, so that setup needs no guessing. The rows of the file name them by code, so the
   plans must exist before the file is checked:

   | Code | Name | Duration | Fee |
   |---|---|---|---|
   | `MON` | Monthly | 1 month | 1,500 |
   | `QTR` | Quarterly | 3 months | 4,000 |
   | `ANN` | Annual | 12 months | 12,000 |

6. Hand the tester the timing sheet. Confirm the device's clock is visible (the emulator shows it in the status bar), or give them a stopwatch.

### Real phone (untested)
Nothing in this goal ran on a real phone. A route that might work, each part unproven: (a) the replay's API port `59021` must
be reachable from the phone on the same Wi-Fi: check with `lsof -iTCP:59021 -sTCP:LISTEN` that it listens on all interfaces
(`*:59021`), not only `127.0.0.1`, and allow incoming connections to it in the Mac's firewall; (b) find the Mac's LAN address
(`ipconfig getifaddr en0`); (c) build with `BACKEND_URL=http://<that address>:59021` (the script's option; the manifest flag it
adds already allows plain http to any host); (d) install the apk with `adb install` over USB; (e) open `http://<address>:59021/auth/v1/health`
in the phone's browser first. Only the Mac's own emulator reaching `10.0.2.2:59021` was run. Use a throwaway Wi-Fi, never a
public one, because the disposable backend has weak local keys.

## What the offline roster rules covered
The 24h stop and 72h purge of the downloaded roster were tested in code only (Jest, with a moved clock); they were not run on a
device and are not part of this timed run.

## Steps the tester follows (the clock runs from step 1 to the end of step 7)

1. Open the app. Choose Settings (top right of Today), then Workspaces, then the gym. Look at the four tiles on the gym's Today: Outstanding dues, Visits, Active register and Corrected collections should all read zero (₹0, 0, 0, ₹0). Write them on the sheet.
2. **Plans.** More, then Membership plans. Choose New plan and add the three plans in the table above (name, code, fee, duration in calendar months; leave the freeze allowance at 30). Check each plan shows the fee and duration.
3. **Import.** More, then Import members. Choose **Choose a file**. The phone's own file picker opens: open its menu, go to Downloads
   and pick `sample-150-members.csv` or `sample-150-members.xlsx`. The app reads the file on the phone (it is not uploaded
   anywhere) and shows a preview. Read the summary: it should read 150 rows, 150 ready, 0 with errors, 0 possible duplicates. If
   the summary shows anything else, or the app says it cannot use the file, note it in the sheet, fix the cause (not the file's
   meaning) and choose the file again. The clock keeps running.
4. **Commit.** Keep every row selected, tick the confirmation under the preview and choose Save 150 members. Wait for the
   Import finished screen, which should read 150 saved.
5. **Register coverage.** More, then Register coverage. Choose Complete (everyone who trains here is listed), leave the opening days as they are, then choose Save coverage.
6. **Check the register.** Open Members. Confirm 150 members are listed (the list shows 50 at a time: scroll to the end and choose Show more until it is gone; the last member is number 150), search for
   `Aarav`, and open two members to see that the plan, the dates and (for a member whose row had an opening due) the dues
   are right. Open More, then Dues, and confirm the members with opening dues are listed.
7. **Add one member by hand and take one payment.** Members (scroll back to the top), then Add member: name `Walk-in Tester`, phone
   `+919111111111` (with the country code), Adult, then Save. The new member's page opens. Choose Renew, pick the Monthly plan
   (shown as MON and its fee), choose Confirm, read the preview, choose Confirm again. Then Record received payment: take the
   plan's fee in cash (1,500 with the plans above), review, and Confirm received payment. A receipt number is shown.

Stop the clock when the receipt is on the screen.

## Timing sheet (the tester or an observer fills this in; leave it blank until a real run)

| Field | Entry |
|---|---|
| Tester (role, not name) and whether they built or worked on FitLog | |
| Date of the run | |
| Phone or emulator, Android version, app build (git commit) | |
| Backend (replay project id, never the shared stack) | |
| File used in step 3 (CSV or .xlsx) | |
| Clock start time | |
| After step 2 (plans) | |
| After step 3 (file checked, any problems noted below) | |
| After step 4 (import finished shown) | |
| After step 5 (coverage saved) | |
| After step 6 (register checked) | |
| Clock stop time (step 7, receipt shown) | |
| **Total working time, in minutes** | |
| Members in the register at the end (expect 151) | |
| Help given by anyone (what, when) | |
| Problems and confusion, in the tester's own words | |

## Pass condition

All of these are true:

1. Total working time is **90 minutes or less**.
2. The 150 members came from an uploaded file: nothing was typed or pasted as rows.
3. The register ends with **151 members** (the 150 from the file and the walk-in), each on the plan and with the dates the file
   gave.
4. Members whose rows carried an opening due appear in Dues with that amount, and Dues shows nobody else.
5. The walk-in member has exactly one receipt.
6. The tester was not helped by anyone beyond reading this page and the app. Any help is written in the sheet; help during a
   step makes the run void and it is repeated with another tester.
7. The tester did not build or work on FitLog.

A fail is a useful result: write down where the time went, and the next attempt fixes that screen.

## After the run

1. Save the filled sheet as `docs/evidence/G17.app/timed-setup-record.md` (this file stays the blank procedure).
2. Remove what the run created: stop and remove the disposable backend's containers and volumes (the replay `stop` command
   does this) and confirm no gym or user from the run is left on any shared environment.
3. Tell the owner the total time and the pass or fail. The owner then decides whether to tick the box of G17.app.timed.

## Dry run by the implementer (not a timing record)

On 6 Dec 2026 the implementer walked the first version of these steps once on an emulator, to see whether the procedure is
complete. **Dry run, not a timing record: no times were taken, and it does not meet G17.app.timed.** It was done by the person
who built the app, so it counts for nothing as evidence of AC06. Problems it found were fixed in the text above: step 1 did not
say how to reach the gym; the plan form also asks for a freeze allowance (default 30); coverage's button is Save coverage; the
member list shows 50 at a time; step 7 had no plan step (Renew), and the phone needs its country code. The upload route itself
was walked on a device on 6 Dec 2026 (`README.md`, "File upload on a release build"): that too is a dry run, not a timing record.
