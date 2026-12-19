# Handoff — QA-3.rest · Member core: the scenarios an agent could not finish in QA-3        attempt 1 · plan/qa-3-rest · HEAD in the final message

**Outcome claimed.** Partial. Replay halves pass with mutants caught; on the phone, Reduce Motion, AC31 permissions, daylight contrast,
the new-password keyboard (100% and 200% text), TalkBack (by double tap) and the time zone journeys pass on clean builds of `3a472a9e`;
the cold start is measured (n=30 each) and **its budget is not met** (Today p95 4.69 s at the reference profile vs 3.5 s). The phone halves of
AC15, AC30, AC32 and AC29 were not run.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| AC15, AC16 time zone, AC30 export and erasure, AC32 worker crash and AC29 on two devices each pass on a replay and, where a screen shows it, on the phone | **no** (all replay halves yes; AC16 phone half yes; AC15, AC30, AC32, AC29 phone halves not run) | `docs/evidence/QA-3.rest/replay/` (snapshots 6, timezone 7, export 13, erasure 11, worker crash 4, set merge 15); phone zone journeys `phone/e4-timezone`, `e7`, `e8` |
| Android accessibility on the phone, each result in a dated section of `a11y-audit.md`: Reduce Motion, AC31, daylight contrast, new-password keyboard normal and 200%, TalkBack | **yes**, with limits stated in the section: TalkBack speech is not captured (no log on this phone), contrast is a capture at room light, not sunlight | `docs/evidence/a11y-audit.md` "20 Dec 2026: QA-3.rest"; runs `phone/e1`, `e2`, `e3`, `e9` |
| Cold start measured on the phone (n>=30, direct and proxied); fix app or harness; Checking your account <= 10 s, Today p95 <= 3.5 s at the reference profile, first tab tap registers | **no** | Measured: reference p50 4.54 s, p95 4.69 s; direct p50 3.91 s, p95 4.26 s; 0 failures in 30 each (`phone/e5`, `e6`). The 19 s gap was the harness (fixed). App work (prefetch, parallel reads) cut about 1.2 s but p95 is still 1.2 s over, and direct is also over, so it is app start-up cost. "Checking your account" never above 4.7 s. First tap not measured on its own |
| `docs/evidence/QA-3.rest/README.md` lists every scenario and check with its result | **yes** | `docs/evidence/QA-3.rest/README.md` |

## Acceptance evidence
| Ledger row | Run | Result | Evidence | Row written here? |
|------------|-----|--------|----------|-------------------|
| AC15, AC16, AC29, AC30, AC31, AC32, NF-12, DEC-12, PD-03, AC05 | replay `fitlog_qa3rest_replay` and CPH2381 (Android 14), clean journeys builds of `3a472a9e`, 20 Dec 2026 | partial: replay halves, AC16 and AC31 on the phone pass; AC15, AC29, AC30, AC32 phone halves not run; cold start budget not met | `docs/evidence/QA-3.rest/` | no (QA-4 is the last prover) |

