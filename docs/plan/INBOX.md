# Owner inbox · 18 December 2026

**DRAFT, for you to review. Not legal or financial advice.**

You are the product owner. Agents do all development, all git and GitHub work, all measuring on the USB phone, and all tracker ticks. This page holds only two things: (A) what to look at and judge, and (B) the few things that need your identity, your money or a real outside person.

**Where things stand.** Done since the last inbox: MB-3.merge, MB-3.fast, G14.data, SC-3.exif, SC-1, SC-1.review, SC-6, MB-6, MB-7, SC-3. Main is pushed and all three hosted checks are green (PL-1 box 1 met). Agents are running now: G13.test (attempt 2), SC-2, and QA-11 attempt 2. Exact counts: `node scripts/plan/status.mjs summary`.

**One thing, maybe, right now.** An agent is logging into GitHub with a device code. If a code and a link appear, open the link in a browser and approve it. That is all. After that, agents set branch protection and run the failing-check demo themselves.

## A. Look and judge (reply "good" or "not good, because ...")

Open the contact sheets (one picture per goal, all screens). Dark and light versions sit beside them under `captures/`. You do not need to read anything else.

| Goal | What to look at | Open this |
|---|---|---|
| SC-1 Workout logger | Logging sets, rest timer, finish screen, record screen, offline state | `docs/evidence/SC-1/sheets/` and `docs/evidence/SC-1/journeys/` |
| SC-1.review | Sync review: "Keep mine / Keep server", refused and corrected changes | `docs/evidence/SC-1.review/captures/dark/L-07-sync-review*.png` and `docs/evidence/SC-1.review/journeys/` |
| SC-3 Today, progress, body | Today, analytics, body, weight, photos, goals | `docs/evidence/SC-3/sheets/` |
| SC-6 Settings, privacy | Settings hub, export, delete account | `docs/evidence/SC-6/captures/dark/` |
| MB-6, MB-7 | Back-end only: no screens of their own. They show up inside SC-6 (photos, export, erase). Nothing separate to judge. | `docs/plan/runs/MB-6/handoff.md`, `docs/plan/runs/MB-7/handoff.md` (optional) |

Your questions while looking: does it feel eye-catching and rewarding (not minimal)? Is the logger fast and obvious in the gym? Is anything confusing or ugly? If "not good", a sentence is enough. An agent turns it into a fix goal.

The hosted journeys run from QA-11 (attempt 2) will add captures under `docs/evidence/QA-11/`. This inbox will point to them once they exist.

## B. Decisions

You said on 18 Dec that agents should apply the recommended defaults and not wait. They did, and recorded each one in the tracker decision log (`docs/09-PROJECT-TRACKER.md`, rows OD18-*). Each is "applied by default, owner may overrule".

**Applied by default on 18 Dec (tell me to change any).** To change one, reply for example "D17 option B".

- **D1** hosting region Mumbai (`ap-south-1`). **D2 / D3** iOS 16.4; Android build floor API 24, Android 10 and later promised and tested.
- **D4** keep "Not now" and add a Settings line. **D5** keep all gym money records for now. **D6** daily targets stay off until a qualified review. **D7** deleting a diary day: confirm, then remove with a record. **D8** keep history; pull requests only, 0 approvals.
- **D11 / D12** crash reports in the US; Resend for email (account later, nothing bought).
- **D15** (open the app offline after an hour) and **D17 option A** (a removed account is refused offline): one new goal, MB-1.offline.
- **D16** owner id on gym commands: new goal G17.owner. **D19** gym staff skip member onboarding: new goal SC-5.staff.
- **D18 option A:** the "Paste CSV text instead" button stays.
- **D20** the OnePlus CPH2381 alone is the reference phone; QA-11 attempt 2 defines a low-end emulator profile as the stand-in for the second phone.
- **H1** box added to G18.api and G18.app (a linked member cannot read staff-only notes). **MB-6** storage overrun left as is (50 MiB at most).

**Not applied: D10 final name.** The default was "FitLog if the trademark search is clear". It is not clear: at least four apps on Google Play and two or three on the App Store already use exactly FitLog or Fitlog for workout logging, and a coaching platform (fitlog.io, Fitlog Inc.) claims the name as its trademark. The India register could not be searched directly. DS-6 therefore cannot start yet. Details and sources: `docs/evidence/DS-6/name-check.md` (not legal advice).

