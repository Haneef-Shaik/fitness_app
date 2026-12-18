# Handoff — SC-1 · Live logger hero loop        attempt 1 (narrowed, amended four-box card) · plan/sc-1-logger-loop · see the commit that adds this file

**Outcome claimed.** The Momentum logger loop (E-03 set pad, E-04 rest, E-11 record, E-08 complete) runs over the real member
store, with a durable write before any feedback and one set per double tap. The sync centre lists review items with Keep server
everywhere, and with Keep mine only where the MB-3 review API can honour it (otherwise a hint). Finish is never blocked.
The tap-to-durable p95 (now SC-1.perf) and full conflict choices (SC-1.review) are out of scope by D20 to D22.

**Final build.** After the verifier's pass, main brought MB-3.merge: on the server, a new set now merges onto a workout that
changed elsewhere instead of raising a review. That change, the Metro cache key and the backwards-clock guard changed the
build, so the release APK was rebuilt from a clean tree at 0d91a44e and J3a and the retargeted J3c were run again on it.
Later commits touch only docs: `git diff 0d91a44e HEAD -- apps` is empty.
- J3a and J3c are the 08:49 run on 18 Dec, `run.log` from line 788, against a fresh replay with all 46 migrations including
  20261218090000_mb3_set_merge. Each journey started below load 8, and no tap was lost.
- J1, J2, J2b and J2c are the 07:50 run, from line 613, on the f66dfe8f APK. The app code they drive has not changed since
  then, apart from the backwards-clock guard (a gap below 0 no longer holds the footer) and the Metro cache key; neither
  touches their path.
- The 08:39 run was not accepted: other agents pushed the load to 28 and a tap was lost. Its reason is in the log.

