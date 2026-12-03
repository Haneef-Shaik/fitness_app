# Handoff — MB-1 · Identity, adult onboarding, sessions and preferences        attempt 4 · plan/mb-1-identity · merged with main 28e4630; see the final commit

**Outcome claimed.** All four Done-when boxes are met. Server-side identity, adult activation, consent, resumable setup,
preferences, session listing and revocation, and the no-automatic-merge link guard are in place, with the AC16 fixture
passing in TypeScript and SQL and contract 0.2.0 published. Every suite passes on the shared local stack (55321) after the
migrations were applied there, and on a fresh disposable replay project (`pnpm backend:test:replay`), which is the only
place the Google and Apple provider suite runs.

Paths in evidence files have the worktree replaced by `<repo>` and the session scratchpad by `<scratchpad>`.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| Integration tests cover email signup, verify and reset; Google and Apple sign-in through their adapters (local test configuration); unverified email; a reused reset token; and linking without automatic account merge | yes | **Email** (local GoTrue + Mailpit, 55321 and replay): `node scripts/backend/verify-auth-email.mjs` → `auth email passed, 10 checks` (weak password 422; signup gives no session; unverified sign-in 400 `email_not_confirmed`; duplicate signup generic; verify link 303 with session; recover answers the same for known and unknown; reset link works once and changes the password; **reused reset link redirects with `otp_expired`**; token_hash replay refused). **Google and Apple** through `apps/mobile/src/data/identity-providers.ts` with the real supabase-js client, against a local fake OIDC issuer (`scripts/backend/fake-oidc-issuer.mjs`) in GoTrue's generic OIDC slot on the replay's local test configuration (`scripts/backend/replay-project.mjs`): `verify-identity-providers.mjs` → `identity providers passed, 17 checks` (new account per new email; a verified provider email matching an existing account is **not merged** and gets no session; unverified provider email gets no session; linking needs an activated member's request for exactly that provider account within 10 minutes; open request does not let another same-email sign-in merge; expired request refused; linked identity signs in to the same account; an identity owned by another account is never moved; cancel changes nothing). Adapter unit tests: `apps/mobile/src/data/__tests__/identity-providers.test.ts` (6). Fresh-replay run: [replay-verify.txt](../../../evidence/MB-1/replay-verify.txt) |
| The server rejects under-18 dates of birth, notice versions and acceptances are recorded, and onboarding resumes at the right step after a kill (tests) | yes | `node scripts/backend/verify-onboarding.mjs` → `onboarding passed, 29 checks` on 55321 and the replay: Kiritimati/Pago Pago date-line case, one day short refused (v1 and legacy RPC), null DOB/zone refused, only current terms **and** privacy accepted, nothing written on refusal, exactly-18 activates, both acceptances recorded as append-only consent events (service role edit/delete → 42501 "Consent events are append-only"), retry records nothing twice, cross-member consent read empty; setup refuses skipping even one step, null/malformed answers refused without moving the resume point, **a fresh sign-in after a kill resumes at the next unanswered step with earlier answers kept**, a repeated earlier step never moves it back, another member's profile is untouched. SQL guards (`verify-identity-guards.mjs`, rolled back): future-dated notices are neither listed nor current, strict activation refuses them, grants and TRUNCATE closed. Device-side resume: `apps/mobile/src/data/__tests__/onboarding.test.ts` (draft survives a new store over the same disk; `resumeStep` incl. disabled/banned → `unavailable`) |
| A revoked session fails on its next request, and a user can read only their own profile (cross-user test) | yes | `node scripts/backend/verify-identity.mjs` → `Local identity integration passed, 37 checks`: signed-out, signed-out-elsewhere and list-revoked sessions are refused by GoTrue (`session_not_found`), read no profile, write nothing, cannot sync, and **cannot be renewed with their refresh token**; a member cannot revoke or list another member's sessions (404 `PT404`); a guessed ID of another member's profile returns no row and cannot be updated; disabled, deletion-pending and banned accounts read no profile and `account_status_v1` tells them so |
| AC16 fixtures (timezone and unit changes, DST and date boundaries) pass in TypeScript and SQL, and the contract is published (SP3) | yes | One fixture `packages/domain/fixtures/ac16-dates-units.v1.json` (sha256 297bf023…): TS `node --import tsx --test packages/domain/src/ac16.test.ts` → `# pass 10 # fail 0`; SQL `node scripts/backend/verify-ac16.mjs` → `ac16: 10 conversions, 4 display conversions, 9 local dates, 14 day ranges, 1 skipped dates, 3 weeks and 1 preference changes passed in SQL` (DST 23/25 h days, Lord Howe 30 min, Santiago missing midnight, Havana double midnight, **attempt 3:** Apia 2011-12-29 is a full 1440-minute day ending at the first instant of 2011-12-31 (the next date that exists), and the skipped 2011-12-30 is refused by both TS `localDayRange` and SQL `private.local_day_bounds` (migration `20261204090000_mb1_local_day_next_existing_date.sql`); red first on both sides: [apia-ts-red.txt](../../../evidence/MB-1/apia-ts-red.txt), [apia-sql-red.txt](../../../evidence/MB-1/apia-sql-red.txt); **attempt 4:** where the local date steps backwards (Canadian zones fell back at 00:01 before 2011), the day starts at the earliest instant with the date and ends at the earliest instant with a later date on both sides: Moncton 2000-10-28 (1440) and 2000-10-29 (1500), St_Johns 2010-11-06 (1440) and 2010-11-07 (1500), red first in TS ([steps-back-ts-red.txt](../../../evidence/MB-1/steps-back-ts-red.txt)); a TS-vs-SQL sweep over every zone, 1900-2030, every non-24-hour day and its neighbours ([local-day-sweep.txt](../../../evidence/MB-1/local-day-sweep.txt)) found SQL's 15-minute grid missed local-mean-time midnights with seconds, so migration `20261205090000_mb1_local_day_exact_midnights.sql` adds the exact midnights (vector Mexico_City 1921-12-31 ending 1922-01-01T06:36:36Z, red in SQL first: [lmt-sql-red.txt](../../../evidence/MB-1/lmt-sql-red.txt); Tarawa 1900-12-31 pins TS to the second); after it the sweep has zero mismatches except tz-database skew (see Found for other goals); both sides give days only from 1900-01-01 to 9999-12-30 and refuse others, including infinity, which hung the SQL search (red first: [date-range-red.txt](../../../evidence/MB-1/date-range-red.txt)); local dates checked directly and through the body-entry trigger, a Kolkata→New York and kg→lb change made through `private.update_preferences` leaves the stored entry's local date and kilograms alone). Server refusals (unknown unit, Infinity, cross-dimension, a skipped date, unknown zone, a date outside 1900-01-01..9999-12-30 or infinite) in `verify-identity-guards.mjs`. Contract: `packages/domain/contracts/0.2.0.json` (sha256 798bfaa8…) in `manifest.json`, built with `contract:snapshot` against the main baseline; `pnpm check` runs the contract tests |

## Acceptance evidence
| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| AC16 | local stack 55321 and fresh replay `fitlog_mb1_replay`, 2026-12-03 | pass (MB-1 part: TS + SQL fixture, server helpers) | box 4 above; [backend-test-55321.txt](../../../evidence/MB-1/backend-test-55321.txt) | no — AC16 is proved by MB-1, SC-5, QA-3, QA-4; MB-1 is not the last prover |

## Gates
| Gate | Command | Result |
|------|---------|--------|
| pnpm check (attempt 4, after merging main 28e4630; with QA-9's coverage-ratchet, touched-format, lint-scope and type-suppression guards) | `pnpm check` | exit 0 — `Formatting verified: the 25 touched JavaScript and TypeScript files match Prettier 3.6.2 … Base: main@28e463028e3e`; coverage ratchet verified; domain `ℹ pass 54 ℹ fail 0`; mobile `Tests: 274 passed, 274 total`; scripts `# pass 99`; plan `# pass 22`, `# pass 75`, all fail 0 |
| pnpm backend:test (55321, after `supabase migration up --local` applied 20261205090000) | `pnpm backend:test` | exit 0 — every existing suite passed; `Local identity integration passed, 37 checks`; `auth email passed, 10 checks`; `onboarding passed, 29 checks`; `AC16 SQL check passed … 14 day ranges, 1 skipped dates …`; `identity guards: 47 checks passed in SQL` — [backend-test-55321.txt](../../../evidence/MB-1/backend-test-55321.txt), [apply-55321.txt](../../../evidence/MB-1/apply-55321.txt) |
| Fresh replay (all MB-1 suites incl. providers), every migration including 20261205090000 | `pnpm backend:test:replay` | exit 0 — `MB-1 replay: all 6 suites passed on a fresh fitlog_mb1_replay (http://127.0.0.1:56421); the replay was stopped` — [replay-verify.txt](../../../evidence/MB-1/replay-verify.txt) |
| TS-vs-SQL local-day sweep (55321, after 20261205090000) | see [local-day-sweep.txt](../../../evidence/MB-1/local-day-sweep.txt) | 0 mismatches other than tz-database skew |
| Expo native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | exit 0 — `Exported: .expo/export-native` |
| Fixture cleanup on 55321 | `select count(*) from auth.users where email like 'fitlog-mb1-%' …` | 0 |

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| AR-1 | `contract:snapshot` publishes an immutable, append-only snapshot; a MINOR bump for schema additions | yes — 0.2.0 appended; 0.1.0 untouched |
| Attempt 1 | `verify-identity.mjs` and `20261026040045_mb1_live_session_guard.sql` | yes — kept and extended (sessions, refresh, status) |

## Mutation checks
All database mutations ran on the disposable replay (`fitlog_mb1_replay`, 564xx ports), never on 55321. Full table and raw
output: [mutations.md](../../../evidence/MB-1/mutations.md), [mutations-hardened.txt](../../../evidence/MB-1/mutations-hardened.txt).
31 guards broken one at a time on a fresh replay; every one was killed and passed again once restored, except three
equivalent mutants (layered null guards, a length bound implied by uniqueness), whose combination was killed. Examples:
- `activate_member` `interval '18 years'` → `'17 years 364 days'` → onboarding `not ok - one day short of 18 in the member's own zone is refused` (4 of 29 failed).
- `guard_identity_link` trigger dropped → providers `not ok - a provider email that matches an existing account is not merged into it` (8 of 17 failed).
- `and subject = new.provider_id` removed → `not ok - while a link request is open, a sign-in with another provider account of the same email is still not merged`.
- `profile_read` reverted to `id=(select auth.uid())` → identity `not ok - a revoked session reads no profile` (6 of 37 failed).
- `revoke_session` without `and user_id = auth.uid()` → `not ok - a member cannot revoke another member's session`.
- `save_setup_step` resume point → `not ok - repeating an answered step after a lost response does not move the resume point back`.
- consent append-only trigger dropped → `not ok - consent events are append-only even for the service role`.
- `local_day_bounds` back to the first body → AC16 SQL `havana-midnight-twice … expected [2026-11-01T04:00:00Z,…)`.
- TS lb factor 0.4536 → `not ok 1 - AC16 conversions store canonical values …` (box 4 table).
Red runs on 55321 before each migration: `red-55321-*.txt`.

## Review findings left open
Two review rounds (code-reviewer, security-reviewer, tdd-guide) on `git diff main...HEAD`. Round 1's highs (NULL-unsafe
validation; an open link request allowed a merge; no refresh-token check after revoke) and round 2's highs (provider suite
never run after the fixes and in no gate; a cross-user setup write could not fail a test; future-dated notices untested;
linking proven only on the replay config) are fixed; the last is addressed by `pnpm backend:test:replay` plus the S1
request. No critical or high finding is open. Fixed mediums and lows from round 2: published-only notice listing,
race-safe activation (`on conflict do nothing`), banned/deleted accounts report `disabled` and `resumeStep` never sends an
account without a readable profile back to eligibility unless it is `none`, the link guard needs a request for any account
with a profile, the append-only trigger no longer depends on RLS, skipped local dates and non-finite display values are
refused, the replay refuses any 553xx port, and the tests for skipping one step, a wrong privacy version, null DOB/zone,
banned status and the email config pins.

