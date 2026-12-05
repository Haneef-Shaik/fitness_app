# SC-4 checkpoint (attempt 1, branch plan/sc-4-food-screens)

Resume from the first unchecked step. Commit after each.

- [x] 0 entry gate, Figma frames saved
- [x] 1 data layer
- [x] 2 all twelve screens with tests, three sub-agent reviews, findings fixed, pnpm check green
- [x] 3 release build from bff0b58 (sha256 55d3a594...), journeys diary, food (AC15), recipe PASS on emulator-5554
- [x] 4 box 3 symptoms investigated: offline-relaunch.test.ts reproduces each (3 tests; they pass, and fail when the cache restore is disabled). The pre-relaunch screenshot draft-offline.png already showed the label typed into the Calories field: a script mis-tap, not a product bug. journey offline rewritten to verify field values and scroll
- [x] 5 capture.mjs now uses `cmd uimode night` (MS-2 method), skips and logs unreachable screens; merged main (6402cc8)
- [ ] 6 (in progress) final APK from 6402cc8 (apk4), run-all.sh, README in docs/evidence/SC-4, reviews on the new delta, pnpm check, expo export, handoff. Final APK from the final commit, rerun `zsh docs/evidence/SC-4/tools/run-all.sh <scratch outside repo>`; ledger rows AC04, AC15, AC18 only if SC-4 is the last prover

Evidence: docs/evidence/SC-4/runs/2026-12-06 (logs, dark screens), tools in docs/evidence/SC-4/tools.
