# SC-5 checkpoint (attempt 2, complete)

Branch `plan/sc-5-auth-onboarding`; main (a8e4ff3) merged by `93d437c`.

## State

- Boxes 1 to 3 met. Box 4 is NOT met: no Figma Light frame of any A-xx screen exists and a Light render needs a Figma edit; waiting for the owner's decision (options in `docs/evidence/SC-5/README.md` and the handoff).
- One clean full journey run J1 to J5 on the release APK built from `93d437c` (sha256 e46f42c4...): 74 PASS, 0 FAIL, `docs/evidence/SC-5/journeys-run.txt`.
- `pnpm check` exit 0 (2384 tests); native export exit 0; `apps/mobile/package.json` has no diff against main.
- Replay stack and mint server stopped (0 containers, 0 volumes). `emulator-5556` left running with the final APK.

## If resumed

Only the owner's box-4 decision is open. Do not change the goal status.