Round 3 (`dd93bc4` only, code-reviewer and security-reviewer): no critical or high. Fixed from it: the identity-guards
TRUNCATE check now reads `pg_trigger` instead of truncating, so it never locks the shared table. The rest is listed below.

Open (none above medium):
- FIXED in attempt 3 (the verifier's box-4 failure) · `local_day_bounds` refused the real day before a skipped date and TS
  returned an empty range for the skipped date · new migration `20261204090000_mb1_local_day_next_existing_date.sql` (end =
  first instant whose local date is after the day; only a date with no instant is refused) and `localDayRange` throws
  "never happened"; Apia vectors in the shared fixture, red then green on both sides.
- FIXED in attempt 4 (the verifier's box-4 finding and the attempt-4 reviews) · where the local date steps backwards TS
  started the day late; SQL's 15-minute grid missed local-mean-time midnights with seconds; an infinite date hung
  `local_day_bounds` and a date beyond timestamps raised 22008; before 1900 the sides disagreed (Manila, Sitka offsets
  beyond ±15 h) · TS `earliestInstant`, migration `20261205090000` (exact midnights, 1900-01-01..9999-12-30 on both sides),
  vectors and guards red first.
- LOW (attempt-4 reviews) · three of the four offset probes (-1 s, 0, +3 h) are pinned by no vector (only -3 h is, by
  Moncton/St_Johns); the sweep showed no difference without them in 1900-2030, and they are kept as cheap insurance.
  The 3-hour reach equals the largest step back in the tz database (Antarctica/Casey 2010-03-05).
- LOW (attempt-4 reviews) · `local_day_bounds` spends ~10 ms per call in its `pg_timezone_names` check (kept from
  20261204090000); nothing calls it per row yet, but a future RPC over a range of days should check the zone once.
- LOW (attempt-4 reviews) · on a backwards-step day (Moncton 2000-10-29) the hour 03:00-04:00Z has stored local date
  10-28 but lies inside the 10-29 range; reports must group by the stored local date, not by range.
- LOW (attempt-4 reviews) · `private.earliest_local_instant` does not check its own arguments (called directly it accepts
  POSIX zone strings); execute is revoked from public/anon/authenticated and its comment says callers go through
  `local_day_bounds`, which checks the range and `pg_timezone_names` first.
- LOW (attempt-4 reviews) · the fixture's integer `minutes` cannot express a day whose length has seconds (Mexico_City
  1922-01-01), so those days are covered by the sweep, not by a vector.
- MEDIUM · consent erasure gate · the append-only trigger lets any deletion of the profile (dashboard delete, service-role
  delete) remove consent events, not only the erasure job (003 §3.3) · needs an erasure-job record to gate on, which
  belongs with the deletion/erasure goal and DEC-04.
- LOW · `activate_member` · if the profile is deleted between the conflict and the re-select, the call returns an all-null
  profile instead of 42501 (`if not found or …`).
- LOW · `replay-project.mjs verify` leaves its `fitlog-mb1-replay-*` temp copy behind, and a failing `stop` would mask
  the first error.
- MEDIUM · `supabase/migrations/20261203090000_mb1_identity_hardening.sql` `private.begin_identity_link` · a stolen
  access token could start a link and attach the thief's own Google/Apple account, which survives session revocation ·
  left because linking is unreachable while `enable_manual_linking = false` (S1's config); the S1 request makes enabling
  it conditional on a recent-sign-in check (session `created_at` within 10 minutes) plus a "new sign-in method linked"
  email and a linked-identities list in Security settings.
- MEDIUM · legacy `public.complete_onboarding` (non-strict) activates with any 1-40 character notice text and then records
  no consent event for an unpublished one · left because S2's `verify-gym`/`verify-freezes` and the current
  `OnboardingScreen` call it; requests to S2 and S3 to move to `complete_onboarding_v1`, then retire it.
- MEDIUM · `apps/mobile` · nothing calls `account_status_v1`/`resumeStep` yet, so the shipped screen still treats "no
  profile row" as "needs onboarding" for a disabled member · screen wiring is S3's (request above).
- LOW · identity guard · someone who pre-registers a victim's address (unconfirmed) blocks the victim's later Google
  sign-in (`account_exists`); a password reset recovers the account · product copy should point to "reset your password".
- LOW · `20261017162313_explicit_api_grants.sql` (not MB-1's migration) still grants direct UPDATE of timezone, locale,
  units and weekly goal, bypassing `update_preferences_v1`'s checks for the member's own row · revoking it may break
  existing screens; for S3/S8 follow-up.
- LOW · `identity-providers.ts` `classify` maps any 500 "Error creating identity" to `account_exists` · that is the only
  500 GoTrue gives for the guard; a different identity insert failure would show the same message.
- LOW · rows saved on the shared stack under the first (null-unsafe) validation could hold JSON nulls · development data
  only; no real accounts.
- LOW · `verify-onboarding.mjs` Kiritimati/Pago Pago check cannot find a distinguishing date of birth on a Kiritimati
  29 February (Postgres maps it to the 28th) · once every four years, one day.
- LOW (tests) · reset `token_hash` replay accepts 400 or 403 without a positive control; Apple-specific token shapes
  (`email_verified` as a string, private-relay address) are not exercised because both adapters share the fake OIDC slot;
  no DOB-before-1900 vector; the SQL `weeks` section tests Postgres's `date_trunc`.

## Left undone, and why
- **Screens.** `OnboardingScreen.tsx` still calls the legacy `complete_onboarding`, and nothing in the app calls
  `resumeStep`, `createEligibilityDrafts`, `createProviderAdapter` or `account_status_v1` yet. Wiring them is screen work
  (S3), not S8; the data layer and its tests are here.
- **Native Google and Apple credential sources** (the SDK calls that return an ID token) are not written: they need
  native dependencies and real provider configuration (S1/S3). The adapter takes them as `CredentialSource`s, and the
  suite proves the flow with a local fake issuer.
- **Linking on the shared stack.** `supabase/config.toml` (S1) has manual linking off and no Google/Apple slots, so the
  provider suite refuses 55321 by design and runs in `pnpm backend:test:replay`.

### Dropped from attempt 1 (and why)
- `scripts/backend/mb1-replay-*.mjs` and their ~20 tests, plus `status-*`, `preview-response*`, `projection-output*`:
  a replay-lifecycle runner no box needs. Replaced by the 120-line `replay-project.mjs` (create/start/stop/verify).
- Attempt 1's edits to `environment.mjs` (S1), `verify-gym.mjs` and `verify-freeze*.mjs` (S2), `verify.mjs` and
  `preview-account.mjs`: reverted to `main`, so no other lane's file changes.
- `docs/evidence/MB-1/*` and `docs/plan/runs/MB-1/phase*.md`, `sf*.md` from attempt 1: records of runner phases, not box
  evidence (still in git history at `0978adc`).

## Found for other goals
- **PL (pin the tz database):** the client (ICU in Hermes/Node) and the server (Postgres's bundled tz data) do not carry
  the same tz database, so their local days disagree wherever their rules differ. The attempt-4 sweep (Node 22.23.1,
  ICU 78.2, tz 2026a vs Postgres 17.11 on the local stack) shows: Africa/Casablanca and Africa/El_Aaiun from 2026-09-20 to
  2030-12-22, and America/Edmonton and America/Vancouver from 2026-11-01 to 2030-11-04 (each listed day in
  [local-day-sweep.txt](../../../evidence/MB-1/local-day-sweep.txt)). Pin and record the client and server tz database
  versions, and check them against each other in CI or at release.
- **PL-2:** not yet shown whether hosted Supabase lets a migration create the `guard_identity_link` BEFORE INSERT
  trigger on `auth.identities` (it works on the local CLI stack). If hosted refuses triggers on `auth` tables, the
  no-automatic-merge guarantee needs another mechanism (for example a before-user-created/linking hook).
- **G16.api (gym lane):** the self branches of `role_read`, `register_read`, `plans_read` (`20261017164708_gym_operations.sql`)
  and `gym_read` (`20261019120627_gym_command_guards.sql`) do not call `private.member_active()`, so a revoked session's
  unexpired access token can still read the member's own gym rows for up to an hour. Suggested policy text is in the
  security review notes below; add revoked-token checks for those four tables.
- **G14.app:** language is in the preferences contract (`locale` en|hi on `preferencesUpdateSchema`,
  `update_preferences_v1`).

## Requests for other lanes' files
- **S1 (`supabase/config.toml`, environment):**
  - `enable_manual_linking = true`, but only together with a recent-sign-in requirement for starting a link (see the
    open security finding); Google and Apple provider sections; `skip_nonce_check = false`.
  - `otp_expiry = 1800` for the PRD's 30-minute reset link (it is 3600).
  - `secure_password_change = true`.
  - For CI: the replay's fake OIDC slot (`[auth.external.keycloak]`, see `replayConfig`) or an equivalent, so the provider
    suite can run in CI through `pnpm backend:test:replay`.
- **S3 (app screens):** move `OnboardingScreen` to `complete_onboarding_v1` with `createEligibilityDrafts` (in
  `expo-secure-store`, cleared on sign-out and on an age refusal) and route with `resumeStep` + `account_status_v1`.
- **S2:** `verify-gym.mjs` and `verify-freezes.mjs` activate with the legacy RPC and the unpublished text `'development'`;
  please move them to `complete_onboarding_v1` with the current notices so the legacy RPC can be retired.
- **Shared files touched (minimal diffs):** `package.json` (`backend:test` appends five MB-1 suites; new
  `backend:test:replay`), `packages/domain/src/index.ts` (exports identity and units), `apps/mobile/src/data/database.types.ts`
  (regenerated), `scripts/backend/verify-contracts.test.mjs` (reads the latest version from the manifest instead of a
  hard-coded 0.1.0).

## Decisions forced (for the tracker decision log)
- **No automatic account merge** is enforced in the database: a BEFORE INSERT trigger on `auth.identities` refuses any new
  identity on an existing account (one with an identity or a profile) unless the signed-in, activated member asked to link
  exactly that provider account (`begin_identity_link_v1(provider, subject)`) in the last 10 minutes. GoTrue reports the
  refusal as 500 "Error creating identity", which the adapter maps to `account_exists`.
- **Legacy `complete_onboarding` stays** (non-strict) because S2's suites call it with unpublished text; it records consent
  events only for published versions. Strict `complete_onboarding_v1` is the contract.
- **Local day** = first instant whose local date is the day, to the first instant of the next day (`[start, end)`), on both
  sides; a date that never happened locally is refused in SQL.

## Traps hit
- GoTrue auto-links a verified provider email to an existing account; only the identities trigger stops it.
- An unverified provider sign-in for a taken address leaves a separate, email-less pending account in `auth.users`; the
  provider suite removes it so later checks see one account per address.
- PostgREST maps `P0002` to 500; `PT404` gives 404.
- `contract:snapshot` checks HEAD as a baseline too: regenerate an unmerged snapshot with `FITLOG_CONTRACT_BASELINE=main`.
- Other worktrees running `supabase migration up` on 55321 will now see three/four MB-1 migrations they do not have
  locally (`supabase migration up` reports remote-only versions); that resolves when MB-1 merges.
