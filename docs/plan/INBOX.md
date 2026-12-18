# Owner inbox · 12 December 2026, evening

This is the plain-language list of what needs you. **Board state: Done 30 of 121** (five cards were added today: SC-1.perf, MB-3.fast, MB-3.merge, SC-1.review and SC-3.exif). Running 2: PL-1 (claimed, waits for your push) and G14.data (an implementer is running). On hold 1: QA-11 (waits for PL-1). Ready 12. Blocked 76. These counts come from `node scripts/plan/status.mjs summary` run after the 12 December decisions were applied. `pnpm check` on main was green before today's edits (197 suites, 3,836 tests). **Agents can start now:** SC-1 (narrowed attempt), MB-3.fast, MB-3.merge and SC-3.exif. DS-6 still waits on D10. The other Ready goals are yours: OW-3, OW-4, OW-5, OW-8, OW-9, OW-13 and G17.app.timed (its procedure refresh comes first). MB-3.perf is Blocked until MB-3.fast and QA-11 are Done.

**Draft status.** This inbox and its packs are DRAFT, for you to review. They are not legal or financial advice.

## 0 · Top summary: what unblocks the most, in order

Done since the morning: **MB-6** (body, photos, goals), **MB-7** (export, erasure, inbox, reminders), **SC-3** (Today, progress, body screens) and **SC-6** (settings, privacy and account; merged at 5ea9ed01) are Done and merged. SC-6 moved one blocked goal closer: **QA-3** (member core check) lists SC-6 in its Needs and now has it. QA-3 still waits on SC-1, SC-2, SC-4, SC-7, AP-1, AP-2, QA-11, MB-3.perf, SC-1.perf and SC-1.review. No other goal lists SC-6 in its Needs line.

Do these in this order. Each one frees work that is waiting now.

1. **PL-1 push (about 40 min).** Frees MS-0 and PL-2, and QA-11 box 2 (the hosted journeys run).
2. **OW-3, OW-4, OW-5 and OW-9.** Separate sign-ups, one afternoon. They free PL-2, PL-7, PL-8, G13, OW-10, OW-11 and the gym pilot.
3. **D10 (decision, one line).** Without it DS-6 cannot start. It has a recommended default, so "go" works. D15 to D19 are also still open (section 3).

**Idle only because they wait on you:** the Platform lane (MS-0, PL-2) and QA-11 attempt 2 (PL-1); the store and release lane (PL-7, PL-8, OW-7 behind OW-4 and DS-6); G13 and OW-11 (OW-5); the gym pilot chain (OW-9 then OW-10); DS-6 (D10). Running now: PL-1 (waits for your push) and G14.data. This list is built from the "Needs" lines in `GOALS.md`, not from `ready`, so treat it as a close guess.

## 1 · Do these first (estimates in each card, plus waiting)

1. **PL-1: push the CI branch and turn on branch protection.** About 40 min (estimate). Blocks MS-0 and PL-2 (the staging gate). Steps: PL-1 card, section 2.
2. **OW-3: open the platform accounts.** About 2 to 3 hours (estimate). Blocks PL-2 and OW-6. Decide the region first (D1). Steps: OW-3 card, section 2.
3. **OW-4: store accounts and signing keys.** About 1 to 2 hours (estimate), plus store checks that can take days. Blocks OW-7, PL-7 and PL-8. Steps: OW-4 card, section 2.
4. **OW-5: start the SMS and WhatsApp registrations.** About 1 to 2 hours to start (estimate). Then weeks of waiting: the archived plan gives 1 to 2 weeks for DLT and 1 to 3 weeks for Meta. Blocks G13 and OW-11. Steps: OW-5 card, section 2.
5. **OW-9: book counsel and start field work.** About 1 hour to book (estimate). Counsel can take 2 to 4 weeks to start (archived plan). Blocks OW-10, then OW-11 and G23 (the gym pilot).
6. **G17.app.timed: a person who did not build FitLog sets up 150 members from a file.** About 2 to 3 hours for a session (procedure estimate). Needs a physical phone. The procedure must be refreshed first (see the card). Blocks G23 (1 direct). Steps: G17.app.timed card, section 2.

