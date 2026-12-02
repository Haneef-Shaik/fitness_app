# MB-1 mutation checks (attempt 2)

Every database mutation ran on the disposable replay project `fitlog_mb1_replay` (API 127.0.0.1:56421, a copy of
`supabase/` with its own project_id and 564xx ports), never on the shared 55321 stack. Each guard was broken, the named
test failed, the guard was restored, and the test passed again. Machine paths are elided.

## Box 4 · AC16

| Guard | Broken how | Failing test (output) | Restored |
|---|---|---|---|
| SQL local day is not assumed to be 24 hours | `private.local_day_bounds` replaced on the replay with `start + interval '24 hours'` | `node scripts/backend/verify-ac16.mjs <replay> http://127.0.0.1:56421` → `AC16 fixture failed in SQL: new-york-spring-forward: ["2026-03-08 05:00:00+00","2026-03-09 05:00:00+00"), expected [2026-03-08T05:00:00Z,2026-03-09T04:00:00Z) of 1380 minutes; new-york-fall-back: …; london-spring-forward: …` | migration body re-applied → `AC16 SQL check passed …` |
| TS lb → kg factor is exactly 0.45359237 | `units.ts` factor set to 0.4536 | `not ok 1 - AC16 conversions store canonical values and keep the entered value and unit` (`'lb-to-kg-100: canonical 45.36, expected 45.359237'`), `not ok 2 - AC16 canonical values convert to the display unit …` | reverted → `# pass 8`, `# fail 0` |

## Boxes 1-3 · identity guards (replay project, 3 December 2026)

Each row: the guard was replaced on the replay database (`create or replace` of the migration's own function with one
literal change, or the trigger/policy dropped or reverted), the suite ran, then the migration text was re-applied and the
suite passed again in full (restored line shown once per suite below).

| Guard | Broken how | Failing checks (suite output) |
|---|---|---|
| Adult on the member's local date (`activate_member`) | `interval '18 years'` → `interval '17 years 364 days'` | onboarding: `not ok - a date of birth 18 years before today in Kiritimati is still under 18 in Pago Pago`; `not ok - one day short of 18 in the member's own zone is refused`; `not ok - the legacy onboarding RPC refuses under-18 too`; `not ok - a refused activation leaves no profile and no consent event` (4 of 22) |
| Current notice versions required (`activate_member`) | `if p_strict and` → `if false and` | onboarding: `not ok - a notice version that is not the current one is refused` (+2 consequent; 3 of 22) |
| Acceptances recorded (`activate_member`) | terms consent-event row removed from the insert | onboarding: `not ok - the accepted notice versions are recorded on the profile and as consent events`, `not ok - a retried activation records nothing twice` (+2; 4 of 22) |
| Consent events append-only (trigger) | `drop trigger consent_events_append_only` | onboarding: `not ok - consent events are append-only even for the service role` (1 of 22) |
| Setup never skips ahead (`save_setup_step`) | `if at > reached` → `if false` | onboarding: `not ok - setup refuses to skip ahead`, `not ok - after a kill, a new session resumes at the next unanswered step with earlier answers kept` (2 of 22) |
| Resume point never moves back (`save_setup_step`) | `case when at = reached then steps[at + 1] else setup_step end` → `steps[at + 1]` | onboarding: `not ok - repeating an answered step after a lost response does not move the resume point back` (+1; 2 of 22). First run of this mutation survived: the test only repeated the current step; the test now also repeats an earlier step, and the mutation is killed |
| No automatic merge (trigger `guard_identity_link`) | `drop trigger guard_identity_link on auth.identities` | providers: `not ok - a provider email that matches an existing account is not merged into it`; `not ok - an identity link without this session's request is refused even with a valid session`; `not ok - an identity that belongs to another account is never moved to the caller` (+1; 4 of 12) |
| Link intent is per provider (`guard_identity_link`) | `and provider = new.provider` removed | providers: `not ok - a request to link one provider does not allow linking another` (+1; 2 of 13). First run survived (no such check); the check was added and the mutation is killed |
| Only an activated adult on a live session may start a link (`begin_identity_link`) | `not private.member_active()` removed | providers: `not ok - a signed-in account that is not activated cannot start a link` (+2; 3 of 12) |
| Revoke only your own session (`revoke_session`) | `and user_id = auth.uid()` removed | identity: `not ok - a member cannot revoke another member's session` (+1; 2 of 31) |
| List only your own sessions (`my_sessions`) | `where s.user_id = auth.uid()` → `where true` | identity: `not ok - the session list shows only the caller's live sessions and marks the current one` (1 of 31) |
| Profile read needs a live session and active account (policy `profile_read`, migration 20261026040045) | policy reverted to `id=(select auth.uid())` | identity: `not ok - a disabled account reads no profile`; `… deletion-pending …`; `… banned …`; `not ok - a revoked session reads no profile`; `not ok - a session revoked from another device reads no profile`; `not ok - a session revoked from the session list fails its next request` (6 of 31) |
| Client: unverified email never reaches eligibility (`onboarding.ts` `resumeStep`) | verification line removed | jest: `✕ resume step follows session, verification, activation and the server setup step` (1 failed, 3 passed) |

Restored runs: `onboarding passed, 22 checks`, `identity providers passed, 13 checks`, `Local identity integration passed, 31 checks`, jest `4 passed`.

Not mutation-checked: the email rules in box 1 (confirmation before sign-in, 12-character passwords, single-use reset
links, generic reset answers) are Supabase Auth behaviour set by `supabase/config.toml` (S1). The suite asserts them on
every run; breaking them would mean changing S1's config.
