# Handoff — QA-3.rest · Member core: the scenarios an agent could not finish in QA-3        attempt 1 · plan/qa-3-rest · HEAD see the final message

**Outcome claimed.** Partial. The replay-side proof for AC15, AC16 time zone, AC30, AC32 worker crash and AC29 (server rules) is done and passes, with
mutation checks. **No box is fully met**: every phone check is unrun because the reference phone was asleep behind a six-digit PIN lock screen for
the whole session (polled four times), and an agent does not guess or change a lock. Nothing was installed on the phone or changed.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| AC15, AC16 time zone, AC30 export and erasure, AC32 worker crash and AC29 on two devices each pass on a replay and, where a screen shows it, on the phone | **no** (replay halves yes; every phone half no) | Replay: `docs/evidence/QA-3.rest/replay/` — `verify-snapshots.txt` (6 checks), `verify-timezone.txt` (7; new), `verify-account.txt` (13), `verify-erasure.txt` (11), `verify-worker-crash.txt` (4; new, real `kill -9`), `verify-set-merge.txt` (15, AC29 server rules). Mutants: `timezone-mutations.txt` (5 of 5 caught), `worker-crash-mutations.txt` (A, B, C caught, each on its own assertion). Phone: not run. AC29's phone plus second-client conflict-review journey has no script yet |
| Android accessibility on the phone (Reduce Motion, denied permissions, daylight contrast, new-password keyboard, TalkBack), each in a dated section of `a11y-audit.md` | **no** | not run; `a11y-audit.md` not touched. The owner's TalkBack yes (19 Dec, in my task) is on record here, nothing was switched |
| Cold start measured n of 30 direct and with the proxy; fixed if the app | **no** | not measured. Harness support built and tested (`--network direct`). A lead from QA-3's proxy log is in `docs/evidence/QA-3.rest/README.md` "Cold start": all requests finish within about 2.4 s of the first, then 19 s with no request, so the wait is client-side, not the proxy; unproven |
| `docs/evidence/QA-3.rest/README.md` lists every scenario and check with its result | **yes** | `docs/evidence/QA-3.rest/README.md`: each item passed, or "not run (phone locked)" with its reason. Not "accepted": nothing there is accepted, they stay open |

## Acceptance evidence
| Ledger row | Run | Result | Evidence | Row written here? |
|------------|-----|--------|----------|-------------------|
| AC15, AC16, AC29, AC30, AC31, AC32, NF-12, DEC-12, PD-03, AC05 | replay only, 19 Dec 2026, `fitlog_qa3rest_replay` 632xx | partial, replay halves pass | `docs/evidence/QA-3.rest/replay/` | no (QA-4 is the last prover) |