**Changed this cycle: MB-3.perf is now Blocked.** You approved the SC-1 split (D22). MB-3.perf now needs MB-3.fast (a store speed fix, aim 50 ms or less) and QA-11 first. SC-1 measured the store's save step at 111.8 ms (p95) on your OnePlus CPH2381. Details: MB-3.perf card, section 2.

**Open decisions, one line each.** D10 and D15 to D19 are in section 3. Each has a recommended default, so "go" works. D9, D20, D21, D22 and D23 were answered on 12 December (section 3, "Answered").

**Parallel on one afternoon.** Items 3, 4, 5 and 6 are separate sign-ups with no dependency on each other. Do PL-1 first (one push and one pull request). Do the decisions in section 3 (about 10 minutes for D15 to D19, plus D1 to D12 as before) before item 3, because D1 sets the region.

**Also waiting for you, smaller:** OW-8 (recruit 12 to 20 beta testers, about 2 to 3 hours, estimate), OW-13 (read the exercise texts, time not estimated), DS-6 (approve the icon direction and the name: D10). D10 is still open, and no agent can start DS-6 until you answer it. The recommended default is "FitLog" if the trademark search is clear, so "go" works. G14.data is no longer waiting on you: D9 was answered and an implementer is running.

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

### QA-11 · Journey and fault suite · On hold after a verifier fail (attempt 1) · needs PL-1
Three of four boxes are now settled (the Maestro journeys on a release APK, a deliberately broken journey fails the suite, and the reference phone is named). One waits on you. Detail: `docs/plan/runs/QA-11/verdict-attempt1.md`.
- **Box 2, a hosted run of the journeys.** In plain words: the journeys workflow is only a draft file. It cannot run on GitHub until PL-1 is done (your push and branch protection, and a green hosted CI run: another agent is fixing a CI lint failure under PL-1). After that S1 moves `scripts/journeys/ci/journeys.yml` into `.github/workflows/` and admits it in `scripts/ci/workflow-guard.mjs`, then an agent runs it once and links the result. You do nothing here except finish PL-1.
- **Box 3, name the reference phone. Answered 12 December (D20).** You named the OnePlus CPH2381. `docs/evidence/devices.md` now lists it (adb serial `f24d6dbc`). The phone was not connected when it was written, so the Android version and build facts say "to be read". QA-11 fills them in and adds the network profile.
- **What to do:** 1. Do PL-1 (card above), and push again after the CI fix (section 6). 2. Tell a session "resume QA-11 as attempt 2".
- **Done when:** the board marks QA-11 Done after attempt 2. You do not tick it.
- **Default if you say "go":** QA-11 attempt 2 once PL-1 is merged.
- **Also:** the phone has no completed run yet. Play Protect asks a person to confirm an install. When a session asks, you tap "Install" on the phone.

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

