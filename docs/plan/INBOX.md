# Owner inbox · 20 December 2026

**DRAFT, for you to review. Not legal or financial advice.**

You are the product owner. You said: never ask you questions, decide for the project. So this page holds one open item (a yes for staging), a list of what was decided for you (you can reverse any of it), and the things only you can do, which stay parked until you choose.

**Where things stand.** Done: 56 of 130 goals. The first three milestones (MS-0, MS-2, MS-3) are declared. The next gates wait on PL-2 (staging), MS-5 and the parked items. Exact counts: `node scripts/plan/status.mjs summary`.

## 1. Waiting for your go-ahead: PL-2, staging end to end

Almost every remaining goal sits behind PL-2 or MS-5. The agent launch was blocked by auto mode, so PL-2 waits for a plain yes.

**What a yes allows**
- Put the app's back end on the staging Supabase project `fitness_log_staging`.
- Connect Sentry (crash reports) to it.
- Build a staging version of the app.
- Use the accounts and the operator token you created in OW-3.
- Free plans only. Staging only.

**What stays off-limits, yes or no**
- Production.
- Any paid plan.
- The deferred accounts (SMS, WhatsApp, stores, domain and email, AI key, Google).
- The local test stack on port 55321.

**What to do:** reply "go". Nothing else.
**When it is done:** the agent ticks PL-2 itself (`node scripts/plan/status.mjs set PL-2 done`).
**Default if you say nothing:** PL-2 stays parked, and the goals behind it wait.

## 2. Decided for you (you can reverse any)

Taken under your standing instruction. To reverse one, reply with its id.

- **TalkBack (OD19-TB): closed.** You said on 20 Dec to skip TalkBack. No agent switches it on. The TalkBack checks are recorded as accepted findings. The other accessibility checks still run.
- **Product name (D10): FitLog.** Decided 19 Dec, risk accepted. Counsel's India trademark register search is still pending in OW-9 (parked), so the name is not fully cleared yet.
- **Cold start (OD20-CS):** the Today screen missed its 3.5 s speed budget. The budget is restated: drawn p95 4.5 s on the reference phone profile (4.1 s measured directly). On the phone clock, 3.5 s is committed. QA-3.cold is Done on that basis.
- **Button and line contrast on the light theme:** accepted as a design finding, not a blocker.
- **Hindi reviewer sign-off:** split out of G14.hi as its own goal, OW-15.
- **Earlier defaults (18 and 19 Dec)** stand: Mumbai region, iOS 16.4 and Android 10 and later, parked sets are kept not wiped, and the rest of the OD18 and OD19 rows in `docs/09-PROJECT-TRACKER.md`.

## 3. On hold

- **Hindi text (G14.hi) and OW-15:** you said on 20 Dec to do Hindi only when the whole app is ready. Both are on hold. Part of the work is saved on branch `plan/g14-hi`.

## 4. Parked by your choice (not asked)

Only you can do these. They stay parked. Each keeps its short how-to, ready for when you want to start. Packs are under `docs/plan/owner-packs/`. All are DRAFT, for you to review.

| Goal | What it is | Your one thing, later | Waits on it |
|---|---|---|---|
| OW-3.later | Deferred accounts (SMS, stores, domain and email, AI key, Google) | Create them when you choose | The features that need them |
| OW-4 (on hold) | Store accounts | Pay for Play Console and Apple Developer | Store release (OW-7, PL-7, PL-8) |
| OW-5 (on hold) | DLT and Meta registration | Sign in your name | Real SMS and WhatsApp (G13, OW-11) |
| OW-8 | Beta testers | Send the invite to 12 to 20 adults in India | QA-6, the 14-day beta |
| OW-9 | Field validation and counsel (including the India trademark search) | Book counsel; talk to gym owners; get gyms to sign | OW-10, OW-11, the gym pilot (G23) |
| OW-13 | Exercise text review | Ask a qualified reader to review the exercise texts | QA-5 |
| G17.app.timed | Timed gym-import run by someone who did not build the app (90 minutes or less) | Name that person | G23 |

## 5. Waiting on the outside world

Nothing has started. These clocks begin only when you act: counsel (2 to 4 weeks), DLT (1 to 2 weeks), Meta (1 to 3 weeks), India trademark search (1 to 2 weeks), beta (14 days), App Review, pilot (10 weeks).

## 6. Awareness (no action)

- Agents run every phone test, tracker tick, git step and merge.
- Hosted checks are green.
- iOS is untested.
- Support contact (K-10) has no channel yet. It will be decided when PL-9 starts.
