# AC06 timed setup: 150 members in 90 minutes or less, by someone who did not build the app

Done-when box 1 of G17.app. AC06: *an owner can set up a gym with 150 members in 90 minutes or less.*

**Status: owner-gated. The procedure and the sample file are ready; no timing has been recorded.** The box is met only
when a person who did not build the app runs this procedure, fills the timing sheet below and the owner accepts it. No
agent can satisfy it, and nobody should write times into this file on their behalf.

## Known blocker (found 6 Dec 2026, before any run)

The server's `import.commit` makes member ids with `md5(...)::uuid`, which are mostly not valid UUIDs, so after step 4 the
Members list and the member pages fail in the app. **Do not run this procedure until the G17.api fix is merged** (see
`docs/plan/runs/G17.app/handoff.md`, Found for other goals; the evidence is in `docs/evidence/G17.app/defect/`). A run
before then would fail for a reason that is not the tester's.

## What is being proved

A new gym owner, working alone on a phone, can get from an empty gym to a working register of 150 members, each on the right
plan with the right dates and any opening dues, in at most 90 minutes of working time. The tester is not a developer of
FitLog and has not seen these screens before. They may read this page and the in-app copy, nothing else.

## Before the clock starts (the owner or a developer does this, not the tester)

Use a **disposable gym on a disposable backend**. Never the shared development stack, and never a real gym.

1. Bring up your own disposable backend and create a gym with one owner account for the tester. The replay tooling
   `node scripts/backend/replay-g17.mjs create|start|stop <empty directory>` gives a project of its own (own project id,
   ports in the 570xx range); `scripts/backend/gym-fixtures.mjs` seeds a gym and an owner. Point a debug or preview build of the
   app at that project.
2. Install the build on the tester's phone (or an Android emulator) and sign in as the gym owner. The gym must have **no
   members and no plans**, and "Register coverage" left at its default.
3. Put `docs/evidence/G17.app/sample-150-members.csv` where the tester can open it on the phone (a note, a chat message to
   themselves, or the clipboard). The file is synthetic: 150 invented names, phones `9000000001` to `9000000150`,
   `@example.invalid` emails, three plans (`MON` 1 month, `QTR` 3 months, `ANN` 12 months), start dates in November 2026, and
   opening dues on every eighth row. It has no row that is wrong on purpose.
4. Tell the tester the three plans the gym sells, so that setup needs no guessing:

   | Code | Name | Duration | Fee |
   |---|---|---|---|
   | `MON` | Monthly | 1 month | 1,500 |
   | `QTR` | Quarterly | 3 months | 4,000 |
   | `ANN` | Annual | 12 months | 12,000 |

5. Hand the tester the timing sheet. Confirm the phone's clock is visible, or give them a stopwatch.

## Steps the tester follows (the clock runs from step 1 to the end of step 7)

1. Open the app, open the gym workspace, and read what Today offers for an empty gym.
2. **Plans.** More, then Membership plans. Add the three plans in the table above. Check each plan shows the fee and duration.
3. **Import.** More, then Import members. Paste the contents of `sample-150-members.csv` into the CSV text box and choose
   Check the file. Read the summary: it should read 150 rows, 150 ready, 0 with errors, 0 possible duplicates. If the summary shows anything else, note it in the
   sheet, fix the cause (not the file's meaning) and check the file again. The clock keeps running.
4. **Commit.** Keep every row selected, tick the confirmation under the preview and choose Save 150 members. Wait for the
   Import finished screen, which should read 150 saved.
5. **Register coverage.** More, then Register coverage. Choose Complete (everyone who trains here is listed), then save.
6. **Check the register.** Open Members. Confirm 150 members are listed (scroll to the end, using Show more), search for
   `Aarav`, and open two members to see that the plan, the dates and (for a member whose row had an opening due) the dues
   are right. Open More, then Dues, and confirm the members with opening dues are listed.
7. **Add one member by hand and take one payment.** Members, then Add member: add a walk-in member on the Monthly plan.
   Open that member, choose Record payment, take 1,500 in cash, and confirm a receipt number is shown.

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
