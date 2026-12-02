# MB-1 mutation checks (attempt 2)

Every database mutation ran on the disposable replay project `fitlog_mb1_replay` (API 127.0.0.1:56421, a copy of
`supabase/` with its own project_id and 564xx ports), never on the shared 55321 stack. Each guard was broken, the named
test failed, the guard was restored, and the test passed again. Machine paths are elided.

## Box 4 · AC16

| Guard | Broken how | Failing test (output) | Restored |
|---|---|---|---|
| SQL local day is not assumed to be 24 hours | `private.local_day_bounds` replaced on the replay with `start + interval '24 hours'` | `node scripts/backend/verify-ac16.mjs <replay> http://127.0.0.1:56421` → `AC16 fixture failed in SQL: new-york-spring-forward: ["2026-03-08 05:00:00+00","2026-03-09 05:00:00+00"), expected [2026-03-08T05:00:00Z,2026-03-09T04:00:00Z) of 1380 minutes; new-york-fall-back: …; london-spring-forward: …` | migration body re-applied → `AC16 SQL check passed …` |
| TS lb → kg factor is exactly 0.45359237 | `units.ts` factor set to 0.4536 | `not ok 1 - AC16 conversions store canonical values and keep the entered value and unit` (`'lb-to-kg-100: canonical 45.36, expected 45.359237'`), `not ok 2 - AC16 canonical values convert to the display unit …` | reverted → `# pass 8`, `# fail 0` |

## Boxes 1-4 · server guards after hardening (replay r3, 3 December 2026)

Run on a replay built fresh from the committed migrations at `dd93bc4`. For each guard, the latest committed function body
was re-created on the replay with one literal change (or a trigger, policy or grant was changed), the suite ran, the
committed body was restored and the suite passed again. Raw output, with every restored run:
[mutations-hardened.txt](mutations-hardened.txt). Suites: onboarding 29 checks, identity 37, providers 17, identity
guards SQL 41, AC16 SQL.

