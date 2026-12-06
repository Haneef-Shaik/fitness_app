# Owner inbox · 6 December 2026 (evening)

Plain-language list of what needs you. Board state: **Done 22 of 114**, read from `docs/plan/status.json` (the shell summary could not run in this session). Expected: PL-1 running (waits for your push); MB-3, SC-5 and G17.app on hold (each waits for one line from you).

**Draft status.** This inbox and its packs are DRAFT, for you to review. They are not legal or financial advice.

## 1 · Do these first (about 4 hours of your time, plus waiting)

1. **PL-1: push the CI branch and turn on branch protection.** About 40 min (estimate). Blocks MS-0 and PL-2, the staging gate. Steps are in the PL-1 card, section 2.
2. **OW-3: open the platform accounts.** About 2 to 3 hours (estimate). Blocks PL-2 and OW-6. Decide the region first (D1). Steps: OW-3 card, section 2.
3. **OW-4: store accounts and signing keys.** About 1 to 2 hours (estimate), plus store checks that can take days. Blocks OW-7, PL-7 and PL-8. Steps: OW-4 card, section 2.
4. **OW-5: start the SMS and WhatsApp registrations.** About 1 to 2 hours to start (estimate). Then weeks of waiting: the archived plan gives 1 to 2 weeks for DLT and 1 to 3 weeks for Meta. Blocks G13 and OW-11. Steps: OW-5 card, section 2.
5. **OW-9: book counsel and start field work.** About 1 hour to book (estimate). Counsel can take 2 to 4 weeks to start (archived plan). Blocks OW-10, then OW-11 and G23 (the gym pilot).

**Three one-line approvals (about 30 seconds each, each has a recommended default):** MB-3 split (b), SC-5 box 4 option 1, G17.app split. You can give all three in one message. Details: D13 and D14 in section 3, and section 4.

**Parallel on one afternoon.** Items 2, 3, 4 and 5 are separate sign-ups with no dependency on each other. Do PL-1 first (it is one push and one pull request). Do the decisions in section 3 (about 45 min, estimate) before item 2, because D1 sets the region.

**Also waiting for you, smaller:** OW-8 (recruit 12 to 20 beta testers, about 2 to 3 hours, estimate), OW-13 (read the exercise texts, time not estimated), DS-6 (approve the icon direction and the name), G14.data (choose how the food records are made).

## 2 · Owner items, the cards

Direct downstream counts below come from the "Needs" lines in `GOALS.md`. Chain counts (everything waiting behind an item) need `status.mjs show <ID>`, which this session could not run.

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

## 3 · Decisions (one sitting, about 45 minutes, estimate)

Each line is the question, the default, and the consequence in brief. The short list:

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
| D13 | SC-5 box 4: the Light-mode check for sign-in and onboarding screens (blocks SC-5, and QA-3 with MB-3) | Option 1: accept Dark-only Figma partners |
| D14 | G17.app box 1: who runs the 150-member timed setup, or split it off (blocks G17.app) | Option 2: split it off as G17.app.timed, so G17.app can merge now |

Answer by telling a session, for example: "decisions: all defaults". The session records them in the tracker.

### D13 · SC-5 box 4 (one-line approval, about 30 seconds)

**Background.** The Figma file "FitLog — Momentum" has a Dark frame for every sign-in and onboarding screen, but no Light frame for any of them. The agents are not allowed to edit your Figma file. Boxes 1 to 3 of SC-5 already pass. Only box 4 waits on this.

- **Option 1 (recommended default): accept Dark-only Figma partners.** Each evidence sheet already shows Figma Dark, then build Dark, then build Light. SC-4 was accepted in this same form. You: about 1 minute (estimate). Agent time: about 30 minutes (estimate) to change two sentences of wording, re-verify and merge. Result: SC-5 can close.
- **Option 2: you export the Light frames yourself.** In Figma, apply the Light variable mode to a copy of each sign-in and onboarding frame, export each as PNG, and save it as `docs/evidence/SC-5/figma/<code>-light.png`. You: about 1 to 2 hours (estimate). Result: box 4 passes as written, with no wording change.
- **Option 3: let an agent edit a scratch copy in your Figma account.** Result: the agent gets write access to your Figma file. Not recommended.

**How to answer:** tell the next session "approve SC-5 box 4 option 1" (or "option 2" or "option 3").
**What it unblocks:** SC-5 Done, and QA-3 (together with MB-3).

### D14 · G17.app box 1 (one-line approval, about 30 seconds, recommended: option 2)

**Background.** G17.app (owner, manager and front-desk screens) is built on branch `plan/g17-app-owner-screens` (head `3faa999`). The branch contains current `main`. It is verified but not merged. So the Android app on `main` does not yet have the owner screens.

- **Boxes 2 to 4 passed independent verification twice.** Offline payment and the one-receipt journey on an emulator; roster 24-hour and 72-hour rules; all screens in English and Hindi, in both themes; receipt share and print preview on an emulator. `pnpm check`: 2,553 tests. Native export is green.
- **Box 1 is a timed run.** A person who did not build the app imports and configures 150 members within 90 minutes.

