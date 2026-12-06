# Owner inbox · 6 December 2026

Plain-language list of what needs you. Board state: **Done 25 of 116.** Running 1 (PL-1, waits for your push). Ready 12. Blocked 78. These counts come from the orchestrator's facts for 6 December (`node scripts/plan/status.mjs ready` was not run for this update).

**Draft status.** This inbox and its packs are DRAFT, for you to review. They are not legal or financial advice.

## 1 · Do these first (estimates in each card, plus waiting)

1. **PL-1: push the CI branch and turn on branch protection.** About 40 min (estimate). Blocks MS-0 and PL-2, the staging gate. Steps are in the PL-1 card, section 2.
2. **OW-3: open the platform accounts.** About 2 to 3 hours (estimate). Blocks PL-2 and OW-6. Decide the region first (D1). Steps: OW-3 card, section 2.
3. **OW-4: store accounts and signing keys.** About 1 to 2 hours (estimate), plus store checks that can take days. Blocks OW-7, PL-7 and PL-8. Steps: OW-4 card, section 2.
4. **OW-5: start the SMS and WhatsApp registrations.** About 1 to 2 hours to start (estimate). Then weeks of waiting: the archived plan gives 1 to 2 weeks for DLT and 1 to 3 weeks for Meta. Blocks G13 and OW-11. Steps: OW-5 card, section 2.
5. **OW-9: book counsel and start field work.** About 1 hour to book (estimate). Counsel can take 2 to 4 weeks to start (archived plan). Blocks OW-10, then OW-11 and G23 (the gym pilot).
6. **MB-3.perf: measure the commit speed on your reference Android phone.** About 30 minutes of your time, plus the release build (estimate; build time not checked). You need a physical phone; the emulator does not count. Blocks QA-3 (1 direct; the chain count is not checked). Steps: MB-3.perf card, section 2.
7. **G17.app.timed: a person who did not build FitLog sets up 150 members from a file.** About 2 to 3 hours for a session (procedure estimate). Needs a physical phone. The procedure must be refreshed first (see the card). Blocks G23 (1 direct). Steps: G17.app.timed card, section 2.

**New decisions, one line each.** D15 to D19 in section 3. Approve or decline each. Recommended defaults are set, so "go" works.

**Parallel on one afternoon.** Items 2, 3, 4 and 5 are separate sign-ups with no dependency on each other. Do PL-1 first (it is one push and one pull request). Do the decisions in section 3 (about 10 minutes for D15 to D19, plus D1 to D12 as before) before item 2, because D1 sets the region.

**Also waiting for you, smaller:** OW-8 (recruit 12 to 20 beta testers, about 2 to 3 hours, estimate), OW-13 (read the exercise texts, time not estimated), DS-6 (approve the icon direction and the name), G14.data (choose how the food records are made).

## 2 · Owner items, the cards

Direct downstream counts below come from the "Needs" lines in `GOALS.md`. Chain counts (everything waiting behind an item) need `status.mjs show <ID>`, which was not run for this update.

### PL-1 · CI branch and protection · waits: 2 direct (MS-0, PL-2)
- **Before you start:** do not delete the worktree `.claude/worktrees/agent-a2018a807750be514`. It holds the branch. Decide D8 (history and protection). The defaults are fine.
- **What to do:**
  1. Terminal: `cd /Users/Adya/personals/fitness_app`, then `git push -u origin plan/pl-1-backend-diff`. Sign in to GitHub in the browser if asked.
  2. Pushing a branch starts no checks. Open https://github.com/Haneef-Shaik/fitness_app, click **Pull requests**, then **New pull request**.
  3. Base `main`, compare `plan/pl-1-backend-diff`. Title "PL-1 hosted CI: backend diff fix". Click **Create pull request**.
  4. Wait for three green checks: **check**, **backend**, **ci-guard**. If one is red, open its log and send the red annotation text to a session. Do not merge a red pull request.
  5. When all three are green, click **Merge pull request**, then **Confirm merge**. This step changes `main`.
  6. Open the **Actions** tab. Three push runs start on the new `main`. Wait until all three are green.
  7. Only after step 6: **Settings**, **Rules**, **Rulesets**, **New branch ruleset**. Target `main`, enforcement **Active**, bypass list **empty**. Turn on: restrict deletions, block force pushes, require a pull request (approvals **0**), require status checks, and "require branches to be up to date". Add **check**, **backend** and **ci-guard**, each with source **GitHub Actions**.
  8. **Settings**, **Actions**, **General**: "Fork pull request workflows from outside collaborators" set to **Require approval for all outside collaborators**.
  9. Save a screenshot of the ruleset as `docs/evidence/PL-1/branch-protection.png` (no tokens). Tell a session "PL-1 box 1 and box 3 done, with the run links".