### MB-3.perf · Durable commit p95 on the reference Android phone · waits: 1 direct (QA-3) · **Blocked: wait for MB-3.fast and QA-11**
- **Why wait (12 December).** SC-1 measured the store's save step at p95 111.8 ms on your OnePlus CPH2381 (Android 14, release build). The bar is under 100 ms. A run now would very likely fail and cost you a phone session. You approved D22, so MB-3.perf now needs MB-3.fast (an agent speeds up the store first; its aim is 50 ms or less) and QA-11. The board shows it Blocked until both are Done.
- **Needs a physical phone.** The emulator run is only a rehearsal and does not count. The reference phone is the OnePlus CPH2381 (D20, 12 December), listed in `docs/evidence/devices.md`.
- **The bar:** a logged set is durable in under 100 ms at p95, over at least 200 commits in 20 sessions, on a release build on the reference phone.
- **What to do, once MB-3.fast is done** (full text: `docs/evidence/MB-3/commit-p95-procedure.md`, "Owner steps on the reference device"):
  1. Phone: turn on Developer options and USB debugging. Plug it in. In Terminal run `adb devices` and note the serial.
  2. Build the benchmark APK. Run the commands in procedure step 1. Two rules: the `sed` line must change the application id to `com.fitlog.app.bench`, and `git checkout package.json` must run after the prebuild. Do not commit the `android/` folder.
  3. Install it. Run the commands in procedure step 2 (uninstall `com.fitlog.app.bench` first, then install the APK). Keep the phone ready for the test: battery saver off, screen on, plugged in or above 50 percent, no other app open.
  4. Run the measurement (about 5 minutes): `node scripts/perf/commit-p95.mjs --serial <serial> --package com.fitlog.app.bench --apk apps/mobile/android/app/build/outputs/apk/release/app-release.apk --reference-device "<make and model>" --out docs/evidence/MB-3/commit-p95-reference-device.md`.
  5. Repeat steps 3 and 4 twice more. Save the files as `docs/evidence/MB-3/commit-p95-reference-device-run2.md` and `...-run3.md`.
  6. Open the first file. It must say **Meets the bar on the reference device**. Keep the worst of the three runs as the result.
  7. Remove the test app: `adb -s <serial> uninstall com.fitlog.app.bench`. Never uninstall `com.fitlog.app` on a phone you use: its unsynced work is only on the phone.
- **Done when:** `docs/evidence/MB-3/commit-p95-reference-device.md` says **Meets the bar on the reference device**. Then `node scripts/plan/status.mjs set MB-3.perf done --who You`.
- **If the result is 100 ms or more:** do not change the bar or the sample. Tell a session. The fix is agent work.
- **Default if you say "go":** wait for MB-3.fast. Then test on the CPH2381.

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
- **Note:** the old instruction files named in earlier plans were removed in the reset. Use the paths above. The new logger copy from SC-1 (English and Hindi, `lib/i18n/logger-copy.ts`) is also unreviewed.

### DS-6 · App icon, splash and store art · waits: 2 direct (PL-7, PL-8)
- **What to do:** approve the icon direction (Momentum, volt lime, as chosen in OW-1). Decide the final name (D10). Run the trademark search yourself; a lawyer should confirm before the stores see the name.
- **Done when:** your approval of the assets is recorded, and the name's trademark clearance is recorded on the DEC-01 row. Then the agent records the result.
- **Default if you say "go":** the name "FitLog" if the search is clear. The search takes one to two weeks (estimate).

### G14.data · Indian foods and Hinglish search · waits: 1 direct (MS-4) · **no action for you: D9 answered, an implementer is running**
- **What was decided (D9, 12 December):** Open Food Facts (ODbL) and USDA FoodData Central (public domain) are the sources, each in its own table with its own source, licence and version on every record. FitLog credits Open Food Facts on K-10 and bundles no OFF photos. Missing values stay missing. At least 500 reviewed records. One licence record per source in `docs/evidence/G14.data/`. IFCT 2017 is not used until you get ICMR's permission. No paid provider.
- **Done when:** at least 500 reviewed records carry a source and licence, and the acquisition record is in `docs/evidence/G14.data/`. If the fixtures cannot pass without IFCT 2017, the implementer reports back before changing the goal.

## 3 · Decisions

One sitting. The table holds the older decisions (D1 to D12, unchanged). D10 and D15 to D19 are still open. D9, D20, D21, D22 and D23 were answered on 12 December and are listed under "Answered" at the end of this section. Each open one is below the table.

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
| D9 | Answered 12 Dec: Open Food Facts and USDA FoodData Central (G14.data) | Answered |
| D10 | Final name and icon approval (DEC-01, DS-6) | "FitLog" if the trademark search is clear |
| D11 | Crash-report region (Sentry) | US |
| D12 | Sign-up email sender | Resend |
| D15 | Offline start beyond one hour | Approve (new goal) |
| D16 | Owner id on the gym command | Approve (new goal) |
| D17 | A taken-back admission outranks the cache | Option A |
| D18 | "Paste CSV text instead" button | Option A, keep it |
| D19 | Gym staff skip member onboarding | Approve (new goal) |
| D20 | Answered 12 Dec: Reference phone (SC-1, QA-11, QA-3) | Answered |
| D21 | Answered 12 Dec: Reword SC-1 boxes 3, 4 and 5 | Answered |
| D22 | Answered 12 Dec: Approve the four new cards and two Needs edits | Answered |
| D23 | Answered 12 Dec: Install `expo-image-manipulator` for photo orientation (SC-3, CR-H4) | Answered |

