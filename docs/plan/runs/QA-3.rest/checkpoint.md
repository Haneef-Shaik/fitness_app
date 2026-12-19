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
1. Wait for chain (check /private/tmp/fitlog-qa3rest/evidence-logs/chain.log), copy results into docs/evidence/QA-3.rest/phone/ (summary.json, actions.json, contrast PNGs, device-settings logs; skip maestro.log if large).
2. a11y-audit.md dated section; README; handoff; reviewers on the docs/flow diff only; stop replay; confirm lock released and settings restored.
