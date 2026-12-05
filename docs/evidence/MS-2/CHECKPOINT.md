# MS-2 gate evidence: checkpoint

Branch `plan/ms-2-gate-evidence`, fast-forwarded to `main` 83c2394 (the worktree started 40 commits behind).

## Done
- AVD `fitlog-ms2` created from the installed android-34 google_apis arm64 image, booted on port 5556.
- Scripts written: `build-apks.sh`, `seed-users.mjs`, `cleanup-users.mjs`.
- Test accounts seeded (credentials only in the session scratchpad, never committed).

## Next
1. Builds (gallery, then app) via `build-apks.sh`; record SHA-256 and sizes.
2. Capture script, then captures: gallery, member shell, staff shell (owner, manager, front desk), both themes.
3. README, `pnpm check`, cleanup of test users, shut the emulator down.

## Resume notes
- Run `node docs/evidence/MS-2/cleanup-users.mjs <creds>` if the creds file survives; otherwise delete users named `ms2-evidence-*@example.invalid` through the auth admin API.
- Only `adb -s emulator-5556`. Never bare adb kill/emu kill/pkill.
- `expo prebuild` rewrites `apps/mobile/package.json` scripts: `git checkout apps/mobile/package.json` before committing.
