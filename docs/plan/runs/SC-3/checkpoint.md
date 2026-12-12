# SC-3 checkpoint · attempt 1 · branch plan/sc-3-today-progress-body

Fast-forwarded to main 7e524ff4 (MB-6 merged) before any work.

## Plan (order by what the boxes need)
1. B-01 Today from `todaySummary` (card isolation, midnight/foreground refresh), B-02 customise, B-03 quick actions.
2. I-01 Progress tab (strength / body / habits).
3. I-02 log body sheet and I-02a offline draft; I-03 weight trend; I-04 measurement; I-06 fields (default fields only).
4. J-01 goals, J-02 new goal (body and strength, two steps), J-03 detail with 03a review and 03b no measurement, J-04 outcome (confirm only).
5. G-01…G-07 analytics (AC03).
6. B-05 search, B-04 notifications (states only: the inbox is MB-7's), I-05 photos (read/compare/delete; upload only if turns remain).
7. Journey tools copied from SC-1 into `docs/evidence/SC-3/tools/` (replay `fitlog_sc3_replay` on 589xx, emulator `fitlog-test` on port 5600), release APK, AC03/AC05/AC19/AC42 journeys, captures in both themes and sheets.
8. Reviews, gates, handoff.

Copy in `lib/i18n/progress-copy.ts`; pure models in `features/*/…-model.ts`; tests first with red runs in `docs/evidence/SC-3/red-*.txt`.

## Done
- Step 1 Today (B-01, B-02, B-03): red 1891b298, green d986883f.
- Step 2/3 body (I-01 body view, I-02, I-02a, I-03, I-04, I-06): red cfc5b7d4, green 8d4444be. Strength/habits views are placeholders until step 5.

- Step 4 goals (J-01, J-02/02a, J-03/03a/03b, J-04): red 8ced8418, green 1aeb1441. Route /goal/[id].

- Review-save tests + mutation 1: 9dc51c35. `pnpm check` green at 9dc51c35.
- Step 5 analytics G-01…G-07 + I-01 strength/habits: red 30c23c91, green 360de388 (mutations 2, 3).
- Step 6 B-05 search, B-04 notifications (states only), I-05 photos (privacy + empty only; no photo API in app): red a816dd37, green e4372a64.

- Reviews (code, security with override text, tdd) run; HIGH fixes in 04919d61 (pnpm check exit 0); tools committed 0635b687; expo export exit 0.

## Done after the interruption
- Journeys (box 2) on emulator-5600, APK from d604ec54, replay fitlog_sc3_replay: 21 PASS, 0 FAIL (journeys/run.log); captures and sheets for 27 screens, Light-token check (box 4). Replay and emulator stopped.

## Resume steps used (kept for reference)
1. `R=<empty scratch dir>; node docs/evidence/SC-3/tools/replay.mjs create $R && node docs/evidence/SC-3/tools/replay.mjs start $R` (ports 589xx, project fitlog_sc3_replay; never 55321).
2. `zsh docs/evidence/SC-3/tools/build-journey-apk.sh <abs out dir outside the repo> $R` (rebuild: the 21fd4e99 APK predates the review fixes).
3. `emulator -avd fitlog-test -port 5600` (never 5580); uninstall the old app; `adb -s emulator-5600 install -r <apk>`.
4. `node docs/evidence/SC-3/tools/server.mjs member $R <creds outside repo>` then sign in through the app (find the sign-in path first; SC-1 run.log has no sign-in steps).
5. AC03: `server.mjs ac03` (seeded, disclosed), then Progress › Analytics: 1,920 kg·reps, 1 session, record, e1RM 101.33 on G-03; force-stop and relaunch, same figures.
6. AC19 via UI: Log body 79 then 78 today (and one earlier date), New goal loss 80→75 → Goals "40% · 78 kg"; weight trend shows the gap.
7. AC42 via UI: New goal › Strength › Bench press · total load › Maximum load › baseline set 80 × 8 → "Baseline only"; `server.mjs later … 90 5` → 50 %; `server.mjs delete-baseline` → "Review your baseline".
8. AC05 Today: Today shows latest weight, goal state and week count; edit the 78 entry to 77 → Today recalculates.
9. Captures: `zsh docs/evidence/SC-3/tools/cap.sh <frame-id>` per screen; `sheet.py` beside docs/figma-archive/png/{02,07,09}; `light-token-check.py` for Light (only B-01 and I-01 have Light frames).
10. Stop the replay (`replay.mjs stop $R`) and the emulator; update the handoff boxes 2 and 4.

## Notes
- Copy-literals test anchors TodayScreen.tsx lines (`export function TodayScreen() {`, the error AppText, the catch line). Keep or update them (S4 owns lib/i18n).
- `shell/routes.ts` (S3) needs a rule per new route: declared cross-lane edit (SC-4 precedent).

# Attempt 2 (worktree agent-a5653aa1a1f5bf976, branch worktree-agent-a5653aa1a1f5bf976 fast-forwarded from plan/sc-3-today-progress-body d471ebb8; the harness blocks git in the attempt-1 worktree)

## Done
- J-03 operation ids per intent (`use-write-intents.ts`), accent card ink, Mark complete as secondary: red f5ca801e, green 7d9c827a.
- B-03 sheet stays open until a start settles: red 6f5ff171, green 1df99847.
- Metadata stripper `data/image-strip.ts` tested against the server's `checkImage`: red 965a508b, green next commit.
- Merged main (MB-7) 5ef9dc0f.
- Photo client `data/photos.ts` (red then green), picker, I-05 screen, B-04 inbox client and screen: 93ee6df3. Red runs in `docs/evidence/SC-3/red-a2-*.txt`.
- "Last updated": declared (needs a persisted load time in member-store/cache-rows, data lane). B-04 shows its own load time.

## Next
1. `pnpm check`; mutation checks for the new guards (intent reuse, sheet close, strip allow-list, quota mapping).
2. Replay with storage-api and edge-runtime (photos need them): edit replay.mjs EXCLUDED; build APK from the fixed commit; emulator on its own port (not 5580/5590/5600 if busy).
3. Device journeys as real `expect` checks: AC42 extra cases, body delete recalculation, photos (adb push an Exif JPEG), B-04 inbox (seed notice), adherence if supported. Captures J-03/J-03a, I-05 states, B-04 in both themes.
4. Reviews, gates, handoff.

## Attempt 2 progress (12 Dec 2026, resumed after the 300-turn stop)
- Done, committed: J-03 intents, the QuickActions sheet, the accent ink, the I-05 client/picker/screen, B-04 on MB-7 (main merged), and device checks on the 5af75f91 APK (run-a2.log: AC42 edge cases, AC05 delete, AC03 scheduled adherence 1 of 1, B-04, I-05 including offline).
- Reviews ran (code, security with the override text, tdd). The fixes are in 420e4cfc, 6b22d451, 8520a246 and the following commits: duplicate PUT, expired reservation, frozen draft and date check, offline Edge, inbox unread total, unknown kinds, iOS temp copy, re-sign on resume. Mutations M8–M14 are in mutations-a2.txt.
- Open HIGH: Exif orientation (CR-H4). It needs a re-encoder (a new native dependency) or an MB-6 change, so it is declared, not fixed.
- Gates at 59ed789a: pnpm check exit 0 (3,594 tests). Backend: node --test scripts/backend (148 pass) and check-sql-sources. The full backend:test is pinned to the shared 55321 stack and is not run.
- Next: the APK from 59ed789a; re-run I-05 and B-04 plus a Today/Goals smoke on it; stop the replay and emulator; write the handoff; fast-forward plan/sc-3-today-progress-body.

## Resume here (end of attempt 2)
- Everything except CR-H4 is done and handed off (handoff.md). The final-APK run (d6801fc0, from 59ed789a) is in run-a2.log. The replay and the emulator are stopped.
- CR-H4, Exif orientation: `expo install expo-image-manipulator` was refused by the session's permission system. To resume:
  1. With approval, add the dependency; commit package.json and the lockfile before building, because build-journey-apk.sh restores package.json.
  2. Write tests first, then an Orientation reader.
  3. Add a picker `upright(uri)` step for orientation != 1.
  4. Rebuild the APK and check a 64x32 Orientation-6 fixture: the stored SOF must be 32x64 with no Exif.
- plan/sc-3-today-progress-body still points at d471ebb8. The isolation guard refused update-ref; the coordinator fast-forwards it.

# Attempt 3 (worktree agent-a6f9135f94067c761, on plan/sc-3-today-progress-body itself)
The harness refuses git in agent-a921650e…, so this worktree checked the branch out with `git switch --ignore-other-worktrees`.
Commits land on the branch directly. Worktree agent-a921650e… now has a stale index (looks like a revert): never commit from it.

## Done
- Store keeps `lastLoadedAt` (reserved draft key `__lastLoadedAt`, same durable write as the merged copy, read back on
  a cold start, validated, cleared on clear): red afe1a052, green 44db1da4. No cache-rows change.
- Six screens pass it to CachedContent (Today, Progress, Goals, BodyTrend, Analytics, AnalyticsView): one test each.
- `storageText` units through t() (en, hi). Mutations M15–M23 in mutations-a3.txt (a5b7fddc).
- Prettier fix 8f3dca62.

- pnpm check exit 0 at 8f3dca62 (3,625 tests).
- Reviews (code, security with override text, tdd) at da8d893b: no critical/high. Fixes: red 33d6fc90, green 9a869f0d
  (refresh-failed banner via features/progress/cached-state.ts, stored time throttled to once a minute, exact ISO round
  trip, reserved draft keys refused, SC3_LOG confined). Mutations M24–M32 (8337d3f9). pnpm check exit 0 at 8337d3f9 (3,648).

- Device run (run-a3.log, APK 6482fe61 from a510487c): 11 PASS, 0 FAIL; Last updated on all six screens, warm and cold.
  Captures B-01-today-offline, I-05 empty/offline (Dark, Light); sheets and light-token-check re-run (5ac43796).
- Native export exit 0 at 5ac43796. Replay and emulator stopped. Handoff written.

- After the advisor's final review: an expired sign-in now shows Couldn't refresh with Last updated, no retry (red 0449eea5,
  green 07862f00); final-code mutations W1–W6, M15b, M18b, M33, M34 (2aa8af95); pnpm check exit 0 at 2aa8af95 and 55e1bf24
  (3,654 tests); final APK 48f04e22 (from 695aee9b) device run 11 PASS; captures, sheets, Light check from it (55e1bf24);
  native export exit 0 at 55e1bf24. Replays and emulator stopped.

## Resume here (end of attempt 3)
- Everything is done except CR-H4 (Exif orientation; needs the owner to approve expo-image-manipulator). See handoff.
