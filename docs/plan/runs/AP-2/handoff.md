# Handoff — AP-2 · Edit a past session (F-04)        attempt 1 · plan/ap-2 · HEAD in the result block

**Outcome claimed.** A finished workout is edited on a new F-04 screen as a draft (load and reps per set, remove or put back a set) that is saved as the existing `set.edit` / `set.delete` commands: its start, end, local date, pauses and duration never move and it stays finished (only Change times moves them), and the saved result states the recomputed volume, set count and best e1RM. AC17 was run through the UI on an Android release build on the owner's phone; see "Device" for what that run does and does not cover.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| A test edits a session from three days ago: its start, end and duration are unchanged unless explicitly corrected | yes | `apps/mobile/src/features/training/__tests__/session-edit-screen.test.tsx` "removes the strongest set and edits another: start, end and duration stay, it stays finished, and the records recompute" (the F-04 screen on the real member store over a workout whose clock is three days on; asserts start, end, local date, pauses, duration, status `completed`, no `session.correct`, only `set.delete` + `set.edit` queued). `session-edit-apply.test.ts` "keeps start, end, local date, pauses and duration, and the workout finished, whatever it saves" and "keeps the pauses and the duration of a workout that had a pause" (non-empty pause). "has no time field: only Change times on the workout page moves the times". The explicit correction is MB-4's `history-corrections.test.ts` ("correctWorkoutTimes: the explicit correction"), unchanged. `pnpm --filter @fitlog/mobile exec jest src/features/training/__tests__/session-edit` gives 61 passed. |
| AC17 passes through the UI on an Android release build, and analytics and PRs recompute (test) | yes | Phone, final code: release APK `3ea98bb11de618dac2f53ecc13cd286fe74ea3ecddddbb3e103cf735ecb79a47` (built from a9a98f93; the later commits are test, docs or tools only, except 83ffa9c6, see Update), OnePlus CPH2381 (Android 14), replay `fitlog_ap2_replay`, run by `tools/phone-run.sh ... setup ac17` and logged in `docs/evidence/AP-2/journeys/run.log` (host load 2.2 at the start). The clean run in the log has 14 PASS lines and no FAIL (the one FAIL line above it is the first, abandoned attempt on the old APK): the server before (3 sets, best e1RM 120, 30 min, completed) and after (start, end, local date, pauses unchanged, 30 min, completed, strongest set deleted, set 3 at 6 reps, best e1RM 116.666667), the Saved card ("Volume 2,040 kg·reps to 980 kg·reps", "Working sets 3 to 2", "Barbell bench press best e1RM 120 kg to 116.67 kg"), the workout page "2 working sets · 30 min", the exercise page "Your best: e1RM 120 kg" before and "116.67 kg" after, Cancel on the delete dialog keeps the draft, Back with unsaved edits asks "Leave without saving?" and Keep editing returns to the draft. Both themes: `captures/dark|light/*.png` and `sheets/*.png`; `light-token-check.txt` ends "token chain differences: 0; pixel checks failed: 0"; the negative control `light-token-check-dark-negative-control.txt` (the Dark captures checked as if Light) fails, as it must. Tests of the recompute: `session-edit-model.test.ts` "outcomeOf (AC17)", `session-edit-apply.test.ts` "recomputes the records from what is left (AC17)", the screen tests. The first by-hand run (`device-journeys.md`, APK c6b93fdb…, earlier code) stays as history. |

## Acceptance evidence
| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| AC17 | release APK 3ea98bb1… (final app code) on the OnePlus CPH2381 against replay `fitlog_ap2_replay`, 19 Dec 2026; jest on the real store | pass for AP-2's part: delete the strongest set and edit a set of a three-day-old workout; recompute; timestamps unmoved | `docs/evidence/AP-2/journeys/run.log` and `*.png`, `captures/`, `sheets/`, `light-token-check.txt`, tests above | no (not the last prover: QA-3 and QA-4 follow) |

## Gates
| Gate | Command | Result |
|------|---------|--------|
| Whole check | `pnpm check` after the leave guard (app code final) and again at the last commit (see Update) | exit 0: coverage ratchet, touched-format, typecheck, lint, mobile jest 246 suites / 4639 tests, domain tests, `plan:build --check` |
| Native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | "Exported: .expo/export-native" |
| Backend | not run: nothing under `supabase/`, `packages/domain/`, `scripts/backend/` or `apps/mobile/src/data/` changed (`git diff main...HEAD --stat`); no migration, so no replay mutation of SQL and no SQL lint | n/a |
| Own tests | `jest src/features/training src/lib/i18n` | all pass; en/hi key parity by the spread of `session-edit-copy.ts` |
| Release APK | `tools/build-journey-apk.sh` | built from the branch four times (sha256 of the one used for the first run above: c6b93fdb…; the later builds f274c278… and 5715cf85… carry the later layout and lint fixes) |

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| SC-2 | F-03 page, `EditSetScreen`, `TrainFrame`, `useAction`, the 19.3 frame | yes; F-03 only gained one button, EditSetScreen is untouched (still the route for timed and distance sets) |
| MB-4 | `set.edit`/`set.delete` on a completed workout; `trainingRecords`; times never move except `session.correct` | yes: the phone run read the server back; the store tests are `history-corrections.test.ts` |
| MB-3.merge / AP-1 | store API; `member-store.ts` at 924 lines | not touched (no line added or removed); the file is still over its limit, see "Found for other goals" |