## Gates
| Gate | Command | Result |
|------|---------|--------|
| Everything | `pnpm check` | exit 0 (final tree; an earlier run failed only on Prettier formatting of five new files, fixed) |
| Native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir /private/tmp/fitlog-qa3rest-export` | `Exported: /private/tmp/fitlog-qa3rest-export` (no app code changed in this goal) |
| Node tests | `node --test scripts/backend/*.test.mjs scripts/journeys/*.test.mjs` | 369 tests, 369 pass, 0 fail |
| Auth config | `node scripts/backend/check-auth-config.mjs` | `auth config ok: 9 test numbers, only in supabase/config.toml; none in the production settings` |
| Replay suites (own replay) | `node scripts/backend/<suite>.mjs /private/tmp/fitlog-qa3rest/replay http://127.0.0.1:63221` | snapshots 6, account 13, erasure 11, timezone 7, worker-crash 4, set-merge 15: all pass |
| Journey harness mutants | `journey-harness-mutations.txt` | M1 device allowlist, M2 direct only with CS, M3 direct reverse target: all caught by named tests |
| Device journeys | none | not run (phone locked) |
| `pnpm backend:test` | not run | defaults to the shared 55321 stack. No migration or domain change here |

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| QA-3 | journey stack and replay tooling (`stack.mjs`, phone wrapper) | Yes: replay created and started with them (Storage on needed a start list of my own) |
| QA-3 | existing backend suites `verify-snapshots`, `verify-account`, `verify-erasure`, `verify-set-merge`, `account-worker` run on a replay | Yes, all pass here on my own replay |
| QA-3 README "Not covered on the phone" | export "needs the worker (not on a replay)" | The worker does run on a replay (library, now also a process); the account suite builds the bundle |

## Mutation checks
`replay/timezone-mutations.txt` (m1 date recompute, m2 instant shift, m3 zone rewrite, m4 body local_date, m5 set instant: all caught; m1 and m4 only by the Los Angeles zone, because 20:00Z on 10 Dec is the same date in Kolkata and Auckland). `replay/worker-crash-mutations.txt`: A (bundle written twice, unique constraint dropped) caught by "exactly one bundle", B (completing an erasure deletes others' food favourites) caught by "another member's data is untouched", C (step hook after the step) caught by "objects not yet deleted". An earlier B (body entries) was killed by a timeout, not the isolation assertion: replaced. `journey-harness-mutations.txt`: M1 to M3. Not mutation-checked: the live-lease second worker guard (no mutant of the lease check was tried).

## Review findings left open
code-reviewer, security-reviewer, tdd-guide ran (Sonnet). Fixed: CLI refuses 553xx (and test), atomic hold marker, job-id check on the hold, mutant B, trap in `crash-mutate.sh`, temp dir removal, vacuous diary assertions, `local_date` check, two extra crash points (export built, tombstone appended), live-lease check, guard in verify-timezone, Prettier.
- MEDIUM · `docs/evidence/QA-3.rest/tools/phone-run.sh` Play Protect watcher polls the UI every 4 s whenever Maestro is not running, which would load the phone during the 30 cold starts; it should be stopped after the install. Not changed (inherited from QA-3, unused here); fix before the cold-start run.
- LOW · neither new suite is wired into a replay gate (`pnpm backend:test:replay:*`); `verify-timezone` has its shared-stack refusal untested (running it with no arguments would use 55321, so it was not run). Request to the backend lane.
- LOW · the CLI worker has no parent-death exit and no try/catch around the loop; no unit test for the `leaseSeconds` and `onStep` options beyond the crash suite.
- LOW · the diary and the phone's own reads in `verify-timezone` go through the REST/RPC layer, not the app's screens.
- LOW · the phone hardware serial is again in a tracked file (`tools/phone-run.sh`), as in QA-3's.
- LOW · `a11y-audit.md`, the ledger and the tracker were not touched.

## Left undone, and why
All phone work (phone locked): AC15 phone edits, AC16 time zone on the phone (and whether `adb` can change the zone without root: unknown), AC30 request and download on the phone, AC32 phone half, AC29 phone plus second client (a script that drives the app's own conflict review does not exist), Reduce Motion, denied permissions, daylight contrast, new-password keyboard, TalkBack, and the cold-start measurement and any fix. Per standing rules the phone was not retried by another route. Resume from `docs/plan/runs/QA-3.rest/checkpoint.md`; the owner or whoever starts the next session must leave the phone unlocked and awake (the session then needs one clean build of the final HEAD and one chained script under one lock).

## Found for other goals
- Cold start: see the README lead; the 19 s is app-side or device-side, not network, from QA-3's own proxy log.
- Backend lane: wire `verify-timezone` and `verify-worker-crash` into `replay-account.mjs` suites (they use `account-worker-cli.mjs`).

## Requests for other lanes' files
- `scripts/backend/replay-account.mjs`: add the two new suites to `REPLAY_SUITES`.

## Decisions forced (for the tracker decision log)
- TalkBack: the owner answered yes on 19 Dec 2026 (stated in this goal's task) to switching it on for a run and restoring it; OD19-TB in the tracker should be recorded as allowed. Not edited here.
- A locked phone (PIN) stops a device session; there is no sanctioned way for an agent to wake it. The owner must unlock it before the next phone session.

## Traps hit
- `phone-run.sh` reports "phone is locked: not ready" correctly; the screen sleeps again within seconds because stay-awake is 0 outside a run.
- A suite run with no arguments targets the shared 55321 stack: I did not run `verify-timezone` that way (auto mode refused an attempt to; nothing ran).
- `node` exits 0 when a "wait for ever" promise leaves nothing on the event loop: the hold needs a timer or the worker never waits to be killed.
- A mutant that makes a job fail is killed by a timeout, which proves nothing about the assertion you meant to test.
- Replay left running at the end? No: stopped (see the final message). Phone lock released, no app on the phone.
