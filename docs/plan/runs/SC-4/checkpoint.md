# SC-4 checkpoint (attempt 1, branch plan/sc-4-food-screens)

Resume from the first unchecked step. Commit after each.

- [x] 0 entry gate, Figma frames saved
- [x] 1 data layer
- [x] 2 all twelve screens with tests, three sub-agent reviews, findings fixed, pnpm check green
- [x] 3 release build from bff0b58 (sha256 55d3a594...), journeys diary, food (AC15), recipe PASS on emulator-5554
- [ ] 4 offline-relaunch draft journey (box 3): FAILS (diary not shown after offline relaunch; restored draft had label but blank Calories). Investigate, fix, rebuild, rerun `journey.mjs offline`
- [ ] 5 theme captures (box 4): capture.mjs fails at a Back tap on the Appearance path; fix, run capture.mjs dark and light, compose.py, README with deviations
- [ ] 6 final APK from the final commit, rerun `zsh docs/evidence/SC-4/tools/run-all.sh <scratch outside repo>`; ledger rows AC04, AC15, AC18 only if SC-4 is the last prover

Evidence: docs/evidence/SC-4/runs/2026-12-06 (logs, dark screens), tools in docs/evidence/SC-4/tools.