- **Done when:** box 1 (three green push runs on one `main` commit) and box 3 (the ruleset with evidence) are met. Box 2 is agent work after that. The board marks PL-1 Done; you do not tick it.
- **Default if you say "go":** history kept; protection on, pull requests only, 0 approvals, outside contributors approved by you.

### OW-3 · Platform accounts · waits: 2 direct (PL-2, OW-6)
- **What to do:** open a Supabase organisation with separate staging and production projects in one region; a domain with DNS; a sending domain for email (SMTP, D12); two error-monitoring projects (D11); an AI provider key with a low staging spend cap; Google sign-in clients for web, Android and iOS; an Expo account. Put a spend alert on every account that bills.
- **Decide first (D1):** hosting region. Default: the nearest India-friendly region that Supabase and the host both offer.
- **Done when:** `docs/evidence/OW-3/accounts.md` lists each account (no secrets) and spend alerts are set on each billing account. Then `node scripts/plan/status.mjs set OW-3 done --who You`.
- **Default if you say "go":** D1 default, and spend alerts at a low cap you choose.

### OW-4 · Store accounts and signing keys · waits: 3 direct (OW-7, PL-7, PL-8)
- **What to do:** sign up for the Play Console and the Apple Developer Program. Create a real Android upload key, kept outside the repository, with two backups. Turn on Play App Signing. Configure Sign in with Apple.
- **Done when:** both store accounts are active and the upload key has two confirmed backups, recorded with no secrets. Then `status.mjs set OW-4 done --who You`.
- **Default if you say "go":** Play Console and Apple Developer Program. The upload key is kept out of the repository.

### OW-5 · SMS and WhatsApp registrations · waits: 2 direct (G13, OW-11)
- **What to do:** register the entity and the OTP template on DLT (TRAI) with your chosen SMS provider. Start Meta Business verification for the WhatsApp number. Set real-send budgets. Keep all secrets out of the repository.
- **Done when:** a DLT-approved OTP reaches an Indian number, and Meta Business verification is approved. Each has dated proof in `docs/evidence/OW-5/`. Then `status.mjs set OW-5 done --who You`.
- **Default if you say "go":** start both now; the waits run in parallel.

### OW-9 · Field validation for gyms · waits: 1 direct (OW-10), and the whole gym pilot behind it
- **What to do:** book counsel (the invite and consent flow, the gym terms and data processing agreement, minors, AI calling). Then interviews with gym owners and members (`docs/PRD.md` §14.6). Then five signed pilot gyms with baselines.
- **Done when:** notes, signed terms and baselines are in private research records, with an index in `docs/evidence/OW-9/` (no personal data). Then `status.mjs set OW-9 done --who You`.
- **Default if you say "go":** there is no default for field work. Start with counsel.

### MB-3.perf · Durable commit p95 on the reference Android phone · waits: 1 direct (QA-3)
- **Needs a physical phone.** The emulator run is only a rehearsal and does not count.
- **The bar:** a logged set is durable in under 100 ms at p95, over at least 200 commits in 20 sessions, on a release build on the reference phone.
- **What to do** (full text: `docs/evidence/MB-3/commit-p95-procedure.md`, "Owner steps on the reference device"):
  1. Phone: turn on Developer options and USB debugging. Plug it in. In Terminal run `adb devices` and note the serial.
  2. Build the benchmark APK. Run the commands in procedure step 1. Two rules: the `sed` line must change the application id to `com.fitlog.app.bench`, and `git checkout package.json` must run after the prebuild. Do not commit the `android/` folder.
  3. Install it. Run the commands in procedure step 2 (uninstall `com.fitlog.app.bench` first, then install the APK). Keep the phone in use: battery saver off, screen on, plugged in or above 50 percent, no other app open.
  4. Run the measurement (about 5 minutes): `node scripts/perf/commit-p95.mjs --serial <serial> --package com.fitlog.app.bench --apk apps/mobile/android/app/build/outputs/apk/release/app-release.apk --reference-device "<make and model>" --out docs/evidence/MB-3/commit-p95-reference-device.md`.
  5. Repeat steps 3 and 4 twice more. Save the files as `docs/evidence/MB-3/commit-p95-reference-device-run2.md` and `...-run3.md`.
  6. Open the first file. It must say **Meets the bar on the reference device**. Keep the worst of the three runs as the result.
  7. Remove the test app: `adb -s <serial> uninstall com.fitlog.app.bench`. Never uninstall `com.fitlog.app` on a phone you use: its unsynced work is only on the phone.
