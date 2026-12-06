# MS-2 gate evidence: checkpoint

Branch `plan/ms-2-gate-evidence` = `main` b4a6e7e (merged, no rewrite) plus docs only.

## Done
- Both APKs rebuilt from b4a6e7e (SHA-256 and sizes in README.md).
- Captures: gallery, member shell, staff shell as owner and as front desk, all in dark and light, all read.
- Test accounts and the disposable gym deleted through the API ("Cleaned run 68e2639c").
- README.md written with findings and limits; code and security review findings applied or listed.
- Emulator `fitlog-ms2` powered off.

## Left
- Nothing. The final report carries the `pnpm check` result line.

## Resume notes
- Only `adb -s emulator-5556`. Never bare adb kill/emu kill/pkill.
- `expo prebuild` rewrites `apps/mobile/package.json` scripts: `git checkout apps/mobile/package.json` before committing.