**Merge prerequisites (other lanes' files in this diff, see the requests below):** S4 i18n spread (`en.ts`, `hi.ts`), S5
`SyncScreen.tsx` wiring, DS-3 test selectors, and the Platform `metro.config.js` cacheVersion (now in the diff).

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| Screen tests cover data, empty, offline, pending, durable, synced and rejected states, and every string goes through `t()` | yes | `apps/mobile/src/features/training/logger/__tests__/logger-screen.test.tsx` has 24 tests. They cover the seven states plus rest, a double tap in flight, a superset double tap, retry with the same mutation id, a second set with a new id, a double tap on End rest, the footer window edges (999 ms ignored, 1000 ms acts), Keep going's double tap, records, finish, discarded, Hindi and not found. Also the `logger-model`, `live-record`, `set-draft` and `tap-timing` tests, and `apps/mobile/src/states/__tests__/sync-review*.ts(x)`. All copy is in `lib/i18n/logger-copy.ts`; the copy-literal scan in `pnpm check` passes. The Hindi is unreviewed (OW-13). |
| AC01 and AC14 pass through the UI on an Android release build (journey runs linked in the handoff) | yes | `docs/evidence/SC-1/journeys/run.log`, the 07:50 run (18 Dec) from line 613. Release APK `fitlog-sc1-journey.apk` sha256 `24d1a689…f439`, built at f66dfe8f with `tools/build-journey-apk.sh`, on emulator-5590 (AVD fitlog-test, Android 14), against a fresh disposable replay `fitlog_sc1_replay` (58521) and a new synthetic member. J3a and J3c were rerun on the 0d91a44e APK; see "Final build". **J1 (AC01):** the first set reaches the server; the finished screen shows; the server holds `completed 2 2` with the typed `60x8 62.5x8`. **J2, J2b, J2c (AC14):** an offline double tap then a kill and relaunch gives `in_progress 1 1`. A lost response (force-stop 0.3 s after an online double tap) gives `2 2`. An online double tap gives `3 3`, and the finish reaches the server as `completed 3 3`. Every PASS line is a server check; the screenshots are beside the log. The first attempt's runs are kept in `journeys-earlier-build/`. |
| A set the server rejects, or a conflict from another device, is listed in the sync centre with Keep server, and with Keep mine wherever the MB-3 review API can honour it (otherwise a hint); it never silently blocks Finish and clears once decided (journey on an Android release build) | yes | The 08:49 run (18 Dec, `run.log` from line 788), on the 0d91a44e APK against a replay with all 46 migrations. **J3a:** a workout is started offline while another device has one active. Finish works while the item waits ("Saved on this device…"). The sync centre offers Keep mine and Keep server; Keep mine clears the item ("All caught up.") and the server holds the phone's workout as `completed 1`. **J3c**, retargeted for MB-3.merge: on main's server an offline new set now merges, so J3c finishes the workout offline after another device has added a set. Finish works offline. The sync centre lists the item with Keep server and the hint, not Keep mine. Confirming clears it, and the server's copy stands (`in_progress 2 2`). The screen test does the same with a stale set edit (`sync-review-screen.test.tsx`). Rejected items are covered by `sync-review-screen.test.tsx`. |
| Each screen sits beside its Figma Dark frame in `docs/evidence/SC-1/` with Build Dark and Build Light, and the Light build is checked against the Momentum Light tokens (owner-accepted method, as SC-5) | yes | `docs/evidence/SC-1/sheets/*.png` (E-03, E-03 offline, E-03 review, E-04, E-11, E-08, L-07) show the Figma Dark archive frame, Build Dark and Build Light. All were recaptured in the 07:50 run, with every capture checked to be in its theme. `docs/evidence/SC-1/light-token-check.txt` comes from `python3 -I docs/evidence/SC-1/tools/light-token-check.py`: 0 token-chain differences, 0 pixel failures, exit 0. The Dark captures used as a negative control exit 1, as they should. The earlier E-03 finding (surfaceHigh delta 5, 12 Dec) was not a screen deviation: that "light" capture was a Dark frame taken before the theme flip landed on a loaded machine. `cap.sh` now retakes a shot until the wanted theme shows. The method was not loosened. |

## Acceptance evidence
| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| AC01 | release APK (f66dfe8f) on emulator-5590, fresh replay, 18 Dec 2026 | pass (J1) | `docs/evidence/SC-1/journeys/run.log` | no (MS-5 is the last prover) |
| AC14 | same | pass (J2, J2b, J2c) | same | no |
| NF-01 | moved to SC-1.perf | earlier figure on CPH2381: p95 170.6 ms (`tap-p95-CPH2381.md`), over the bar | | no |

## Gates
| Gate | Command | Result |
|------|---------|--------|
| check | `pnpm check` | exit 0 at 0d91a44e (after main's MB-3.merge): 4011 tests passed (one earlier run on a loaded Mac timed out a gym owner-screen test, which passes alone; see Found for other goals) |
| native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | "Exported: .expo/export-native", exit 0, after the Metro change (app code as 0d91a44e) |
| SQL lint | `supabase db lint` | not applicable: no SQL in this diff |
| backend:test | not run | no change in `supabase/`, `packages/domain/`, `scripts/backend/` or `src/data/` |
| tool tests | `node --test docs/evidence/SC-1/tools/tap-p95-lib.test.mjs` | 6 pass (evidence-only) |

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| MB-3 | `logSet` resolves only after the durable write; double-tap guard; review API (`reviewItems`, `retryOperation`, `discardLocal`) | yes |
| MB-3 | `retryOperation` works only for an external cause, not for a stale base | yes, as documented. Keep mine is offered only there. |
| MB-4 | history and records | yes |

## Mutation checks
`docs/evidence/SC-1/mutations.txt` (`tools/mutate.sh`): 23 of 23 killed. They cover:
- the ref double-tap guard;
- the mutation id reused on a retry and renewed after a write;
- durable-before-feedback;
- draft validation;
- Keep mine only for another-active;
- review first in the sync line;
- warm-ups;
- every record celebrated;
- Finish blocked by a review, and Finish with no sets;
- the footer double-tap window (Log set and End rest);
- sync order;
- the discarded view;
- a negative e1RM gain;
- the record bar measure;
- End rest opening the footer window;
- Keep going's double tap;
- the window boundary (`<` to `<=`) and its length (1000 to 300 ms);
- a backwards clock step;
- the benchmark flag taken out of the Metro cache key.

Red runs: `red-journey-findings.txt`, `red-superset-double-tap.txt`, `red-medium-findings.txt`, `red-endrest-double-tap.txt`, `red-metro-cache-key.txt`, `red-clock-backwards.txt`.

## Review findings left open
- tdd-guide, high (process): the screens (8fc1f87) came before their screen tests (fc87582). Only cb78c6d, ef4087c, eb07b71, bbb1c357 and 528a9924 (then b81a5761) are test-first. This is stated here, not claimed otherwise.
- tdd-guide, medium (18 Dec round): a rest that runs out on its own swaps the footer to Log set without opening the double-tap window. A tap meant for End rest at that moment can log a set. This is an inherent race, accepted for now and not tested.
- tdd-guide, medium: some error and destructive paths have no screen test (action failure, delete or undo, pause, offline→synced, a failed End rest retried after the window).
- Low:
  - A Log set within 1 s of End rest is dropped without feedback; this is the accepted double-tap trade-off.
  - lb prefill drifts by about 0.0002 kg.
  - A double tap on Keep mine shows a failure.
  - The exercise index is not clamped after Keep server.
  - A problem text stays after the draft is fixed.
  - The Keep server copy says "workout" for every item kind.
  - `LoggerView` is long.
- Evidence tools (code-reviewer, 18 Dec): the medium (a failed capture was still logged as captured) and the lows (an unchecked Finish step, an unreadable footer treated as Log set) were fixed in 5c1ba726 before the final run.

Fixed in this round, test-first:
- A discarded workout no longer shows as finished.
- A max-load record never shows a negative e1RM gain; its bars compare loads.
- A double tap on End rest no longer logs a set. The journey J2c found this one.
- A wall clock stepped backwards no longer holds the footer: a negative gap is outside the window (`use-set-commit.ts`).
- The Metro transform cache is keyed on `EXPO_PUBLIC_TAP_BENCHMARK` and `EXPO_PUBLIC_COMMIT_BENCHMARK` (`apps/mobile/metro.config.js`, test `metro-cache-key.test.ts`). The verifier flagged it, and the coordinator folded it into this goal.

## Left undone, and why
- Tap-to-durable p95: moved to SC-1.perf (D20). The first-attempt figure and tools stay in `docs/evidence/SC-1/`.
- Keep mine for a stale-base conflict: moved to SC-1.review after MB-3.merge (D21, D22).
- The 13 Dec and 18 Dec runs that failed or were voided are kept in `run.log`, each with its reason: lost taps under load, driver faults, and the End rest defect. The accepted run is the 07:50 run on 18 Dec.

## Found for other goals
- PL or S6 (gym): `src/features/gym/screens/__tests__/owner-screens.test.tsx`, "O-03 register list", hit jest's 5 s timeout once during a full `pnpm check` on a loaded Mac (18 Dec). It passed alone and in the next full run. It may need a longer timeout or fewer awaits.
- Owner or QA-11: on main, Settings lists Sync centre below the fold. Journeys must scroll to reach it.
- MB-3.fast / MB-3.perf: on CPH2381 the store write path alone was p95 111.8 ms. The store also notifies before it resolves, so React renders before the caller resumes.
- MB-3.merge: the server raises 40001 on any workout revision mismatch, including `set.commit` with a new set id (PRD §20.3).
- QA-11: uiautomator cannot dump the logger, because its clock ticks every second. Journeys use coordinates (`tools/journeys.sh`). After a field gains focus, the first characters typed while the keyboard is still opening are lost, so the driver types twice.
- Owner or DS-4: `docs/evidence/devices.md` does not exist yet (reference device).

## Requests for other lanes' files (merge prerequisites)
1. **S4** (`apps/mobile/src/lib/i18n/en.ts`, `hi.ts`): spread `loggerEn` and `loggerHi` from `logger-copy.ts`. Both are additive, and the merge with main kept both sides. `plurals.ts` now equals main (main already has `repCount`).
2. **S5** (`apps/mobile/src/features/settings/SyncScreen.tsx`): Keep mine and Keep server wiring, with the Keep server confirm dialog.
3. **DS-3** (`apps/mobile/src/motion/__tests__/set-commit-feedback.test.tsx`): selectors moved to the new chip label and the catalog error. The assertions are stricter.
4. **Platform** (`apps/mobile/metro.config.js`): `EXPO_PUBLIC_TAP_BENCHMARK` and `EXPO_PUBLIC_COMMIT_BENCHMARK` added to `cacheVersion`. This is now in the diff, with the coordinator's approval (18 Dec); Platform should see it at merge.

This change also reads S8's `data/commit-benchmark-seed.ts` and the `data/__tests__/outbox-world` helper, read-only.

## Decisions forced
- Keep mine is offered only where `retryOperation` can succeed. Faking it with discard and relog would lose `performedAt`.
- No Share on E-11, and no coach suggestion or invented streak on E-08.
- Footer presses within 1 s of a commit, or of End rest, are ignored (the store's double-tap window). This covers End rest, Keep going, a superset partner's Log set, and Log set after End rest.

## Traps hit
- The phone's logcat ring buffer drops lines in a long run; the driver streams logcat.
- In zsh, `local path=` overwrites `$PATH`.
- `prettier --write <dir>` reformats other lanes' files.
- Gate runs on the same Mac slow the emulator enough to lose taps, so run the journeys on an idle machine.
- After the merge with main, RNTL `waitFor` with a mocked `Date.now` never settled, so that test settles with `act`.
- On a member with no history the pad starts empty. A journey that relies on an earlier journey's prefill fails on a fresh member, so every journey types its own set.
- A rest survives a relaunch, so the footer is End rest after one. A scripted double tap must end the rest first (`rest-showing.py`).
- The logger's Finish button moves with the content, so it is found in a screenshot (`finish-y.py`), not at a fixed height.
- The scratchpad was cleared by a reboot between sessions. The replay had to be stopped by project id (`supabase stop --project-id fitlog_sc1_replay --no-backup`).