- **Done when:** `docs/evidence/MB-3/commit-p95-reference-device.md` says **Meets the bar on the reference device**. Then `node scripts/plan/status.mjs set MB-3.perf done --who You`.
- **If the result is 100 ms or more:** do not change the bar or the sample. Tell a session. The fix (profiling the database write) is agent work.
- **Default if you say "go":** name the phone you will test by make and model. The script needs that name, and it refuses emulators.

### G17.app.timed · Timed 150-member setup (AC06) · waits: 1 direct (G23)
- **Needs a physical phone, and a tester who did not build FitLog or work on it.**
- **Not ready yet. The procedure must be refreshed first.** `docs/evidence/G17.app/timed-setup-procedure.md` still describes the old sign-in. It has no step for the six-step member onboarding that a staff account meets after SC-5. A small docs fix is proposed as the next task. It is NOT done yet. Do not start the run until it is.
- **What to do (after the refresh):**
  1. Choose the tester. Give them the procedure only, not the app's code.
  2. Copy `docs/evidence/G17.app/sample-150-members.xlsx` and `sample-150-members.csv` into the phone's Downloads folder (cable, cloud drive, or a message to yourself). Check they open in the phone's Files app.
  3. A developer prepares the disposable backend, the gym and the tester login, and the release build (procedure, "Before the clock starts"). Never use the shared development stack or a real gym.
  4. Start the clock. The tester follows steps 1 to 7 of the procedure. The tester picks the file from the phone's storage. Nobody types or pastes member rows.
  5. Save the filled timing sheet as `docs/evidence/G17.app/timed-setup-record.md`.
  6. Tell a session the total time and pass or fail.
- **The pass bar (all seven must hold):** total working time 90 minutes or less; members came from the file only; 151 members in the register at the end (150 plus the walk-in); the 18 members with opening dues show in Dues and nobody else; the walk-in member has one receipt; the tester was not helped; the tester did not build FitLog.
- **Done when:** the record shows a pass on all seven. Then `node scripts/plan/status.mjs set G17.app.timed done --who You`.
- **Default if you say "go":** nothing starts until the procedure refresh is done. After that, use a tester you name who has never used FitLog.

### OW-8 · Recruit beta testers · waits: 1 direct (QA-6)
- **What to do:** write a short invite (what the app is, the 14-day dates, how to give feedback). Recruit 12 to 20 adults in India, and keep the list private. Set up a feedback channel.
- **Done when:** the list and the channel exist, and the testers know the dates. Note it in the tracker, then `status.mjs set OW-8 done --who You`.
- **Default if you say "go":** a private WhatsApp group or email list for feedback. The choice is yours.

### OW-13 · Read the exercise texts and starter programmes · waits: 1 direct (QA-5)
- **What to do:** CT-1 is done, so the content is in `content/catalogue.json`. Its provenance is in `docs/evidence/CT-1/provenance-and-review.md`. Read each exercise instruction and the three starter programmes. Read the Hindi copy list too, or have a Hindi reader check it. Write fixes as one list (exercise, what is wrong, fix) in `docs/evidence/OW-13/corrections.md`.
- **Done when:** the list exists, or "no changes" with the date is in the tracker. Then `status.mjs set OW-13 done --who You`.
- **Default if you say "go":** none. A human read is the point. If time is short, read the most-used items first and note what you covered.
- **Note:** the old instruction files named in earlier plans were removed in the reset. Use the paths above.

### DS-6 · App icon, splash and store art · waits: 2 direct (PL-7, PL-8)
- **What to do:** approve the icon direction (Momentum, volt lime, as chosen in OW-1). Decide the final name (D10). Run the trademark search yourself; a lawyer should confirm before the stores see the name.
- **Done when:** your approval of the assets is recorded, and the name's trademark clearance is recorded on the DEC-01 row. Then the agent records the result.
- **Default if you say "go":** the name "FitLog" if the search is clear. The search takes one to two weeks (estimate).

