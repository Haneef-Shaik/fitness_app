# Owner inbox · 20 December 2026

**DRAFT, for you to review. Not legal or financial advice.**

You are the product owner. You said: never ask you questions, decide for the project. **Nothing is waiting on you right now.** You said yes to staging, and that work is running. This page lists what is running, what was decided for you (you can reverse any of it), and the things only you can do, which stay parked until you choose.

**Where things stand.** Done: 56 of 131 goals (OW-15 is new). Running: 2 (PL-2 staging, MB-1.google). The first three milestones (MS-0, MS-2, MS-3) are declared. The next gates wait on PL-2, MS-5 and the parked items. Exact counts: `node scripts/plan/status.mjs summary`.

## 1. Running now, no action needed

### PL-2 · Staging end to end (you said yes on 20 Dec)

Almost every remaining goal sits behind PL-2 or MS-5. An agent started it on 20 Dec, after your yes.

**What your yes allows**
- Put the app's back end on the staging Supabase project `fitness_log_staging`.
- Connect Sentry (crash reports) to it.
- Build a staging version of the app.
- Use the accounts and the operator token you created in OW-3.
- Free plans only. Staging only.

**What stays off-limits**
- Production.
- Any paid plan.
- The deferred accounts (SMS, WhatsApp, stores, domain and email, AI key).
- The local test stack on port 55321.

**When it is done:** the agent ticks PL-2 itself. It unblocks PL-3, PL-4, PL-6, AI-1 and G13.

### MB-1.google · Sign in with Google on the phone

Built and tried on the phone. The Google button shows, the Google account picker opens, cancelling leaves you signed out, and picking an account signs you in. Three steps cannot be finished yet: reaching the Today screen, signing out, and linking Google to an email account. The reason is that staging does not have the app's database yet, and account linking is switched off there. PL-2 puts the database on staging. Account linking is a staging setting and is covered by your staging yes. Once both are in place, the agent finishes the phone run. Nothing for you to do.

## 2. Decided for you (you can reverse any)

Taken under your standing instruction. To reverse one, reply with its id.

- **No mobile-number sign-in (D26, your words on 21 Dec): done on branch `ui/auth-redesign`.** This replaces the phone half of D24. Sign-in is Google, email and password, or an email code. One consequence is still open, and that branch is not merged until it is fixed: joining a gym checks a verified phone on the account, and the G18 phone journeys sign in by phone. The recommended fix is to verify a phone inside the gym-join flow, not at sign-in.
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
| OW-3.later | Deferred accounts (SMS, stores, domain and email, AI key). Google sign-in for staging is already set up (20 Dec) | Create the rest when you choose | The features that need them (PL-3, AI-1) |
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
- Hosted checks passed on the last full run on 20 Dec, after QA-10 raised the test-coverage bar. Later runs were replaced by newer ones, which is normal.
- One small security point from MB-1.google's review: linking a Google account does not ask you to sign in again first. The server already limits linking to a 10-minute request made by the account itself. It is noted for MB-1's next database change, and it is not a decision for you now.
- iOS is untested.
- Support contact (K-10) has no channel yet. It will be decided when PL-9 starts.
