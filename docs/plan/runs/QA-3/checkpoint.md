# QA-3 checkpoint (attempt 1, 19 Dec 2026, after the third interruption)

Box by box: see `docs/plan/runs/QA-3/handoff.md` (written, final apart from the LT run28 and MST/SW run29 results and the gate lines).
Met: 3, 4, 5, 6, 7, 9 (run27 default suite 3 of 3). Partial: 1, 2, 8 (remainders need a security setting, a second device, the worker or a recovery link).
Evidence: `docs/evidence/QA-3/` (README.md is the index; runs/ has every pruned run folder).

State when written:
- Phone: chained wrapper `scratchpad/chain2.sh` is running run28 (LT at 200%, `--only LT`) then run29 (MST, SW) under the lock (owner `qa-3-implementer-a02906719b6280fd9`); the wrapper releases the lock, restores stay-awake and uninstalls `com.fitlog.app.journeys` itself. Do not kill it (its trap acts on the lock by owner name).
- Replay `fitlog_qa3_replay` (629xx) is running; stop with `JOURNEY_PORT_BLOCK=629 JOURNEY_PROJECT_ID=fitlog_qa3_replay node docs/evidence/QA-3/tools/replay.mjs stop /private/tmp/fitlog-qa3-replay`.
- APKs: normal `/private/tmp/fitlog-qa3-apk3/...`, 200% `/private/tmp/fitlog-qa3-apk-200d/...` (temp, untracked).
- Gates on the tree before runs 28/29: pnpm check 277 suites 5046 tests green; native export ok; `node --test scripts/journeys` 126 pass.

Next: when run28 and run29 finish, prune (`tools/prune-run.sh`), commit, fill README `TBD-LT`, fill handoff `GATES_PLACEHOLDER`, stop replay, SubagentHandback.

FINAL (end of this stretch): all device runs done (27 suite, 30 LT, 29 SW, 31 MST pass), gates green, replay stopped, phone lock released, no app on the phone. Only the handoff report remains (delivered through SubagentHandback).