### G14.data · Indian foods and Hinglish search · waits: 1 direct (MS-4)
- **What to do:** choose how the 500 food records are made (D9). The files name no licensed food dataset and no price, so no source is chosen.
- **Done when:** at least 500 reviewed records carry a source and licence, and the acquisition record is in `docs/evidence/G14.data/`.
- **Default if you say "go":** write our own reviewed records (option A in D9). Time depends on how many people review them (not estimated in the files).

## 3 · Decisions

One sitting. The table holds the older decisions (D1 to D12, unchanged). D15 to D19 are new, below the table, one line each.

| # | Decision | Default if you say "go" |
|---|---|---|
| D1 | Hosting region (OW-3) | Nearest India-friendly region that Supabase and the host both offer |
| D2 | Lowest iPhone version (DS-5) | Accept iOS 16.4 and update the PRD line. Forcing 16 needs an older SDK |
| D3 | Lowest Android version (DS-5) | Keep the build floor at API 24, promise and test Android 10 and later |
| D4 | "Not now" on the notification explanation (SC-7) | Keep it, and add a "Turn on notifications" line in Settings (SC-6) |
| D5 | Gym financial record retention (DEC-04, G17.api) | Keep everything for now. Ask counsel or your accountant at OW-6 |
| D6 | Suggested daily targets (DEC-14, SC-5) | Keep suggestions off until a qualified review |
| D7 | Deleting a whole diary day (MB-2, MB-5) | Confirm: removal, with a record of what was removed |
| D8 | PL-1 history and protection | Keep history; protection on, pull requests only, 0 approvals |
| D9 | Food records: write our own, or buy a licence (G14.data) | Write our own reviewed records |
| D10 | Final name and icon approval (DEC-01, DS-6) | "FitLog" if the trademark search is clear |
| D11 | Crash-report region (Sentry) | US |
| D12 | Sign-up email sender | Resend |

Answer by telling a session, for example: "decisions: all defaults". The session records them in the tracker.

### D15 · Offline start beyond one hour (new goal, data lane)

**Background.** An admitted member account opens offline on a cold start only within about one hour of its last sign-in refresh (the access token lasts 3600 seconds). A member who last opened the app yesterday and has no signal at the gym gets the welcome screen after about 25 seconds. The fix is in `MemberProvider.tsx`: keep the stored session when the refresh fails because of the network. It was checked by an independent verifier in node. It is not yet tested on a phone.

- **Approve (recommended):** a new goal in the data lane, before the beta. The orchestrator writes the card. Result: an admitted account stays usable offline. The staff-disabled case is decided in D17.
- **Decline:** a member with no signal after an hour since the last refresh sees the welcome screen at the gym.

**How to answer:** "approve D15" or "decline D15".

### D16 · Owner id on the gym command (new goal, gym lane, low urgency before the gym pilot)

**Background.** The gym command sends no account id. If someone switches account between the account check and the network request, the request goes out as the new account. In the app this cannot happen through the normal screens (sign-out is blocked while gym work waits, and the deep-link login works only when signed out). Only a forced sign-out and a new login within milliseconds could trigger it. The worst effect is one payment recorded under the wrong staff name. No money is lost or doubled.

- **Approve (recommended):** add an owner id to `gym_command_v1`, and the server refuses a mismatch. This is a contract change in the gym lane. Result: the window closes.
- **Decline:** the window stays. The tracker records it as an accepted limit for gym work.

**How to answer:** "approve D16" or "decline D16".

### D17 · A taken-back admission outranks the cached profile (identity owner)

**Background.** An account that was admitted on this device, then deleted or disabled on the server, can still open offline from its cache within the token window (about one hour).

- **Option A (recommended): yes.** A taken-back admission outranks the cache. Result: a disabled account is also refused offline. This goes into the D15 goal.
- **Option B: keep as is.** Result: a removed or disabled account can still open the cached screens until its token runs out.

**How to answer:** "D17 option A" or "D17 option B".

### D18 · The "Paste CSV text instead" button on the import screen

**Background.** You said nobody will type or paste member rows. The import screen still has a small button for pasting.

- **Option A (recommended): keep it** as a fallback. Result: costs nothing; the screen keeps a second route.
- **Option B: remove it.** Result: the screen says file upload only. A small change.

**How to answer:** "D18 option A" or "D18 option B".

### D19 · Gym staff skip member onboarding (new goal, small)

**Background.** After SC-5, a gym staff account with no member profile meets the six-step member onboarding first. A deep link does not skip it.