- **Option 1: run the timed setup yourself, or have a friend do it.** Follow `docs/evidence/G17.app/timed-setup-procedure.md` on branch `plan/g17-app-owner-screens`, on the Mac's Android emulator. The 150-row sample is `sample-150-members.csv`. Write the times on the blank timing sheet, then record the result in `docs/evidence/G17.app/timed-setup-record.md`. The emulator could not paste 150 rows. Try pasting in Android Studio's emulator window first. If that fails, use `type-csv.sh`, which adds about 23 minutes of slow typing (estimate). Budget about 2 hours in total (estimate). The person must not be the builder. A real-phone route is written up but not tested. Then an agent session verifies and merges (30 to 60 minutes, estimate). Result: G17.app Done on all four boxes, and the owner screens reach `main`.
- **Option 2 (recommended default): split box 1 into a new card, `G17.app.timed`.** Lane You, needs G17.app. The goals that need G17.app's timing move to need `G17.app.timed`. Result: G17.app can merge now on boxes 2 to 4. Goals that only need the screens can start. Goals that need the timing result wait for `G17.app.timed`. Why this is the default: everything downstream (G18.app, G20.app, G23, G28) waits on G17.app being Done. Cost to you: about 30 seconds.

**How to answer:** tell the next session "approve G17.app split" (for option 1, tell the session once the timing record is written).
**Suggested app improvement (not built):** the import screen only takes pasted text. A file picker or share-sheet import would make the 150-member run much faster. It is a later improvement, not needed for the decision.

## 4 · Escalations (triage handed to you)

Three goals each wait on one line from you (about 30 seconds each). Recommended defaults are set, so "go" works.

**After any of the three approvals,** an agent session needs about 30 to 60 minutes (estimate) to re-verify and merge. You can give all three approvals in one message.

### SC-5 · Sign-in and onboarding · ON HOLD (box 4 only)
- **What passed:** boxes 1 to 3, independently verified. 74 journey checks passed and 0 failed, on a release APK built from the final merged head. `pnpm check` is green (119 suites, 2384 tests). The native export is green.
- **What is blocked:** box 4 only. It asks that the screens in both themes sit beside their Figma frames in `docs/evidence/SC-5/`. No Light Figma frame exists for any sign-in or onboarding screen.
- **Options:** D13 in section 3 (option 1, option 2, option 3).
- **Recommendation:** option 1.
- **How you approve:** tell the next session "approve SC-5 box 4 option 1".
- **Branch:** `plan/sc-5-auth-onboarding` (head `42bb0c6`) is kept, not merged. It contains current `main`.
- **What it unblocks:** SC-5 Done, and QA-3 (together with MB-3).

### MB-3 · Durable offline log · ON HOLD
- **What is blocked:** box 4 (a speed test on a reference Android phone, about Rs 8,000 to 10,000, a figure from the plan). Boxes 1 to 3 are built on branch `plan/mb-3-durable-outbox` (head `eabc583`). Until MB-3 is Done, MB-4 and the member chain behind it wait.
- **Needs:** one-line approval (about 30 seconds). Recommended: option (b).
- **Option (a): run the test yourself.** About one hour (estimate), with the phone. Steps are in the procedure on the branch (`docs/evidence/MB-3/commit-p95-procedure.md`). MB-3 then closes as one goal.
- **Option (b): split (recommended by triage).** MB-3 closes on boxes 1 to 3. Box 4 becomes a new card, MB-3.perf, which you do yourself. MB-4 and the member chain unblock now. The speed proof still has to pass before the member core is verified (QA-3), so it still gates the store launch.
- **How you approve (b):** the orchestrator cannot split a goal itself, because the split edits `GOALS.md`. Tell the next session "approve MB-3 split (b)". Editing `GOALS.md` by hand is possible, but the build refuses a card without a contract, so use the session. The new card would be: heading "MB-3.perf · Durable commit p95 on the reference Android device", lane You, size S, milestone M3, needs MB-3, with the one box about p95 under 100 ms on the reference phone. QA-3's Needs line would also list MB-3.perf.
- **Default if you say "go":** (b).

### G17.app · Owner, manager and front-desk screens · ON HOLD (box 1 only)
- **What passed:** boxes 2 to 4, verified twice (details in D14).
- **What is blocked:** box 1, the timed 150-member setup by a person who did not build the app.
- **Options:** D14 in section 3. Option 1: run the timed setup yourself (about 2 hours, estimate). Option 2: split box 1 into `G17.app.timed` so G17.app can merge now.
- **Recommendation:** option 2.
- **How you approve:** tell the next session "approve G17.app split".
- **Branch:** `plan/g17-app-owner-screens` (head `3faa999`) is kept, not merged. The Android app on `main` does not have the owner screens until it merges.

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

