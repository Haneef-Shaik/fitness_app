# AC06 timed setup: 150 members in 90 minutes or less, by someone who did not build the app

Done-when box 1 of G17.app. AC06: *an owner can set up a gym with 150 members in 90 minutes or less.*

**Status: owner-gated. The procedure and the sample file are ready; no timing has been recorded.** The box is met only
when a person who did not build the app runs this procedure, fills the timing sheet below and the owner accepts it. No
agent can satisfy it, and nobody should write times into this file on their behalf.

## Former blocker (fixed)

Imported members used to get invalid ids (`md5(...)::uuid`), so the Members list failed after step 4. That is fixed on main
(migration `20261212090600_g17_derived_uuid.sql`, commit 0c72648) and proved on a device: see `defect/README.md`. A run needs a
backend that includes that migration (a fresh replay does).

## Dry run by the implementer (not a timing record)

On 6 Dec 2026 the implementer walked these steps once on an emulator against a fresh replay, to see whether the procedure is
complete and can be followed by someone else. **It is not a timing record, no times were taken, and it does not meet box 1.**
It was done by the person who built the app, so it counts for nothing as evidence of AC06. What was and was not done:
- Done on the device by hand: step 1 (Settings, Workspaces, the gym), step 2 (all three plans), step 5 (coverage), step 7 (add a
  member, give a membership, record a payment, receipt shown). Screenshots: `captures/dryrun-*.png`.
- Step 3 and 4 only in part: the emulator cannot paste 150 rows (its clipboard is not shared with the host, and typing the file
  with `adb` drops characters), so on the device only a 3-row subset without the `age_status` and `joined_on` columns was
  checked. It shows the preview's error rows in plain words. The full 150-row file was previewed and committed through the same
  server commands by script (150 valid, 150 saved, every id a valid UUID) and the resulting register was opened on the device
  (member 8's page opens; the list loads). The wording of the summary for the full file ("150 ready") was not seen on a device.
- Step 6: the Members list loads, shows 50 members per page with "Show more" at the end, and a member's page shows plan, dates
  and dues. The scroll to all 150, the search for `Aarav` and the Dues screen were not walked on the device.

Issues found, and the text changed below because of them:
1. Step 1 did not say how to reach the gym: it is Settings (top right of Today), then Workspaces, then the gym.
2. Step 2: the plan form also asks for a freeze allowance (leave the default 30) and starts on "Calendar months", which is right
   for all three plans; the plan list is empty with no hint until the first plan is saved, and the form scrolls.
3. Step 5: the button is called Save coverage, the opening days are preset (Mon to Sat, leave them).
4. Step 6: the member list shows 50 at a time; Add member and the search box scroll away with the list, so scroll back up.
5. Step 7 was wrong: the Add member form has no plan. After saving the member, open the member, choose Renew (it starts a new
   membership), pick the plan (shown by code and fee, for example MON), choose Confirm, read the preview, choose Confirm again;
   then Record received payment. The phone must be typed with its country code (`+919111111111`): a plain ten-digit number
   was refused with "Some details aren't accepted". The amount to take is the plan's fee (the dry run used a gym whose plans
   cost 1,000, not the 1,500 in the table).
6. The empty gym for the tester is made with the seed script's `EMPTY_GYM=1` mode (see Before the clock starts).

## What is being proved

A new gym owner, working alone on a phone, can get from an empty gym to a working register of 150 members, each on the right
plan with the right dates and any opening dues, in at most 90 minutes of working time. The tester is not a developer of
FitLog and has not seen these screens before. They may read this page and the in-app copy, nothing else.

## Before the clock starts (the owner or a developer does this, not the tester)

Use a **disposable gym on a disposable backend**. Never the shared development stack, and never a real gym.

1. Bring up your own disposable backend and create an empty gym with one owner account for the tester:
   `node docs/evidence/G17.app/replay-app.mjs create <empty directory>`, then `start <directory>`, then
   `REPLAY_DIR=<directory> EMPTY_GYM=1 node docs/evidence/G17.app/seed-gym.mjs <credentials file>` (a tester owner and a gym
   with no plans and no members; the file holds the sign-in, mode 0600). Build the app against it with
   `REPLAY_DIR=<directory> zsh docs/evidence/G17.app/build-apk.sh <out directory>` (a debug build for this backend only).
2. Install the build on the tester's phone (or an Android emulator) and sign in as the gym owner. The gym must have **no
   members and no plans**, and "Register coverage" left at its default.
3. Put `docs/evidence/G17.app/sample-150-members.csv` where the tester can open it on the phone (a note, a chat message to
   themselves, or the clipboard). The file is synthetic: 150 invented names, phones `9000000001` to `9000000150`,
   `@example.invalid` emails, three plans (`MON` 1 month, `QTR` 3 months, `ANN` 12 months), start dates in November 2026, and
   opening dues on every eighth row. It has no row that is wrong on purpose. Put it on the phone's clipboard (copy it from a note), because the Import screen takes pasted text, not a file.
4. Tell the tester the three plans the gym sells, so that setup needs no guessing:

   | Code | Name | Duration | Fee |
   |---|---|---|---|
   | `MON` | Monthly | 1 month | 1,500 |
   | `QTR` | Quarterly | 3 months | 4,000 |
   | `ANN` | Annual | 12 months | 12,000 |

5. Hand the tester the timing sheet. Confirm the phone's clock is visible, or give them a stopwatch.

## Steps the tester follows (the clock runs from step 1 to the end of step 7)

1. Open the app. Choose Settings (top right of Today), then Workspaces, then the gym. Read what Today offers for an empty gym.
2. **Plans.** More, then Membership plans. Choose New plan and add the three plans in the table above (name, code, fee, duration in calendar months; leave the freeze allowance at 30). Check each plan shows the fee and duration.
3. **Import.** More, then Import members. Paste the contents of `sample-150-members.csv` into the CSV text box and choose
   Check the file. Read the summary: it should read 150 rows, 150 ready, 0 with errors, 0 possible duplicates. If the summary shows anything else, note it in the
   sheet, fix the cause (not the file's meaning) and check the file again. The clock keeps running.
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
2. The register ends with **151 members** (the 150 from the file and the walk-in), each on the plan and with the dates the file
   gave.
3. Members whose rows carried an opening due appear in Dues with that amount, and Dues shows nobody else.
4. The walk-in member has exactly one receipt.
5. The tester was not helped by anyone beyond reading this page and the app. Any help is written in the sheet; help during a
   step makes the run void and it is repeated with another tester.
6. The tester did not build or work on FitLog.

A fail is a useful result: write down where the time went, and the goal's next attempt fixes that screen.

## After the run

1. Save the filled sheet as `docs/evidence/G17.app/timed-setup-record.md` (this file stays the blank procedure).
2. Remove what the run created: stop and remove the disposable backend's containers and volumes (the replay `stop` command
   does this) and confirm no gym or user from the run is left on any shared environment.
3. Tell the owner the total time and the pass or fail. The owner then decides whether to tick the box.
