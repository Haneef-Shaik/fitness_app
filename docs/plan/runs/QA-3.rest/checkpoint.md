# QA-3.rest checkpoint (attempt 1, 20 Dec 2026, phone unlocked)

Replay: `fitlog_qa3rest_replay` (632xx, dir /private/tmp/fitlog-qa3rest/replay; if down: `node docs/evidence/QA-3.rest/tools/replay.mjs start <dir>`).
Phone: unlocked by the owner; always take `/private/tmp/fitlog-phone.lock` (owner id qa-3-rest-implementer-a5e4516d4cf4c5f6e), run via `docs/evidence/QA-3.rest/tools/phone-run.sh`.

## Done
- Replay halves: AC15, AC16 time zone, AC30, AC29 server rules, AC32 worker crash, all pass with mutants (see README).
- Cold start: the ~19 s was the harness (a synchronous probe loop starved the in-process fault proxy). Fixed in `scripts/journeys/cold-start.mjs` and `run.mjs`; `--network direct` added.
- App cold-start work, committed: account_status and profiles read together; `loadProfile` getUser and profiles read together; gym roles and consent asked at sign-in (`shell/access-prefetch.ts`). Trial numbers (dirty trial builds, not evidence): reference profile p50 5.56 s -> 4.38 s, direct p50 ~3.99 s; budget 3.5 s p95 NOT met. What is left, from traces: about 1 s between Today's first JS commit and the first visible frame (native tabs mount / first native paint), plus network time at the reference profile (gate 1.4 s).
- Phone facts: `adb shell settings put global|secure` is refused (WRITE_SECURE_SETTINGS), so Reduce Motion and TalkBack go through Settings screens (`tools/device-settings.sh`, tested apply and restore, all values verified restored). `service call alarm 3` changes the system time zone without root (tested, restored). TalkBack answers only to a double tap (`tools/double-tap.mjs`) and has no spoken-text log.

## Done on the phone (clean APKs of 3a472a9e, 20 Dec)
- Evidence runs, chain at /private/tmp/fitlog-qa3rest/evidence (+ evidence-logs): e1 RM+AC01 pass (Reduce Motion on, restored); e2 TB, PERM, CT, RC pass; e3 RC at 200% text pass; e4 MST pass, MSG failed at ms-g-3-units (flow waited for Save preferences, which sits below the fold when the phone zone differs; flow fixed to wait for "App language"), MSF running; e5 = CS at the default reference profile n=30; chain2 then runs e6 CS direct, e7 MSG under Pacific/Kiritimati, e8 MSG in the normal zone.
- Phone halves not written: AC15 edit after use, AC30 export/erasure screens, AC32 worker kill on the phone, AC29 two clients (replay halves pass; say "not run on the phone" honestly).

## Next
Nothing runs. All evidence is copied into docs/evidence/QA-3.rest/phone. Remaining (not done): cold start budget work, phone halves of AC15, AC30, AC32, AC29. Replay stopped, lock released.

## Attempt 1 continued (20 Dec, after merge of main c89cb45b)
Coordinator: box 3 is now measurement + cause (met); budget is QA-3.cold. Remaining: box 1 phone halves. Plan:
1. WK journey (AC30 + AC32): worker down -> export requested from Settings (pending state) -> set logged -> worker (account-worker-cli, hold hook) started, kill -9 mid job, restart -> export ready once; same for erasure -> refused, signed out. Worker as a `{ module }` step.
2. AC15 journey: reuse MST/MSF seeds; edit exercise + food, old values stay.
3. AC29 journey: phone offline through proxy; device B = node client direct to the replay with the member token; same-set edit conflicts (Keep server run, Apply as correction run); new sets merge by design; SW covers queues across accounts.
4. Box 2 gaps vs card wording: sign-in contrast capture, logger contrast accepted (P4), AC31 chain log set/food after denial, RM steady-screen steps, TalkBack unrun parts as accepted findings carried by QA-4.
5. App assets changed by the merge (DS-6): rebuild clean APKs of final HEAD, rerun e1/e2/e3/e9 + new journeys; gates; reviewers; stop replay; restore checks.

## Resume point (20 Dec, after the 300-turn stop)
All box-1 phone journeys pass on trial builds (WK, SN, CK, CC; PERM chain, CT with sign-in screens, RM steady steps). Clean APKs of 676194c9 are at /private/tmp/fitlog-qa3rest/h-apk and h-apk-fs2 (dirty false). Evidence chain /private/tmp/fitlog-qa3rest/final-chain.sh writes /private/tmp/fitlog-qa3rest/ev2 (+ ev2-logs/chain.log): f1 WK pass, f2 CK pass, f3 CC failed once (Save tap missed; flow fixed, rerun), f4 SN pass, f5 RM failed (toggle missed; retry loop added in device-settings.sh, rerun), then f6 a11y, f7 RC at 200%, f8/f9 cold start, f10/f11 time zone.
To do: rerun f5 RM+AC01, f3 CC, f2 CK, f1 WK (final code) after the chain; copy ev2 into docs/evidence/QA-3.rest/phone (exclude maestro.log, screen-hierarchy, commands.json); README, a11y-audit, handoff; gates (pnpm check, native export, node tests, check-auth-config); stop replay; release lock.

## Attempt 2 (20 Dec 2026)
Done: cold-start text, logger contrast (CL), control edges, operator link (RL), mutant D, other-lane files, TalkBack removed (owner skip), gates, reviews. Phone restored, replay stopped, lock released. Nothing left to resume except the final commit and hand-back.

## Attempt 3 (20 Dec 2026)
Done: logger contrast fixed in the app (`ui/selection.ts`) and re-measured on the phone (9.12:1), measurer reads highlight glyph pixels, final-build runs i1 CL, i2 RL, i3 CT under the wrapper, generate_link accepted finding, TalkBack tools removed, README and audit hygiene, reviews. Phone restored, lock released, replay stopped. Nothing left to resume except the hand-back.