- **G17.app timed setup needs a person.** Decide it in D14 (section 3). Nothing to do until you choose.
- **Follow-up backend fix is merged (`0c72648`).** Imported members and other derived ids now get valid UUIDs. Stable error hints: `duplicate_reference` and `stale_revision`. Migration `20261212090600` is applied on the shared local stack (34 migrations in total). Members imported before the fix keep their old ids. This is test data only. Nothing is in production yet.
- **Expired exports are not cleaned up automatically yet.** A background cleanup job (`gym_retention_sweep_v1`, hourly, service role) exists in the database, but nothing calls it. It needs a scheduled caller from the worker work (G16.api or G19 owners). Until then, expired export files are removed only when someone runs the retention job by hand. Also watch for `gymsFailed > 0` in its results.
- **H1 is not yet enforced.** A linked member can read the staff-only notes and tags on their own gym record (`register_read`). G17.api has merged, but no goal's Done-when, and not the MS-6 gate (`status.mjs gate MS-6`), requires a fix. Suggestion: add an explicit Done-when box to G18.api and G18.app that a linked member cannot read notes, tags or external_id. Approve by telling a session "approve H1 box". An agent session then makes the `GOALS.md` edit. Your time: about 30 seconds.
- **The gym workspace screens O-01 and O-01b were not compared with Figma.** The agent that checked had no Figma connector. Left to QA-3 or G17.app. Nothing for you to do now.
- **Cold-start deep links to a deeper gym screen** (for example `/gym/<id>/members`) land on the gym's Today screen on a device. G17.app has been asked to fix it or decide on it. Nothing for you to do now.
- **No device run exists yet for the gym app on the latest `main`.** MS-6's release-build capture must include a cold-start staff link. Nothing for you to do now.
- **Food catalogue follow-ups from SC-4** are recorded in the SC-4 handoff for a later member-app goal. They are: Today totals count deleted meals and show 0 protein for an unlogged day; sign-out should clear the local cache and food drafts; meal categories are device-only; server errors are not translated; plural and Hindi word order in food strings. Nothing for you to do.
- **Food catalogue is empty** on the test stack until G14.data (D9).
- **Android build script** (`docs/evidence/MS-2/build-apks.sh`) rewrites `apps/mobile/package.json`. Agents have been told to restore it. If you ever see `apps/mobile/package.json` modified in `git status`, run `git checkout -- apps/mobile/package.json`.
- **Shared test data is clean.** One agent's disposable test accounts and gyms on the shared local database stack were removed, and a read-back shows 0 left. The backend suites use a cleanup helper that sets the ledger retention period to 0 inside one transaction and restores it before commit. The retention period on the shared stack was checked read-only and is unchanged (NULL means keep everything, until you decide DEC-04).
- **Possible stray test user on the shared local stack.** An earlier test session may have created one auth user (port 55321). The reporting agent did not verify it. If you want to check: in the local Supabase dashboard, look for an email starting `probe-` and ending `@example.invalid`, and delete it if found. Nothing depends on this.
- **Harness worktrees under `.claude/worktrees/` (clean up after the session).** Unlock first with `git worktree unlock <path>`, then `git worktree remove <path>`. Remove a worktree only once its branch is merged or you no longer need it. Some worktrees are still needed:
  - Keep `agent-a2018a807750be514`. It holds the PL-1 branch. Do not delete it until you have pushed the branch.
  - Keep the worktrees for the unmerged MB-3 (`agent-a64b6f4743c63a535`), SC-5 (`agent-a0ccad99718412f39`) and G17.app (`agent-a2dd0d434d6147ccc`) branches.
  - The others (for example `agent-a7b052bd58a5ddb3a`, `agent-add1680f43462dc52`, `agent-a6e0aab2c4171c732`, and anything else listed by `git worktree list`) can go once their branch is merged or not needed.
- **Unmerged branches (keep until you decide):** `plan/mb-3-durable-outbox` (eabc583), `plan/sc-5-auth-onboarding` (42bb0c6), `plan/g17-app-owner-screens` (3faa999), `plan/pl-1-backend-diff`.
- **NF-02** (speed on a hosted run) stays open for G23.

## 7 · Where the run stands and what happens next

- **No agent-doable work is left on the board.** Every Ready goal is yours: OW-3, OW-4, OW-5, OW-8, OW-9, OW-13, DS-6 and G14.data. PL-1 is running and waits for your push. Three held goals each wait for one line: MB-3 split (section 4), SC-5 box 4 (D13) and G17.app split (D14). Everything else is blocked behind those.
- **To resume:** open a new session and say: `continue the master plan; approvals: <list>`. For example: `continue the master plan; approvals: MB-3 split (b), SC-5 box 4 option 1, G17.app split`. The orchestrator picks up from `node scripts/plan/status.mjs summary`.
- **Quickest order:** PL-1 push (about 40 min, estimate) and the three approvals (about 2 minutes together), then OW-3, OW-4, OW-5 and OW-9 in one afternoon.
- The run pauses at the five-hour usage limit and resumes after the reset. It does not ask questions while paused.

---

**Note on this update.** Written on the evening of 6 December. The board count of 22 Done was read from `docs/plan/status.json`. Main is at `0c72648`. Separate owner-pack files (`docs/plan/owner-packs/`) were not saved in this update. Everything the owner needs is in this inbox instead.