- **Approve (recommended):** a small goal lets a gym staff account skip member onboarding. Result: staff reach the gym screens at once.
- **Decline:** staff go through the six member steps first. Result: slower, but nothing else changes.

**How to answer:** "approve D19" or "decline D19".

## 4 · Escalations

**None open.** The three holds from 6 December are answered and merged:

- **SC-5** (sign-in and onboarding): done. Box 4 was answered with option 1 (a Dark build next to the Dark Figma frame; the Light build is checked against the same tokens).
- **MB-3** (durable offline log): done, split. The speed test became MB-3.perf (section 2).
- **G17.app** (owner, manager and front-desk screens): done, split. The timed 150-member run became G17.app.timed (section 2). The import takes a picked CSV or Excel file.
- **SC-5-fix1** (no board card): an admitted account now opens Today offline on a cold start. Before the fix the app showed an error panel.

Nothing runs on a physical phone yet. iOS is untested.

## 5 · Waiting on the outside world

| Wait | Goal | Length (estimate or archived plan) | Since |
|---|---|---|---|
| Counsel engagement (legal pages, gym terms, minors, AI calling) | OW-6, OW-9 | 2 to 4 weeks | not started; the clock starts when you book |
| DLT registration (entity, sender, OTP template) | OW-5 | 1 to 2 weeks | not started |
| Meta Business verification, WhatsApp number | OW-5, OW-11 | 1 to 3 weeks, then a review per template | not started |
| Name and trademark search | DS-6, DEC-01 | 1 to 2 weeks | not started |
| Play closed test: 12+ testers for 14 days | QA-6 | 14 days | not started |
| First iOS App Review | QA-6 | days to weeks | not started |
| Gym pilot (five gyms) | OW-12 | 10 weeks | not started |

## 6 · Awareness (no decision needed now)

- **Import: a crafted file can hold the screen.** A file that stays inside every import limit can keep the import screen on "Reading the file" for about 30 to 67 seconds (measured on an emulator). You cannot cancel it. Honest files take about one second. There is no progress indicator yet.
- **Import: some names break the whole batch.** A name with a NUL character or a lone surrogate makes the server reject the whole import with a generic message. Right-to-left marks are accepted. The server change belongs to G17.api and is not made.
- **Sign-out does not clear the cached roster.** PRD 20.1.1, settings lane.
- **Cold start offline after an hour.** Decision D15.
- **A corrupt legacy cache row can make the member cache unopenable.** No recovery path yet. A goal is needed before MS-5 claims NF-07.
- **The member cache tests use an in-memory fake,** not real SQLite.
- **Retention stays NULL** (keep everything) until DEC-04 (D5).
- **Hindi text is unreviewed** until OW-13.
- **Not re-walked on the merge head:** receipt print, light theme, Hindi and the refusal journeys. They were proven on a device earlier.
- **The sync-centre screen for the durable log is owned by SC-1,** which gained a box for it.
- **Follow-up backend fix is merged (`0c72648`).** Imported members and other derived ids now get valid UUIDs. Stable error hints: `duplicate_reference` and `stale_revision`. Migration `20261212090600` is applied on the shared local stack (34 migrations in total). Members imported before the fix keep their old ids. This is test data only. Nothing is in production yet.
- **Expired exports are not cleaned up automatically yet.** A background cleanup job (`gym_retention_sweep_v1`, hourly, service role) exists in the database, but nothing calls it. It needs a scheduled caller from the worker work (G16.api or G19 owners). Until then, expired export files are removed only when someone runs the retention job by hand. Also watch for `gymsFailed > 0` in its results.
- **H1 is not yet enforced.** A linked member can read the staff-only notes and tags on their own gym record (`register_read`). G17.api has merged, but no goal's Done-when, and not the MS-6 gate (`status.mjs gate MS-6`), requires a fix. Suggestion: add an explicit Done-when box to G18.api and G18.app that a linked member cannot read notes, tags or external_id. Approve by telling a session "approve H1 box". An agent session then makes the `GOALS.md` edit. Your time: about 30 seconds.
- **The gym workspace screens O-01 and O-01b were not compared with Figma.** The agent that checked had no Figma connector. Left to QA-3 or G17.app. Nothing for you to do now.
- **Cold-start deep links to a deeper gym screen** (for example `/gym/<id>/members`) land on the gym's Today screen on a device. G17.app has been asked to fix it or decide on it. Nothing for you to do now.
- **The gym app has only run on an Android emulator so far, never on a physical phone.** G17.app's merged code was walked on an emulator release build (offline payment, 150-row file import). MS-6's release-build capture must still include a cold-start staff link. Nothing for you to do now.
- **Food catalogue follow-ups from SC-4** are recorded in the SC-4 handoff for a later member-app goal. They are: Today totals count deleted meals and show 0 protein for an unlogged day; sign-out should clear the local cache and food drafts; meal categories are device-only; server errors are not translated; plural and Hindi word order in food strings. Nothing for you to do.
- **Food catalogue is empty** on the test stack until G14.data (D9).
- **Android build script** (`docs/evidence/MS-2/build-apks.sh`) rewrites `apps/mobile/package.json`. Agents have been told to restore it. If you ever see `apps/mobile/package.json` modified in `git status`, run `git checkout -- apps/mobile/package.json`.
- **Shared test data is clean.** One agent's disposable test accounts and gyms on the shared local database stack were removed, and a read-back shows 0 left. The backend suites use a cleanup helper that sets the ledger retention period to 0 inside one transaction and restores it before commit. The retention period on the shared stack was checked read-only and is unchanged (NULL means keep everything, until you decide DEC-04).
- **Possible stray test user on the shared local stack.** An earlier test session may have created one auth user (port 55321). The reporting agent did not verify it. If you want to check: in the local Supabase dashboard, look for an email starting `probe-` and ending `@example.invalid`, and delete it if found. Nothing depends on this.
- **Harness worktrees under `.claude/worktrees/` (clean up after the session).** Unlock first with `git worktree unlock <path>`, then `git worktree remove <path>`. Remove a worktree only once its branch is merged or you no longer need it.
  - Keep `agent-a2018a807750be514`. It holds the PL-1 branch. Do not delete it until you have pushed the branch.
  - The MB-3, SC-5, SC-5-fix1 and SC-4 branches are merged. Their worktrees (`agent-a64b6f4743c63a535`, `agent-a0ccad99718412f39`, `agent-a5bd5d31f8122bcbe`, `agent-add1680f43462dc52`) are locked and can go once you have checked nothing is open in them (not checked). The G17.app worktree and branch are already removed.
  - The others (for example `agent-a7b052bd58a5ddb3a`, `agent-add1680f43462dc52`, `agent-a6e0aab2c4171c732`, and anything else listed by `git worktree list`) can go once their branch is merged or not needed.