Answer by telling a session, for example: "decisions: all defaults". The session records them in the tracker.

### D15 · Offline start beyond one hour (new goal, data lane)

**Background.** An admitted member account opens offline on a cold start only within about one hour of its last sign-in refresh (the access token lasts 3600 seconds). A member who last opened the app yesterday and has no signal at the gym gets the welcome screen after about 25 seconds. The fix is in `MemberProvider.tsx`: keep the stored session when the refresh fails because of the network. An independent verifier checked it in node. It is not yet tested on a phone.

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

### Answered

- **D24 · Sign-in methods (answered 16 December 2026).** Email and phone sign-in, each by password or by a one-time code, the member chooses. Until SMS is approved, phone codes work only for fixed test numbers with a code that never changes, so the owner can always sign in; Supabase allows no fixed email code, so email codes come from its built-in sender. Supabase is the only identity provider for now. PRD §5.1 is amended. New card **G13.test** (S2, L, Ready now); G13 keeps the real SMS delivery and now needs G13.test.
- **D25 · Defer accounts until the app is built (answered 16 December 2026).** Deferred: WhatsApp and SMS (OW-5, On hold), Play Store and App Store (OW-4, On hold), and the domain, email sender, AI key and Google sign-in (moved from OW-3 to the new card **OW-3.later**, which PL-3 and AI-1 now need). OW-3 is narrowed to Supabase staging and production, Expo/EAS and Sentry, so PL-2 no longer waits for the deferred accounts.

- **D9 · Food records (answered 12 December 2026).** Approved: Open Food Facts (ODbL) and USDA FoodData Central (public domain) as the G14.data sources, each in its own table with its own source, licence and version per record. Credit Open Food Facts on K-10. No bundled OFF photos. Missing values stay missing. At least 500 reviewed records. A licence record per source in `docs/evidence/G14.data/`. IFCT 2017 is not used until you get ICMR's permission (if the fixtures cannot pass without it, the implementer reports back before changing the goal). No paid provider. G14.data is claimed and an implementer is running.
- **D20 · Reference phone (answered 12 December 2026).** You named the OnePlus CPH2381. It is recorded in `docs/evidence/devices.md` (adb serial `f24d6dbc`; OS facts "to be read" because the phone was not connected). MB-3.fast, MB-3.perf and SC-1.perf measure on it. Your answer did not say whether a separate low-end phone (PRD §23.1: 4 GB RAM, Android 12 class) is still wanted before QA-3, so none is required for now. Say so if you want one (option A), or confirm the CPH2381 alone (option B, which needs the DEC-12 row in the PRD to record the change).
- **D21 · SC-1 boxes (answered 12 December 2026).** Approved. Box 3 (tap speed) moved to SC-1.perf. Box 4 now says Keep server, and Keep mine wherever the MB-3 review API can honour it. Box 5 uses the Light-token check you accepted for SC-5, so that acceptance now covers SC-1 too.
- **D22 · New cards (answered 12 December 2026).** Approved: SC-1.perf (S3, S), MB-3.fast (S8, M), MB-3.merge (S8, M) and SC-1.review (S3, S). MB-3.perf now needs MB-3, MB-3.fast and QA-11. QA-3 now also needs SC-1.perf and SC-1.review. SC-1 was released from On hold for one narrowed attempt.
- **D23 · `expo-image-manipulator` (answered 12 December 2026).** Approved. A new small S4 card, SC-3.exif, installs it at the Expo SDK 57 version and fixes photo orientation (SC-3 finding CR-H4). MS-5 now needs SC-3.exif.