## Gates
| Gate | Command | Result |
|------|---------|--------|
| Everything | `pnpm check` | exit 0 on the final tree |
| Native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir /private/tmp/fitlog-qa3rest-export` | `Exported: /private/tmp/fitlog-qa3rest-export` |
| Node tests | `node --test scripts/backend/*.test.mjs scripts/journeys/*.test.mjs` | 403 tests, 403 pass, 0 fail |
| Jest | `src/shell src/data` | all green (prefetch tests: 8 + 6 + early-read tests) |
| Auth config | `node scripts/backend/check-auth-config.mjs` | `auth config ok: 9 test numbers, only in supabase/config.toml; none in the production settings` |
| Replay suites | `node scripts/backend/<suite>.mjs /private/tmp/fitlog-qa3rest/replay http://127.0.0.1:63221` | all pass (earlier in the session; no backend file changed since) |
| Device journeys on the phone | `zsh docs/evidence/QA-3.rest/tools/phone-run.sh ...` | e1 RM+AC01 pass; e2 TB, PERM, CT, RC pass; e3 RC at 200% pass; e4 MST, MSF pass and MSG failed (flow, fixed); e7 MSG pass in zone Pacific/Kiritimati; e8 MSG pass in the normal zone; e9 CT rerun pass; e5, e6 CS n=30 |
| `pnpm backend:test` | not run | targets the shared 55321 stack; no migration or domain change |

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| QA-3 | journey stack, replay tooling, phone wrapper | Yes, extended (device settings, modes, redacted logcat) |
| QA-3 | the 19 s cold start gap is the app | **No**: the gap was the harness (a synchronous probe starving the in-process fault proxy) |

## Mutation checks
`replay/timezone-mutations.txt` (m1 date recompute, m2 instant shift, m3 zone rewrite, m4 body local_date, m5 set instant: all caught; m1 and m4 only by the Los Angeles zone, because 20:00Z on 10 Dec is the same date in Kolkata and Auckland). `replay/worker-crash-mutations.txt`: A (bundle written twice, unique constraint dropped) caught by "exactly one bundle", B (completing an erasure deletes others' food favourites) caught by "another member's data is untouched", C (step hook after the step) caught by "objects not yet deleted". An earlier B (body entries) was killed by a timeout, not the isolation assertion: replaced. `journey-harness-mutations.txt`: M1 to M3. Not mutation-checked: the live-lease second worker guard (no mutant of the lease check was tried).

Added this session: `journey-harness-mutations.txt` (M1 to M3) and unit tests whose mutants were shown red (for example dropping `stepProblems.push(...measured.problems)` in the contrast step fails `run.test.mjs`). **One of those mutations was committed by mistake in `3a472a9e`** (`if (false)` on the contrast step's retry pause and its "kept changing" failure); `run.test.mjs` "a contrast step on a real picture that is different every time" caught it at the final gate; restored in a later commit, and the contrast evidence rerun (`e9`).

## Review findings left open
code-reviewer, security-reviewer and tdd-guide ran twice (Sonnet); critical and high: none. Fixed: TalkBack unnamed-control check could never fire, early roles dropped on sign-out and refusal, restore taps limited to system screens, fresh reset mail only, large text is one line, logcat redacted, vacuous `signed_out` assertion.
- LOW · `scripts/backend/account-worker-cli.mjs:15-25` shared-stack guard is a denylist (refuses 553xx only); an allowlist of replay ports would be safer.
- LOW · `docs/evidence/QA-3.rest/tools/device-settings.sh` the pending settings file's values reach `adb shell` without validation (needs write access to /private/tmp).
- LOW · `scripts/journeys/contrast.mjs:79` one-line text 24 to 40 dp tall gets 3:1, so some body text in padded chips is measured leniently (the tree has no font size); `textContrasts` carries an unused `large` field.
- LOW · `scripts/journeys/recovery-link.mjs:50-61` one transient mail-server error aborts the 30 s wait.
- LOW · hardcoded phone serial `f24d6dbc` in the tools (already tracked on main); stale-lock pid check; the RM journey itself does not assert the scales (the wrapper log shows them).
- LOW · `verify-timezone` and `verify-worker-crash` were wired into `replay-account.mjs` (see requests) but not run through MB-7's own `verify`.

## Left undone, and why
- Cold start budget: Today p95 4.69 s at the reference profile vs 3.5 s (direct 4.26 s). Remaining cause from traces: about 2.2 s from JS load to the first Today commit and about 1 s more to the first visible frame (native tabs mount). One follow-up box: "start-up work in the shell (bundle size, native tab bar first paint) to reach p95 <= 3.5 s, or the budget is reset by the owner".
- First tab tap after launch: no dedicated check (indirect only).
- Phone halves of AC15 (edit exercise and food after use), AC30 (Settings export request, download, erasure), AC32 (worker killed while a set is logged), AC29 (phone plus a second client offline, conflict review): no flows written.
- TalkBack: spoken text and Log set by gesture not recorded.

## Found for other goals
- The reset-password deep link is checked only through the app's own PKCE request, not an admin-generated link.

## Requests for other lanes' files
- `scripts/backend/replay-account.mjs` (MB-7's): I added `'verify-timezone'` and `'verify-worker-crash'` to `REPLAY_SUITES` after `'verify-inbox'` (pure wiring) and updated `replay-account.test.mjs`. Please confirm or revert; the suites were run on my own replay, not through MB-7's replay.

## Decisions forced (for the tracker decision log)
- TalkBack: owner yes (19 Dec) used; it was switched on for one run and restored (read back).
- `adb shell settings put` is refused on this phone: Reduce Motion and TalkBack are driven through Settings screens.
- Cold start budget decision: reach 3.5 s with start-up work or relax the budget.

## Traps hit
- `adb shell settings put global|secure` is denied (WRITE_SECURE_SETTINGS); the system time zone can be changed with `service call alarm 3`.
- A mutation check that is interrupted before its restore leaves the mutant in the tree: check `git diff` and grep for `if (false)` before every commit.
- Screenshot and view tree taken at different moments of a moving screen give false 1.00:1 contrast results; wait for two matching captures.
- A synchronous probe loop in a process that also hosts the fault proxy starves the proxy and shows up as an app slowdown.
- The units flow waited for a button below the fold when the phone's zone differs from the account's.
- Replay stopped at the end; phone lock released; settings read back as before (see `phone/*/device-settings.log`).