- **Unmerged branch (keep until you decide):** `plan/pl-1-backend-diff`. The MB-3 (`plan/mb-3-durable-outbox`), SC-5 (`plan/sc-5-auth-onboarding`) and G17.app (`plan/g17-app-owner-screens`) branches are merged to `main`.
- **NF-02** (speed on a hosted run) stays open for G23.

## 7 · Where the run stands and what happens next

- **The orchestrator stopped here,** by your instruction: "complete these goals, but do not start any other goals". Nothing else was started. MB-4, QA-11 and MB-3.perf were **not started**.
- **Done 25 of 116. Running 1: PL-1,** which waits for your push. **Ready 12. Blocked 78.**
- **Ready and waiting on you (10):** OW-3, MB-3.perf, OW-5, G14.data, OW-4, DS-6, OW-13, OW-8, OW-9, G17.app.timed. The G17.app.timed card needs the procedure refresh first.
- **Ready for agents (2), not started:** MB-4 and QA-11.
- **If you say go,** the next agent work is MB-4 and QA-11, plus any of the new goals you approve: D15 (offline start beyond one hour), D16 (owner id on the gym command) and D19 (gym staff skip member onboarding). The orchestrator writes those cards first. The procedure refresh for G17.app.timed is a small docs task, also not done.
- **To resume:** open a new session and say: `continue the master plan; approvals: <list>`. For example: `continue the master plan; approvals: D15, D16, D18 option A, D19`. The orchestrator picks up from `node scripts/plan/status.mjs summary`.
- **Quickest order:** PL-1 push (about 40 min, estimate), the decisions (about 10 minutes), then the phone run for MB-3.perf (about 30 minutes of your time). Then OW-3, OW-4, OW-5 and OW-9 in one afternoon.
- The run pauses at the five-hour usage limit and resumes after the reset. It does not ask questions while paused.

---

**Note on this update.** Written on 6 December 2026, after the merges of SC-5, MB-3, G17.app and SC-5-fix1. Main is at the G17.app tracker commit (`4ef5ccd`); the G17.app code merge is `338f3e9`. No owner packs were saved in this update. Everything the owner needs is in this inbox instead.