| Guard | Broken how | Killed by (failing check) |
|---|---|---|
| Adult on the member's local date (`activate_member`) | `interval '18 years'` → `interval '17 years 364 days'` | onboarding: `a date of birth 18 years before today in Kiritimati is still under 18 in Pago Pago`, `one day short of 18 in the member's own zone is refused`, `the legacy onboarding RPC refuses under-18 too` (+1) |
| Current privacy version required (`activate_member`) | `or p_privacy is distinct from private.current_notice('privacy')` removed | onboarding: `a notice version that is not the current one is refused` (+6) |
| Current notices required on the v1 path (`activate_member`) | `if p_strict and` → `if false and` | onboarding: `a notice version that is not the current one is refused` (+6) |
| Both acceptances recorded (`activate_member`) | terms row removed from the consent insert | onboarding: `the accepted notice versions are recorded on the profile and as consent events` (+6) |
| Setup never skips ahead, even one step (`save_setup_step`) | `if at > reached` → `if at > reached + 1` | onboarding: `setup refuses to skip ahead, even by one step` |
| Resume point never moves back (`save_setup_step`) | `case when at = reached then steps[at + 1] else setup_step end` → `steps[at + 1]` | onboarding: `repeating an answered step after a lost response does not move the resume point back` (+2) |
| Setup answers: null and missing are refused (`save_setup_step`) | `if not coalesce(valid, false)` → `if valid = false` | onboarding: `missing, null or malformed answers are refused and do not move the resume point` |
| Setup equipment unique (`save_setup_step`) | `and count(distinct e) = count(*)` removed | onboarding: same check |
| Preferences: nulls refused (`update_preferences`, two layered guards) | null-type key clause removed **and** `coalesce(valid,false)` → `valid = false` | onboarding: `preferences outside the contract are refused and change nothing` (+1) |
| Notifications merge key by key (`update_preferences`) | deep merge → replace | onboarding: `a partial notification change keeps the other notification and preference choices` |
| Legacy RPC records consent only for published versions (`activate_member`) | `where exists (… published_at <= now())` removed | onboarding: `the legacy onboarding RPC records no consent event for a version that was never published` |
| Consent events append-only (trigger) | `drop trigger consent_events_append_only` | onboarding: `consent events are append-only even for the service role` |
| Consent events cannot be truncated (trigger) | `drop trigger consent_events_no_truncate` | guards SQL: `consent events were truncated` (run when the check truncated inside its rolled-back transaction; the check now reads the trigger from `pg_trigger` instead, so it never locks the shared table, and a dropped trigger fails it the same way) |
| API roles cannot write consent events (grants) | `grant insert on public.consent_events to authenticated` | guards SQL: `authenticated has INSERT on public.consent_events` |
| Only published notices are listed (policy `notice_versions_read`) | `using (true)` | guards SQL: `anon lists a notice version published in the future` |
| A future notice is not current (`current_notice`) | `and published_at <= now()` removed | guards SQL: `a future terms version became current; strict activation accepted a terms version published in the future; …` |
| Banned or deleted account is `disabled` (`account_status`) | banned/deleted clause removed | guards SQL: `a banned account has status active, expected disabled` |
| Account status needs a live session (`account_status`) | session clause removed | identity: `a revoked session cannot read its account status` |
| Link guard covers accounts made outside Auth (`guard_identity_link`) | `and not exists (… profiles …)` removed | guards SQL: `a provider identity was added to an activated account without a link request` |
| No automatic merge (trigger `guard_identity_link`) | trigger dropped | providers: 8 of 17, incl. `a provider email that matches an existing account is not merged into it`, `an identity that belongs to another account is never moved to the caller` |
| Link request is per provider | `and provider = new.provider` removed | providers: `a request to link one provider does not allow linking another` (+4) |
| Link request is per provider account (subject) | `and subject = new.provider_id` removed | providers: `a request for one provider account does not allow linking a different account of that provider`, `while a link request is open, a sign-in with another provider account of the same email is still not merged` (+2) |
| Link request expires | `and expires_at > now()` removed | providers: `an expired link request is refused` (+1) |
| Only an activated member on a live session starts a link (`begin_identity_link`) | `not private.member_active()` removed | providers: `a signed-in account that is not activated cannot start a link` (+6) |
| Revoke only your own session (`revoke_session`) | `and user_id = auth.uid()` removed | identity: `a member cannot revoke another member's session` (+1) |
| List only your own sessions (`my_sessions`) | `where s.user_id = auth.uid()` → `where true` | identity: `the session list shows only the caller's live sessions and marks the current one` |
| Profile read needs a live session and an active account (policy `profile_read`) | reverted to `id=(select auth.uid())` | identity: 6 of 37 (disabled, deletion-pending, banned, revoked, revoked elsewhere, revoked from the list) |
| Ambiguous midnight starts at the first instant (`local_day_bounds`) | the original 20261202090000 body restored | AC16 SQL: `havana-midnight-twice: ["2026-11-01 05:00:00+00",…), expected [2026-11-01T04:00:00Z,…)` |
| A skipped local date is refused (`local_day_bounds`) | null-bound check → `if false` | guards SQL: `local_day_bounds gave bounds for a date Samoa skipped` |
| Display conversion is finite-only (`from_canonical`) | finite check removed | guards SQL: `from_canonical accepted Infinity` |
| Client: unverified email never reaches eligibility (`resumeStep`) | verification line removed (first round) | jest: `✕ resume step follows session, verification, activation and the server setup step` |

### Equivalent mutants (survived; recorded, not chased)

- `prefs-null-allowed` (only the null-type key clause removed) and `prefs-coalesce` (only `coalesce(valid,false)` → `valid = false`):
  the two guards are layered; each one alone refuses every JSON null (a null value makes its per-key check NULL, which
  `coalesce` turns into a refusal, and the null-type clause makes the whole check false). Removing both is killed (row above).
- `prefs-logger-unbounded` (`jsonb_array_length(loggerFields) <= 4` → `true`): entries must be unique and only four values
  exist, so no list the length check refuses gets past the uniqueness check.

### Not mutation-checked

The email rules in box 1 (confirmation before sign-in, 12-character passwords, single-use reset links, generic reset
answers) are Supabase Auth behaviour set by `supabase/config.toml` (S1). The suite asserts them on every run, and
`identity-suites.test.mjs` pins the two config values they depend on (`enable_confirmations = true`,
`minimum_password_length >= 12`). Refresh-token refusal after revocation is GoTrue behaviour (the refresh token goes with
the session row); `verify-identity.mjs` asserts it for each way of revoking.
