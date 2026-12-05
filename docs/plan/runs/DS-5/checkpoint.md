# DS-5 checkpoint (attempt 1, branch plan/ds-5-shell-navigation)

## Done
- Entry gate: DS-4 Done. Branch renamed, main merged (0858124), `pnpm install --frozen-lockfile` done.
- Facts gathered from the real repo (not memory):
  - Expo SDK 57.0.34, RN 0.86.3. Every Expo SDK 57 podspec says `:ios => '16.4'`; generated Podfile and Xcode project: 16.4.
  - Android: RN `gradle/libs.versions.toml` minSdk 24, target 36, compile 36. Merged release manifest (`./gradlew :app:processReleaseMainManifest`, JDK 17) shows `minSdkVersion=24`, `targetSdkVersion=36`.
  - PRD DEC-12 target Android 10 (API 29) / iOS 16. Android 10 holds (24 <= 29). iOS 16.0 does NOT: floor is 16.4.
- Local `apps/mobile/android` and `ios` from `expo prebuild` are gitignored; `expo prebuild` rewrites apps/mobile/package.json scripts (revert with git checkout if rerun).

## Plan (steps)
1. Native floors: scripts/native-versions.cjs + test + architecture record section + ledger row.
2. Shell: src/shell tabsFor + staff action matrix + tests; wire both layouts; Gym tab + Join gym.
3. Deep links: pure resolver (identity, tenant, consent, entitlement) + ShellGate + tests.
4. Reviews, gates, handoff.

## Next
Step 2 (shell tabsFor + layouts). Step 1 done: record 004, script, test, evidence/DS-5, ledger row DEC-12 (MS-2) written pass.
