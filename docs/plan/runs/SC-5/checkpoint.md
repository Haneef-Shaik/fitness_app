# SC-5 checkpoint (attempt 3, complete)

Branch `plan/sc-5-auth-onboarding`; main (`02c94c8`) merged by fast-forward.

## State

- Boxes 1 to 4 met. Box 4 was reworded on 6 Dec 2026 after the owner accepted Dark-only Figma partners: each sheet shows Figma Dark, Build Dark and Build Light, and the Light build is checked against the Momentum Light tokens by `docs/evidence/SC-5/tools/light-token-check.py` (output `docs/evidence/SC-5/light-token-check.txt`: 0 token differences, 141 of 141 pixel rows pass at a tolerance of 2 per channel).
- One clean full journey run J1 to J5 on the release APK built from `93d437c` (sha256 e46f42c4...): 74 PASS, 0 FAIL, `docs/evidence/SC-5/journeys-run.txt`. The `02c94c8` merge changed no app code, so it was not re-run.
- Gates are recorded in the handoff (Attempt 3). `apps/mobile/package.json` has no diff against main.
- Replay stack and mint server stopped (0 containers, 0 volumes). `emulator-5556` left running with the final APK.

## If resumed

Nothing is open. Do not change the goal status; that belongs to the verifier and integrator.
