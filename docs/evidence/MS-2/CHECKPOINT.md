# MS-2 gate evidence: checkpoint

Branch `plan/ms-2-gate-evidence`, fast-forwarded to `main` 83c2394 (the worktree started 40 commits behind), plus docs only.

## Done
- Both APKs built from 83c2394 (SHA-256 and sizes in README.md).
- Captures: gallery, member shell, staff shell as owner and as front desk, all in dark and light, all read.
- Test accounts and the disposable gym deleted through the API ("Cleaned run c73cc1b4").
- README.md written with findings and limits.

## Left
- `pnpm check` result line goes into the final report (the first run failed only on Prettier for the three .mjs files; they are formatted now).
- Shut down emulator `fitlog-ms2` (`adb -s emulator-5556 shell reboot -p`).

## Resume notes
- Only `adb -s emulator-5556`. Never bare adb kill/emu kill/pkill.
- `expo prebuild` rewrites `apps/mobile/package.json` scripts: `git checkout apps/mobile/package.json` before committing.
