# SC-2 evidence

Release APK `fitlog-sc2-journey.apk`, sha256 `9bb360ea828fc7db5c98defd688c63875677f8d9a4a40f5271b3409705b5f7da`, built from commit `3088816a` (main merged in, SC-1.review and MB-3.fast included) by `tools/build-journey-apk.sh`. It runs on emulator-5710 (AVD `fitlog-sc2`, a fresh copy of `fitlog-sc6`, Android 14, Asia/Kolkata, clock 18 Dec 2026) against a disposable replay `fitlog_sc2_replay` (ports 609xx; the database is on 60925 because 60922 refuses connections on this Mac). The shared 55321 stack is never touched.

- `journeys/run.log`: every run with its reason. Runs before 11:39 were on an earlier APK (765fd095) and are kept for honesty. The accepted runs are the three passes under the lines `== FINAL evidence runs` (11:39, 12:18 and 12:40, all on the merged-tree APK, each journey starting below load 8). The third pass holds the last runs of `ac15x` and `ac38x`; the earlier passes hold `ac02`, `ac15`, `ac38`, `e10`, the tour and the sheets, with the harness fixes named in the pass headings. A lost tap or failed capture is followed by its rerun.
- `journeys/*.png`, `*.txt`: screenshots and screen-text dumps taken by the journeys.
- `captures/{dark,light}/`: the same screen in both themes (the app follows the system theme; `tools/cap.sh` flips night mode, so the React state is kept).
- `sheets/`: Figma Dark (archive PNG in `docs/figma-archive/png`, the Figma subscription has ended) beside Build Dark and Build Light. 30 sheets.
- `light-token-check.txt`: the Light captures against the Momentum Light tokens (0 token-chain differences, 0 pixel failures). `light-token-check-negative-control.txt`: the Dark captures against the Light tokens fail (59), so the check can fail. The Figma file has no Light frames for these screens, so Light is checked by tokens, as SC-1 and SC-5 did.
- `mutations.txt`: 16 guard mutations, all killed (`tools/mutate.sh`).

## Journeys (steps in `tools/journeys.sh`, server side in `tools/server.mjs`)
| Step | Member seed | What it proves |
|---|---|---|
| `ac02` | two completed chest workouts (-9 d, -3 d) and a draft with 100 x 1 | History lists two workouts and not the draft; Previous by muscle finds the latest earlier one without a date; Repeat names the source set and date of every set with a valid delta; Compare; the draft is untouched on the server |
| `ac15` | one completed workout from the programme at 60 kg | programme edited to 80 kg in the UI; history still shows 60 kg; the new workout starts from 80 (server `rx` 60 vs 80) |
| `ac15x` | a custom exercise "Journey cable fly" used by a completed workout | the exercise edited in the UI is a new server version (v2, renamed); the completed workout and the server snapshot stay v1; archived in the UI; history still shows it |
| `ac38` | programme planned today, plus a missed day yesterday | Counts toward offers Today, Missed, Unscheduled; Missed start completes yesterday, today stays planned; Missed is no longer offered (no double completion); "Counts toward 17 Dec 2026" and "Completed late" in schedule; delete resets the day to missed and unlinked and Missed is offered again |
| `ac38x` | same | "Another device" (the harness, as the same member, through `apply_operation_v1`) completes the missed day first; the phone, which has not synced, then starts and finishes its own workout for the same day: the server refuses the phone's create ("Occurrence changed; review selection", 40001), exactly one workout holds the day, and the phone shows its workout with "Needs review" (`ac38x-02-sync-centre.png`); the other device then deletes its workout and the day is missed and free again on the server and on the phone after a relaunch |
| `e10` | bare | log a set, force-stop, relaunch: Today and Train offer Resume, the logger shows the set, finish completes on the server; also the E-02 session list and E-12 plates |
| `tour`, `sheets` | bare, ac02 | the remaining screens, sheets and dialogs for the Dark and Light captures |

## Relink: no server path
AC38's "relink" has no server command in this repo. Searched: `supabase/migrations/*.sql`, `apps/mobile/src/data/*.ts` and `packages/domain/src/*.ts` for `relink`, `link_session`, `link_occurrence`, `reassign` (no match outside tests). The session commands that exist are `session.create` (the only place `occurrenceId` is accepted, guarded by `occurrenceRevision`), `session.update`, `session.finish`, `session.correct`, `session.delete` and `session.restore`. So a relink cannot be run; what exists (link at start, refusal when the day changed, delete resets the day) is run in `ac38` and `ac38x`.

## Captures that are not Figma pairs
`F-03-session-detail-late` and `E-10-recovery-after-kill` have no separate Figma frame (variants of F-03 and E-10). The `ac38x` screenshots show the concurrent outcome and have no Figma frame. The capture `L-07-concurrent-occurrence` (run.log 12:49:55) is the Train hub, not the sync centre, because the journey opened it from the Train tab; it is evidence only and is not in the sheets or the Light-token check.
