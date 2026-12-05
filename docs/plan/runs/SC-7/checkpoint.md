# SC-7 checkpoint (attempt 1, branch plan/sc-7-system-states)

Entry gate: DS-4 Done (280b453). The worktree branched before DS-4 and DS-5 merged, so main (83c2394) was merged in.
Emulator `fitlog-test` was not running at start (adb devices empty): boot it before box 3.
Emulator rule from the orchestrator: a second agent drives `fitlog-ms2` on `emulator-5556`. Every adb, emulator and gradle-install step here uses `adb -s emulator-5554` explicitly. Never bare adb, `adb kill-server`, `adb emu kill` or pkill.
AC31: SC-7 is not the last prover (SC-6, QA-3, QA-4 follow), so the evidence goes in the handoff only.
`apps/mobile/src/data/` (MemberProvider raw e.message, bare spinner) belongs to S8: request in the handoff, do not touch.

## Plan (tests committed before implementation, each step committed)
1. support-reference helper and ErrorState (L-03)
2. CachedContent and OfflineBanner with Last updated (L-02a)
3. NotFound (L-04) and SessionExpired (L-05); +not-found.tsx adopts it
4. PermissionPrimer store and component (L-06), fake gateway only, no new native dependency
5. Conflict (L-07) and Maintenance (L-08)
6. Sync centre (L-02b); SyncScreen adopts it and stops rendering o.error raw
7. States gallery behind EXPO_PUBLIC_KIT_GALLERY, release build, capture both themes
8. Reviews, gates, handoff

## Done so far
- merge main 83c2394
- step 1 error state, step 2 cached content done (tests then code, mutation-checked)
- step 3 not found and session expired done; StatePanel got icon/announce overrides; +not-found.tsx adopts NotFoundState
- step 4 permission primer done (fake gateway only, no native dependency); Not now = a no (decision to record)
- step 5 conflict and maintenance done; kit types accept explicit undefined for testID/actionLabel/onAction
- step 6 sync centre done; SyncScreen adopts it; lastUpdated passed as null (the store keeps no last-synced time; request for S8)
- step 7a StatesGallery + root layout gate EXPO_PUBLIC_KIT_GALLERY=states done in code and tests; NEXT: release build (ANDROID via -s emulator-5554 only), capture both themes into docs/evidence/SC-7/, then step 8 (reviews, pnpm check, native export, handoff)
- reviews run (code, security, tdd): fixes committed, pnpm check exit 0 (75 suites, 1845 tests), native export exit 0 (normal bundle: 'new row violates' marker 0; flagged control: 1). NEXT: gradle release build with EXPO_PUBLIC_KIT_GALLERY=states (running, JAVA_HOME=/opt/homebrew/opt/openjdk@17), install with adb -s emulator-5554, run docs/evidence/SC-7/capture-states.sh, README, handoff. Emulator fitlog-test is booted on 5554 by me (process qemu -avd fitlog-test -port 5554); stop it only with 'adb -s emulator-5554 emu kill' at the very end if wanted.
- DONE: release APK built from bb680dc, captures committed (d4e443f), handoff written. Remaining: advisor check, final commit. Emulator fitlog-test (5554) left running by me.