## Mutation checks
`docs/evidence/AP-2/tools/mutate.sh` → `docs/evidence/AP-2/mutations.txt`: 23 mutants, 23 KILLED (first run 19 killed, 4 survived: timed work edited as reps/load, Save with nothing changed shows Saved, Save offered with nothing changed, invalid sets not marked; tests added, second run 23 of 23). They include: untouched load recomputed (kg drift in pounds), pound load not converted, removed set not removed, unchanged set sent as an edit, invalid draft partly saved, running or deleted workout saved or opened through F-04, removals or edits not sent, retry measured against the half-saved state, bin and Put back do nothing, Edit workout opens the wrong screen.

## Review findings left open
Code review (no critical or high): fixed the medium (Try again re-sent a stale draft; it now reads the latest draft through a ref) and lows 2, 3, 5, 6, 8 (untouched rows follow a sync; functional state update; strict number syntax so `1e2`/`0x10`/signs are invalid; the saved result in the member's unit; the row wraps instead of squeezing at large text). Open:
- (closed) leave guard: added in a9a98f93 (`use-leave-guard.ts`, a `beforeRemove` listener, dialog "Leave without saving?", 5 tests, a mutant that drops `disarm()` before `router.replace` is killed, and checked on the phone). Review of that commit: no critical or high; open lows: pressing Back while a save is in flight can leave a held event that is dropped when the Saved card replaces the dialog; `off` is sticky if the dispatched navigation is cancelled by another listener; (the dialog's primary button was "Discard changes": fixed in 83ffa9c6, see Update).
- low · `SessionEditScreen.tsx` · "Delete workout" on F-04 deletes without warning that the draft has pending edits (it has its own confirmation). Kept because Figma F-04 has it.
- low · 200% text was NOT checked on the device: `settings put system font_scale` is refused for the adb shell (WRITE_SETTINGS not granted) and I changed no permission. The row wraps by design (`flexWrap`); QA-3 covers large text.
- low · `typed()` reads a comma as a decimal point, so "1,000" is 1.000 (same as the existing set screen's `num`); documented in the model.
Security review (no critical, high or medium; no SQL in the diff; privacy override text supplied): lows left: `SessionEditRows.tsx` inputs have no `maxLength` (the schema bounds the values, the server is the boundary); `tools/server.mjs` guards the replay by `supabase status` rather than `replay.mjs`'s `guard()`; `tools/build-journey-apk.sh` runs `git checkout -- apps/mobile/package.json`.
TDD audit: test-first was not followed for the model, screen and F-04 states (the code and its tests landed in one commit c9e7fdf2; the apply tests came next); no red run is recorded. The answer is the mutation evidence above (23 mutants, four of them found surviving and then killed). Gaps listed by the audit and not added: a timezone/midnight case, bodyweight (null load) edits through the screen, a pound member typing a load through the screen (covered at model level only).

## Left undone, and why
- **200% text on the phone** (see above): not feasible without a permission change.
- **"Add set" on F-04** (it is in the Figma frame): `private.apply_set_commit` refuses a workout that is not in progress (`Workout is no longer active`), so adding a set to a finished workout needs a server change (migration, replay, security review). Not in the card's boxes; left for another goal.
- **Planned credit in the banner copy**: the banner says what Figma says; occurrence credit does not change with a set edit (it depends on the workout's date, which F-04 never moves).

## Found for other goals
- `member-store.ts` is 924 lines (limit 800). A behaviour-neutral split (review/correction methods, onlineWrite/onlineDelete, manage commands) is still wanted; I added no line to it.
- "Add set to a finished workout" server command (see above).
- Hindi in `session-edit-copy.ts` is unreviewed (OW-13).
- `use-leave-guard.ts` is a reusable `beforeRemove` guard for other unsaved editors. The phone has no lock enforcement: MB-1.offline's `journey.sh` ran on the phone without taking `/private/tmp/fitlog-phone.lock` for about 50 minutes while I held or waited for it, and one of my runs briefly drove its app (`com.fitlog.app.mb1o`) by mistake before I stopped (taps only inside the foreground app, a few navigation taps; nothing typed).

## Requests for other lanes' files
- Shell lane: `apps/mobile/src/shell/routes.ts` gained `personal('/session-edit')` (route-table test passes).
- S4: `lib/i18n/en.ts` and `hi.ts` spread `session-edit-copy.ts` (same pattern as `manage-copy.ts`).
- SC-2 file edited minimally: `features/training/history/SessionDetailScreen.tsx` (one "Edit workout" button); `__tests__/train-states.test.tsx` (F-04 rows in the 19.3 tables).

## Decisions forced (for the tracker decision log)
- F-04 edits sets as a draft saved together (Figma), not set by set with a 10-second Undo; timed and distance sets keep the old per-set screen (reached by "More details").
- A past edit has no time field; the only way to move times stays Change times (PRD 8.1).
- The saved result is a card on F-04 (volume, sets, best e1RM before and after, kept times) rather than a toast; it is the visible proof that records recompute.

## Traps hit
- Babel's object spread reads a getter once, so a test double built as `{...fixture, get data() {…}}` served stale data; use `Object.defineProperties`.
- The fake server in `outbox-world.ts` does not model `session.delete`, so a `sync()` after a delete restores the workout in the cache; the delete test asserts the queued command, not the settled copy.
- `pnpm check` fails fast at touched-format on `.mjs` evidence tools; prettier them. `react-hooks/refs` forbids writing a ref during render.
- Google's "Save password" prompt appears after sign-in on the phone (a system window, invisible to uiautomator, sometimes late); the journey presses Back while the app has no focus so the synthetic password is never stored. After a reinstall Android may restore the app's saved sign-in, and a member's onboarding progress is kept server-side, so `setup` now answers whichever screen shows until Today appears. Onboarding screens differ from AP-1's script (Finish, not Skip; "Full gym" toggles).
- A background command that outlives 180 s is moved to the background by the tool; `( … ) &` with output redirected is the reliable way to run the Gradle build.

## Update after the review of this handoff (19 Dec, 02:00 IST)
- **Box 2 is partly met.** The first phone run used APK c6b93fdb… (built from b0f4b753). App code changed after it: 672f2515 (row layout: the bin stays on the set's line) and 72856e92 (the latest draft is kept in an effect, which changes how Try again reads it). `device-journeys.md` says "app code identical to 357a7413 plus test-only commits": that is true of b0f4b753 only, not of HEAD. The APK for the final app code is `f274c278dedce466294e53f25b88e437597ff7dc98b9bbb57922d29c490aeee2` (built from 72856e92; later commits are docs and tools). It has never been installed.
- **The only remaining step** is the scripted run on that APK: `tools/phone-run.sh <replay dir> <creds> <apk> setup ac17` (it takes the phone lock, waits for host load below 8, installs under `com.fitlog.app.ap2journey` after uninstalling any earlier copy, compares the server state before and after, takes the Dark and Light captures, and uninstalls the app on exit), then `python3 -I tools/sheet.py`, `python3 -I tools/light-token-check.py > light-token-check.txt` and its negative control with `dark`. The replay is stopped: recreate it with `tools/replay.mjs create|start <empty dir>` and seed with `tools/server.mjs member`. I waited for the lock for about 2 hours in total and a script of mine waited a further 40 minutes; `/private/tmp/fitlog-phone.lock/owner` still named `sc1perf-implementer-50665` (owner file written 00:18 IST). I did not touch that lock. My stale app was uninstalled from the phone afterwards (own application id), the replay is stopped and no container or volume of it remains.
- **Commit trailers.** Commits from `chore(AP-2): replay, seed and device tools` up to `fix(AP-2): keep the latest draft…` and the docs commits in between lack the `Co-Authored-By` trailer (they were made before I added it to every message); history is not rewritten. Later commits carry it.
- **Mutation results** (`mutations.txt`) were produced on b0f4b753; the only app-code change since is the ref-in-effect move (72856e92) and the row-width change, neither touching a mutated guard.

## Update after the phone run (19 Dec, 04:30 IST)
- **Box 2 is met** (see the table). Final commit list: leave guard a9a98f93, test hardening, tools, then this evidence commit; the result block has the HEAD.
- Phone etiquette: the lock was taken by `phone-run.sh` (owner `ap-2-implementer-a5695e7783c3c2a88`) and released on exit each time; my app `com.fitlog.app.ap2journey` is uninstalled; the system "stay on" and the colour theme were restored (the theme is `no`, as before my first run). An earlier attempt the same night failed because of my own script (the save-password window and a half-onboarded member), a second run overlapped by mistake with MB-1.offline's unlocked journey and I stopped it; none of those runs changed the AC17 member (they only logged in and onboarded). `journeys/run.log` and `captures/` were reset before the clean run, so they hold only that run.
- The replay `fitlog_ap2_replay` is stopped at the end of this session.

## Update: leave dialog answers swapped (owner coordinator's request, no new phone run)
- 83ffa9c6: in "Leave without saving?" the primary (lime) button is now "Keep editing" and "Discard changes" is the secondary one. `Dialog` (shared UI) gained an optional `onDismiss` so the back gesture on this dialog keeps editing instead of discarding; existing callers are unchanged (`overlays.test.tsx` "sends the back gesture to onDismiss..."). Test first: "makes the safe answer the primary button: Keep editing first, Discard changes second" failed red, then green; "the back gesture on the dialog keeps editing; it never discards" fails if `onDismiss` is removed (checked). `pnpm check` exit 0 and the native export succeeded after it. The phone captures of the dialog (`captures/*/F-04-leave-guard.png`, `sheets/`) and the APK 3ea98bb1 show the old button order; the run was not repeated, as agreed. Shared-lane note: `apps/mobile/src/ui/Dialog.tsx` was touched (one optional prop).
