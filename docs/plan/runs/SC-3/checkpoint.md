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

## Next
- Step 7 journeys: copy SC-1 tools, replay fitlog_sc3_replay on 589xx, APK, emulator fitlog-test on 5600, AC03/05/19/42, captures both themes.

## Notes
- Copy-literals test anchors TodayScreen.tsx lines (`export function TodayScreen() {`, the error AppText, the catch line). Keep or update them (S4 owns lib/i18n).
- `shell/routes.ts` (S3) needs a rule per new route: declared cross-lane edit (SC-4 precedent).
