# Handoff — SC-1.review · Correction-on-conflict in the sync centre        attempt 1 · plan/sc-1-review · code at 00b2121c (APK build), docs after

**Outcome claimed.** The sync centre offers Apply as correction (through `store.applyAsCorrection`) beside Keep server for a stale set edit, set delete, finish or workout update. It is confirmed first and pressed once. It clears the item once decided, and a store refusal falls back to Keep server only with the reason. A set made stale only by another device's new set syncs with no review item. Both are shown on an Android release build.

**Scope kept.** Nothing under `apps/mobile/src/data/`, `packages/domain/` or `supabase/` changed. So `member-store.ts` is still 840 lines (not grown; its split is still open, see below), no SQL, no `backend:test`, and no security-reviewer run (the store, queue and account logic are not touched; the queue-never-crosses-accounts guard stays the store's own).

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| A set made stale only by another device's new set syncs with no review item (journey on an Android release build) | yes | **J4a**, `docs/evidence/SC-1.review/journeys/run.log` (the 11:05 run, load 6.2, on a second fresh replay and a new member; the 09:39 run also passed but started at load 10.7 and is marked not accepted): the phone logs set 1 online, goes offline, "another device" adds a set (`other-set`), the phone logs set 2 on its stale copy, goes online: server `in_progress 3 3` (both phones' sets plus the other device's), finish reaches the server (`completed 3 3`), the Sync centre says "All caught up." and shows neither Keep server nor Apply as correction. Release APK `fitlog-sc1-journey.apk` sha256 `804683bf…622f` built from clean tree at 00b2121c (app code unchanged since; later commits are evidence only), emulator-5700 (AVD copy of fitlog-sc6, Android 14), fresh disposable replay `fitlog_sc1r_replay` (608xx) with all 46 migrations (two fresh replays were used, see the run list). |
| A same-set conflict offers Keep server and Apply as correction through the MB-3.merge API, clears once decided, and never silently blocks Finish (journey and screen tests, strings through `t()`) | yes | **Screen tests** `apps/mobile/src/states/__tests__/sync-correction-screen.test.tsx` (real store, fake server): stale `set.edit`, `set.delete`, `session.finish` each offer both choices, confirm first (Cancel changes nothing), clear once decided and land the member's values on the server; Finish is saved locally and the item waits ("Finish is not blocked"); Keep server still works; all six refusal reasons (mocked) and four real ones (closed workout, missing workout, missing set, deleted set) show their sentence with Keep server only; an offline failure says "couldn't be applied" and keeps the button; Hindi. Also `sync-review.test.ts` (policy), `sync-centre.test.tsx` (component), `use-sync-decisions.test.tsx` (same-frame double press, stale question, reload line). **Journeys** (release APK, same run log): **J4d** a true same-set conflict (another device edits set 1; the phone edits the same set offline from History, Edit set): item "Set", both buttons, Apply as correction clears it and the server holds the phone's reps (10); **J4b** stale finish: Finish works offline, both buttons, confirm dialog, Apply clears, server `completed 2 2`; **J4c** refusal: the other device finished the workout, the store refuses (`workout-closed`), the screen says "This workout was finished or discarded on the server…", Apply is gone, Keep server clears it, server `completed 2 2`. Copy: `lib/i18n/logger-copy.ts`, ten new keys in en and hi (`satisfies` keeps parity; the copy-literal scan in `pnpm check` passes). |
| (card line) Cover rejected-by-server items as before | yes | `sync-review-screen.test.tsx` "a set the server rejects…" unchanged and green; `sync-centre.test.tsx` and `sync-review.test.ts` "does not offer it for a rejection". |

## Acceptance evidence
| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| AC14 | release APK, emulator-5700, fresh replay, 18 Dec 2026 | J2, J2b, J2c pass again on this build | `journeys/run.log`, J2 run 10:42 | no (not the last prover) |
| AC29 | same, plus jest | new set merges, no review item (J4a); same-set and finish conflicts offer explicit choices (J4b, J4d); refusal falls back (J4c) | `journeys/run.log`, screen tests | no |

## Gates
| Gate | Command | Result |
|------|---------|--------|
| always | `pnpm check` (at HEAD before the handoff) | exit 0 (coverage ratchet verified, typecheck, lint, domain tests, mobile jest, plan build --check) |
| native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | "Exported: .expo/export-native" |
| unit, this goal | `pnpm --filter @fitlog/mobile exec jest src/states src/lib/i18n` | 19 suites passed (states: 13 suites, 135 tests) |
| coverage of the touched files | tdd-guide run | about 97.6 % statements, 93.6 % branches, 100 % functions and lines before the hook test was added; the hook test covers the guard lines it listed |
| backend:test, SQL lint | not run | no change in `supabase/`, `packages/domain/`, `scripts/backend/` or `apps/mobile/src/data/` |
| Light theme | `python3 -I docs/evidence/SC-1.review/tools/light-token-check.py` | exit 0: 0 token-chain differences, 0 pixel failures (`light-token-check.txt`); Dark captures as negative control exit 1 |

**Journey runs, with load.** Every accepted run started below load 8, on the one APK (sha256 `804683bf…622f`), emulator-5700, Android 14. All are in `docs/evidence/SC-1.review/journeys/run.log` with their starting load (UTC clock in the log):
| Journey | Accepted run | Load at start | Replay |
|---|---|---|---|
| setup | 09:30 and 11:15 | 7.9, 5.5 | replay 1 / replay 2 |
| J1 | 11:03 | 3.7 | replay 2 |
| J2, J2b, J2c | 10:42 | 6.2 | replay 1 |
| J3a | 10:02 | 6.7 | replay 1 |
| J3c (retargeted) | 10:36 | 7.7 | replay 1 |
| J4a (box 1) | 11:05 | 6.2 | replay 2 |
| J4b | 09:43 | 7.3 | replay 1 |
| J4c (refusal) | 11:17 | 6.2 | replay 2 |
| J4d (same set) | 10:49 | 4.0 | replay 1 (uses a finished workout from J2) |

Not accepted, each marked in the log with its reason: the first J1 (load 9.0), J4a (10.7) and J4c (8.4) runs, which passed but started at load 8 or above (rerun below 8 on a second fresh replay and a new member); the J3c runs at 10:09 and 10:23 (the Confirm of Finish was lost or the screen read lagged while load rose to 25 to 31); one J3c attempt stopped at Train because the previous J3c leaves the server's workout active (housekeeping `other-finish`, in the log); the 11:09 J4c rerun, where the app was still in its offline back-off when the Sync centre was read, so no conflict was listed yet. After that `j4c` taps Sync now after opening the Sync centre (the only journey script change after the other runs). `run.log` therefore has FAIL lines from those runs only; every accepted run has none.

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| MB-3.merge | `applyAsCorrection` for stale set.edit/delete/finish/update; `CorrectionRefusedError` reasons | yes: used unchanged. Four reasons reproduced with a real store; `unsupported` and `not-stale` only mocked (the screen's gate never lets them through). |
| MB-3.merge | a set.commit with a new id merges on a stale base | yes (J4a: 3 sets, no item) |
| MB-3.merge review E | a finish queued behind a merged set is stale | not hit in J4a (the finish is made after the sync and reload); the case is J4b (finish made offline) and gets the correction |
| SC-1 | J1, J2/b/c, J3a, J3c | yes on the new build (J3c retargeted: both choices are now offered; the check changed from "Keep server only with hint" to "Apply as correction and Keep server, no Keep mine") |

## Mutation checks
`docs/evidence/SC-1.review/mutations.txt` (`tools/mutate.sh`): **19 of 19 killed**: kind gate, stale-base gate, `session.finish` not correctable, Keep mine for every review, one sentence for every refusal, `instanceof` branch removed, failure swallowed, wrong API called, confirmation skipped, busy never shown, refused item still offers Apply, refusal reason not shown, promise without a handler, Keep server enabled while busy, Finish blocked by a review, same-frame decide guard, question about a busy item, question about an item that left review, reload line cleared by another decision. "Killed" means the named test files failed; I did not check each failure's message. The red run before the code: `docs/evidence/SC-1.review/red-unit.txt` (23 failed), commit fae603d7; the component tests in `sync-centre.test.tsx` and the hook tests landed after the code, with mutation checks (tdd-guide noted this).

## Review findings left open
- medium (fixed): code-reviewer, one `reloading` flag shared across items. Now per item (`reloadingIds`), tested.
- low (fixed): refusal sentence now a polite live region; a question about an item that left review is no longer acted on.
- low · `use-sync-decisions.tsx`: a remembered refusal is never cleared for the life of the screen (until it remounts). Left: a refusal means the server's copy cannot take the change, and re-opening the screen asks again. Cheap to clear on the next sync if wanted.
- low · one global "couldn't be applied" line, not per item. Left: same as SC-1's Keep mine/Keep server behaviour.
- info · `apps/mobile/src/data/member-store.ts` is 840 lines (over 800): not touched. The split is open for S8 (MB-3.merge's note).
- info · tdd-guide, Hindi test checks the offer only; the six Hindi refusal sentences are covered by key parity, not by a screen test.
- Hindi copy is unreviewed (OW-13), as for all SC-1 copy.

## Left undone, and why
- No server-versus-local preview of the values in the confirm dialog: the review API says the screen should show the member the server's version, but that needs a new store read (S8). The dialog is a confirm only. Decision below.
- Figma-beside captures: none needed, no new surface was created (the same review row gains one button and its sentences). Dark and Light captures of the three changed states are in `docs/evidence/SC-1.review/captures/{dark,light}` (`L-07-sync-review`, `-correction`, `-refused`). I opened the L-07 sheet (`docs/evidence/SC-1/sheets/L-07-sync-review.png`, Figma Dark frame on the left): it is a different surface, a dialog "This workout changed on two devices. Which version should we keep?" with radio rows (This phone / Web) and one "Keep this phone's" button; it has no Apply as correction. The build's sync-centre row (Keep mine, Keep server) is what SC-1 accepted beside it.
- J4d needs a finished workout from J1/J2 on the same member; it is not self-contained.

## Found for other goals
- QA-3 (unblocked by this goal): the journeys here are the runnable base: `docs/evidence/SC-1.review/tools/journeys.sh` steps `j4a`..`j4d`, `server.mjs other-edit` (true same-set edit by another device).
- S8: split `member-store.ts` (review methods into their own module).

## Requests for other lanes' files
- S4 (`apps/mobile/src/lib/i18n/logger-copy.ts`): ten new keys in the sync-review block (`syncApplyCorrection*`, `syncReviewCorrectable`, `syncRefused*`), en and hi. SC-1 already put its sync keys in this file.
- S5 (`apps/mobile/src/features/settings/SyncScreen.tsx`): the decision logic moved into S3's `states/use-sync-decisions.tsx`; the screen is now wiring only (it passes the ids under review so a settled item is not asked about). No behaviour of the screen's other parts changed.

## Decisions forced (for the tracker decision log)
- Button wording (Momentum checked): the L-07 Figma frame words the device's side as "Keep this phone's" inside a two-radio dialog; the sync-centre row it is compared with has Keep mine / Keep server. The card and PRD 20.3 say "Apply as correction" (a reviewed new correction, not a plain keep), so the card's words win: "Apply as correction" (the card's words) and "Keep server"; "Keep mine" stays only for "another workout is active". The Momentum Figma has no frame for it, so the wording follows the card; the owner can rename in `logger-copy.ts`.
- Apply as correction asks for a confirmation (like Keep server) whose text says it replaces the server's version of this one change and leaves other server changes; no value preview (needs a store read).
- The correction is offered only when the item is a stale-base conflict of the four kinds (`refusedForStaleBase`, the store's own test, imported, so the two cannot drift); anything else shows Keep server only, as before.

## Traps hit
- The `rtk` hook rewrote some `cat`/`grep` Bash calls and the auto-mode check refused them; I used the Read tool and plain commands.
- `AppButton` swallows presses while `loading`, so a screen test cannot reach the hook's same-frame guard; it has its own hook test (`use-sync-decisions.test.tsx`).
- J3c leaves the server's workout active (Keep server restores it), which makes the next journey stop at Train; finish it from the server (`other-finish`) and relaunch before the next journey.
- The first red→green fix to the lint rule `react-hooks/refs`: refs read in closures created during render are flagged; the handlers read the ref only inside their own bodies.
- Resources stopped: emulator-5700, both replays (`supabase stop --no-backup`); the AVD copy `fitlog-sc1r` was deleted (copy `fitlog-sc6` again to rerun). A Gradle daemon (pid 38499, started 14:13, before my first build) is still running; it is shared with other agents' builds, so I did not stop it.
- A load-gated runner is needed: my wrapper first slept once and ran anyway, which started three runs at load 8 or above; it now refuses to start after the one wait.