| # | Decision | Pick one | If you say nothing |
|---|---|---|---|
| D10 | Final name | **FitLog** (keep, accept the risk), **LiftLoop**, or **Repnest** (neither has an exact-name app in a quick search; neither is cleared) | DS-6 waits. Counsel (OW-9) still has to run the real India register search for the name you pick |

## C. Needs your identity, money or a real outside party

For each: an agent prepares everything, then you do the one thing. Packs are under `docs/plan/owner-packs/`. All drafts are DRAFT, for you to review.

| Goal | What an agent prepares for you | Your one thing | Blocked until then |
|---|---|---|---|
| OW-3 Platform accounts | Click-by-click checklist, pre-filled names and region (Mumbai), spend-alert values. After you finish, an agent writes `docs/evidence/OW-3/accounts.md` and configures staging. | Create the Supabase, Expo and Sentry accounts and add a payment card where asked (needs your identity and money). Hand over access through the checklist. | PL-2 staging, OW-6, and the rest of the platform lane |
| OW-4 Store accounts (on hold, D25) | Store-form answers drawn from `docs/PRD.md`; signing-key plan. Agents generate and back up keys with you when you start. | Later: pay for Play Console and Apple Developer. Not needed now. | Store release lane (OW-7, PL-7, PL-8) |
| OW-5 DLT and Meta (on hold, D24/D25) | Draft entity text and OTP template wording for DLT, Meta business-verification answers. | Later: sign the registrations in your name. Not needed now. | Real SMS and WhatsApp (G13, OW-11). Phone sign-in works on fixed test numbers meanwhile. |
| OW-9 Counsel and gym field work | A one-page brief and question list for counsel; interview guide; pilot-gym baseline form. All DRAFT, not legal advice. | Book counsel; talk to gym owners and members; get gyms to sign. | OW-10, OW-11, the gym pilot (G23) |
| OW-8 Beta testers | Invite text with dates, a feedback form, a private-list template. | Send the invite to 12 to 20 adults in India. | QA-6 (the 14-day beta) |
| OW-13 Hindi and exercise texts | A short reading list: exercise texts, 3 starter programmes, Hindi copy, in one file with a fix-list template. | Ask a qualified Hindi reader to read it and return their corrections. | QA-5 |
| G17.app.timed | The test script, the sample files, the timing sheet. An agent sets up the disposable test backend, gym, login and release build, and loads the files on the phone. | Name one person who did not build FitLog, and have them do the timed run (90 minutes or less). | G23 (AC06 proof) |

The waits that start only when you act: counsel (2 to 4 weeks), DLT (1 to 2 weeks), Meta (1 to 3 weeks), trademark search (1 to 2 weeks; the desk check is done, counsel runs the real India register search once you pick a name), beta (14 days), App Review, pilot (10 weeks). None has started.

## D. No longer yours (agents do these)

- **PL-1 push, pull request, merge, ruleset, failing-check demo:** agents, through the GitHub CLI once login finishes. PL-1 boxes 2 and 3 are agent work. Box 1 is met.
- **QA-11 attempt 2:** running. It moves the journeys workflow into `.github/workflows` and runs it hosted.
- **MB-3.perf (phone speed test):** an agent measures on the USB phone once QA-11 is Done. MB-3.fast is Done. Play Protect may ask for one "Install" tap on the phone if a session asks.
- **Tracker ticks:** agents use `status.mjs`. Where the tool only allows you, the item shows "waiting on owner evidence" and an agent files the evidence for you.
- **"Resume X" prompts:** the orchestrator resumes work itself.
- **Applying `config.toml` to the shared stack:** an agent does it after a backup.
- **Worktree and branch clean-up, push after the CI fix:** agents.

## E. Awareness (no action)

- Hosted CI is green; the earlier SQL lint failure is fixed.
- The gym app has run only on an emulator. A physical-phone walk comes with QA-3 and G17.app.timed.
- Hindi text is unreviewed until OW-13. iOS is untested.
- SC-6 left small items (export checksums, clearing the on-phone database at sign-out, AI-consent screen read-only). Agents carry them as follow-ups; the sign-out clean-up will be raised before any member release.
- Support contact (K-10) has no channel yet; the default is to decide it when PL-9 starts.