## 4 · Escalations

### QA-11 · Journey and fault suite · On hold (verifier fail, attempt 1)
- **What is blocked:** QA-11 attempt 2, and the hosted journeys run that QA-3 and later gates can use.
- **Why:** box 2 needs PL-1 done (a green hosted CI run, then S1 moves the journeys workflow into `.github/workflows/` and admits it in `scripts/ci/workflow-guard.mjs`). Box 3 is unblocked: you named the CPH2381 (D20). Not a code fault. Full card in section 2.
- **Recommendation:** PL-1 first (push again after the CI fix, section 6), then resume QA-11.

The holds from 6 December (SC-5, MB-3 and G17.app) are answered and merged. Nothing has run on a physical phone except SC-1's speed run on the CPH2381. iOS is untested.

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

- **SC-6 left these open (12 December).** Plain words, no action needed now. Source: `docs/plan/runs/SC-6/handoff.md`, "Review findings left open" and "Found for other goals".
  - **Export zip checksums do not verify.** The zip holds one text form of the data, but its manifest checksum covers another. A backend change is needed so the file call returns the exact text. Raise it as an **S8 request** (the handoff names S8).
  - **Sign-out and delete leave the encrypted database and its key on the phone.** `store.clear()` does not wait for the 15 second sync timer, so the two can race. The encrypted file and its key stay on the phone. This is **S8's file** (`member-store.ts`). The handoff asks that `store.forget()` stop sync, delete the file and key, and run when the account is marked pending deletion. The screen does report a failed clean-up. Worth raising before any member release.
  - **The AI-permission screen (K-08) is read-only.** No call exists to record or withdraw AI consent, so the screen cannot change it. The handoff says **S6 / S8** need to add one (plus an AI notice version). It is left undone because AI-3 and G15.api are Blocked. Nothing to do until then.
  - **The appearance screen (QA-1's screen) shows a theme-storage failure with no support reference.** PRD 19.3 asks for one. The handoff files it under **QA-1 / DS**. It is a small fix.
  - **Accessibility checks ran on an Android 14 emulator, not your phone.** Gesture-driven TalkBack (swipe navigation) is deferred to **QA-3**, which runs on a release build.
  - **Smaller, also in the handoff:** support contact (K-10) does not exist because the channel is not decided (PL-9 or you, see the MB-7 note below); email and phone change and provider linking are not built; the logger does not yet read the new training preferences (SC-1 / S4); some SC-6 settings rows were dropped because no backend exists for them (meal reminders, week start, warm-ups and others).
  - **Decision already taken by SC-6, for the log:** language and time zone moved from edit profile to the units and language screen, as in Figma.
- **Hosted CI failed on your first push (12 December).** You pushed to GitHub and the hosted backend CI failed at the SQL lint step: a real bug in `private.gym_retention_run`, plus some warnings. An agent is fixing it under PL-1. **You must push again afterwards.** `origin/main` is 165 commits behind your local `main`. Nothing to decide now.
- **New 12 December evening:**
  - **MB-7 left support unbuilt.** The card's outcome says members can reach support, but no Done-when box covers it, so nothing was built. Routed to PL-9 or you: someone must decide the support channel and who staffs it. Default: leave for PL-9 and raise it when PL-9 starts.
  - **MB-6 storage cap can be exceeded a little.** A member near the 1 GiB cap can go over it by up to 10 x 5 MiB (50 MiB) by opening upload reservations and never finishing them. It is bounded and counted, and finalize rejects the extra. Closing the gap would stop near-full members from uploading small photos. **Default: leave as is for now.** Say "close MB-6 overrun" if you want it tightened.
  - **No Edge runtime on the shared stack.** The shared 55321 stack runs no Edge functions. `pnpm backend:test` needs `personal-image-url-v1` served temporarily; the integrators do this. Nothing for you.
  - **MB-6, MB-7 and SC-3 are merged, but their migrations may not be on the shared 55321 stack yet.** MB-7's four migrations (`20261215090000` to `20261215090300`) are applied by the integrator. Nothing for you.
  - **SC-3 minor open items:** a server error on load reads "You are offline" instead of "Couldn't refresh" (data lane); the Food, Recipes, food Analytics and Sync screens do not show "Last updated" yet (SC-4 and sync centre lanes). Nothing for you.

- **SC-1 found for other goals.** Recorded in the SC-1 handoff. Nothing for you to do.
  - uiautomator cannot read the logger screen while its clock ticks. QA-11 journeys need coordinates or another driver there.
  - `metro.config.js` does not include the benchmark switches in its build-cache key. A cached benchmark build could leak into a normal build made without a cache reset. A clean export has no benchmark code. A request goes to the Platform lane.
- **Import: a crafted file can hold the screen.** A file that stays inside every import limit can keep the import screen on "Reading the file" for about 30 to 67 seconds (measured on an emulator). You cannot cancel it. Honest files take about one second. There is no progress indicator yet.
- **Import: some names break the whole batch.** A name with a NUL character or a lone surrogate makes the server reject the whole import with a generic message. Right-to-left marks are accepted. The server change belongs to G17.api and is not made.
- **Sign-out does not clear the cached roster.** PRD 20.1.1, settings lane.
- **Cold start offline after an hour.** Decision D15.
- **A corrupt legacy cache row can make the member cache unopenable.** No recovery path yet. A goal is needed before MS-5 claims NF-07.
- **The member cache tests use an in-memory fake,** not real SQLite.
- **Retention stays NULL** (keep everything) until DEC-04 (D5).
- **Hindi text is unreviewed** until OW-13.
- **Not re-walked on the merge head:** receipt print, light theme, Hindi and the refusal journeys. They were proven on a device earlier.
- **Expired exports are not cleaned up automatically yet.** A background cleanup job (`gym_retention_sweep_v1`, hourly, service role) exists in the database, but nothing calls it. It needs a scheduled caller from the worker work (G16.api or G19 owners). Until then, expired export files are removed only when someone runs the retention job by hand. Also watch for `gymsFailed > 0` in its results.
- **H1 is not yet enforced.** A linked member can read the staff-only notes and tags on their own gym record (`register_read`). No goal's Done-when requires a fix, and neither does the MS-6 gate. Suggestion: add an explicit Done-when box to G18.api and G18.app that a linked member cannot read notes, tags or external_id. Approve by telling a session "approve H1 box". An agent session then makes the `GOALS.md` edit. Your time: about 30 seconds.
- **The gym workspace screens O-01 and O-01b were not compared with Figma.** Left to QA-3 or G17.app. Nothing for you to do now.
- **Cold-start deep links to a deeper gym screen** (for example `/gym/<id>/members`) land on the gym's Today screen on a device. G17.app has been asked to fix it or decide on it. Nothing for you to do now.
- **The gym app has only run on an Android emulator so far, never on a physical phone.** MS-6's release-build capture must still include a cold-start staff link. Nothing for you to do now.
- **Food catalogue follow-ups from SC-4** are recorded in the SC-4 handoff for a later member-app goal. Nothing for you to do.
- **Food catalogue is empty** on the test stack until G14.data is Done (D9 answered 12 December, an implementer is running).
- **Android build script** (`docs/evidence/MS-2/build-apks.sh`) rewrites `apps/mobile/package.json`. If you ever see `apps/mobile/package.json` modified in `git status`, run `git checkout -- apps/mobile/package.json`.
- **Shared test data is clean** as of 6 December (read-back showed 0 disposable accounts left).
- **Possible stray test user on the shared local stack.** An earlier test session may have created one auth user (port 55321). Not verified. If you want to check: in the local Supabase dashboard, look for an email starting `probe-` and ending `@example.invalid`, and delete it if found. Nothing depends on this.
- **Harness worktrees under `.claude/worktrees/` (clean up after the session).** Unlock first with `git worktree unlock <path>`, then `git worktree remove <path>`. Remove a worktree only once its branch is merged or you no longer need it.
  - **Keep** `agent-a2018a807750be514`. It holds the PL-1 branch. Do not delete it until you have pushed the branch.
  - **Keep** `agent-a3d496f096f79fcf5`. It holds the unmerged SC-1 branch `plan/sc-1-logger-loop`.
  - **Keep** QA-11's worktree `agent-ae25d2d1dd948f9e9` (branch `plan/qa-11-journey-suite`, unmerged, on hold). SC-6 is merged, so its worktree and the `fitlog-sc6` emulator image can go once you check nothing is open in them (not checked).
  - SC-3: do not commit from the old worktree `agent-a921650e59557d3bd`; its index looks like a revert. Remove it with `git worktree remove --force` once SC-3 is integrated (it is merged now; check first).
  - The MB-3, SC-5, SC-5-fix1 and SC-4 branches are merged. Their worktrees (`agent-a64b6f4743c63a535`, `agent-a0ccad99718412f39`, `agent-a5bd5d31f8122bcbe`, `agent-add1680f43462dc52`) can go once you have checked nothing is open in them (not checked).
  - Others listed by `git worktree list` can go once their branch is merged or not needed.
- **Unmerged branches (keep):** `plan/pl-1-backend-diff` (waits for your push), `plan/sc-1-logger-loop` (on hold), `plan/qa-11-journey-suite` (on hold).
- **Follow-up backend fix is merged (`0c72648`).** Imported members and other derived ids now get valid UUIDs. Migration `20261212090600` is applied on the shared local stack. Members imported before the fix keep their old ids. This is test data only.
- **The sync-centre screen for the durable log is owned by SC-1** (box 3; full conflict choices in SC-1.review).
- **NF-02** (speed on a hosted run) stays open for G23.

## 7 · Where the run stands and what happens next

- **Done 30 of 121.** Five cards were added on 12 December: SC-1.perf, MB-3.fast, MB-3.merge, SC-1.review and SC-3.exif.
- **Running 2:** PL-1 (waits for your push, and a push again after the CI fix) and G14.data (implementer running).
- **Ready 12, Blocked 76.**
- **On hold 1: QA-11** (waits for PL-1).
- **Ready for agents now:** SC-1 (narrowed attempt: two medium fixes test-first, merge main, release APK, re-run J1/J2/J2b/J2c/J3a/J3c, new handoff), MB-3.fast, MB-3.merge, SC-3.exif. DS-6 waits on D10.
- **Ready and waiting on you:** OW-3, OW-4, OW-5, OW-8, OW-9, OW-13 and G17.app.timed (needs the procedure refresh first). MB-3.perf is Blocked until MB-3.fast and QA-11 are Done.
- **If you say go,** the orchestrator records D10 and D15 to D19 at their defaults and writes the cards for D15, D16 and D19.
- **To resume:** say `continue the master plan; approvals: <list>`. For example: `continue the master plan; approvals: D15, D16, D17 option A, D18 option A, D19, D10 default`.
- **Quickest order:** the PL-1 push (about 40 min, estimate), the open decisions (about 10 minutes), then OW-3, OW-4, OW-5 and OW-9 in one afternoon.
- The run pauses at the five-hour usage limit and resumes after the reset. It does not ask questions while paused.

---

**Note on this update.** Refreshed on 12 December 2026 after the owner answered D9, D20, D21, D22 and D23. Counts (Done 30, Running 2, On hold 1, Ready 12, Blocked 76, 121 goals) come from `node scripts/plan/status.mjs summary`. The SC-1 owner pack (`docs/plan/owner-packs/SC-1.md`) is now historical; the cards are in `docs/plan/GOALS.md`. D10 and D15 to D19 are still open. No pack was needed for D23 (a one-word approval).
