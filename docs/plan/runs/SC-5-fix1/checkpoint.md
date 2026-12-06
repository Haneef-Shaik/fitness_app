# SC-5-fix1 checkpoint

Follow-up fix, no board card. Branch `plan/sc-5-fix1-offline-cold-start` from main 98ffcc8. Own replay `fitlog_sc5_replay` (569xx) from the scratchpad dir `sc5fix1-replay`; emulator-5556 was already running (leave it running).

- [x] Orientation.
- [x] Step 1: temporary capture build, reproduced, real error recorded (`docs/evidence/SC-5-fix1/captured-real-errors.md`). Root cause: `isNetworkFailure` did not match `Error: fetch failed: java.net.ConnectException ...` (Expo native fetch wrapped by PostgREST). Marker and `deviceAdmits` were fine. Also found: a hanging backend (paused kong) gave an endless "Checking your account" (no timeout).
- [x] Step 2: red tests (commit `test(SC-5-fix1)`), then fix (commit `fix(SC-5-fix1)`): status-based classifier, `loadAccountSnapshot` copies the response status onto the error, 10 s deadline in the gate.
- [x] Fix APK built from the fix commit (sha256 93ec4fde...).
- [x] Step 3 (done, see the handoff): `journeys-offline.sh` (running; output in the scratchpad `journeys-offline-run1.txt`), then SC-5 J1 to J5 on the fix APK (needs `scripts/backend/fake-oidc-mint.mjs` running; the SC-5 journeys overwrite `docs/evidence/SC-5/captures`, restore with `git checkout -- docs/evidence/SC-5/captures`).
- [x] Step 4 (done, see the handoff): mutation checks (`node docs/evidence/SC-5-fix1/mutations/mutate.mjs`), reviews (code-reviewer, security-reviewer with the QA-2 text, tdd-guide, each model sonnet), gates (`pnpm check`, native export), handoff, teardown (`replay-auth.mjs stop`, prove 0 containers and 0 volumes of mine; leave emulator-5556 running).

Known and out of scope (to the handoff): an expired access token plus offline makes `getSession` return null, so an offline cold start more than an hour after the last online use shows AuthFlow (node reproduction only; `MemberProvider.tsx` is the data lane's).

Traps: the SC-5 journeys script writes into `docs/evidence/SC-5/captures`; the Bash tool refuses shell functions and compound commands, so multi-step device sequences go in script files; never pipe journey output through `tail` (the output file stays empty).

Final state: handoff written, gates green (`pnpm check` exit 0, 129 suites, 2559 tests; native export exit 0), replay stopped with 0 containers and 0 volumes left, emulator-5556 left running.
