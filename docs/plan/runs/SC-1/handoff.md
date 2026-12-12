# Handoff — SC-1 · Live logger hero loop        attempt 1 (narrowed, amended four-box card) · plan/sc-1-logger-loop · see the commit that adds this file

**Status of this run: partial.** The code and tests are final. The release-build reruns at the final commit are incomplete:
the Mac was saturated by other lanes' gate runs (load average about 41), so taps were lost and one run was voided. See
"Left undone" for exactly what remains.

**Outcome claimed.** The Momentum logger loop (E-03 set pad, E-04 rest, E-11 record, E-08 complete) runs over the real member
store, with a durable write before any feedback and one set per double tap. The sync centre lists review items with Keep server
everywhere, and with Keep mine only where the MB-3 review API can honour it (otherwise a hint). Finish is never blocked.
The tap-to-durable p95 (now SC-1.perf) and full conflict choices (SC-1.review) are out of scope by D20 to D22.

**Merge prerequisites (other lanes' files in this diff, see the requests below):** S4 i18n spread (`en.ts`, `hi.ts`), S5
`SyncScreen.tsx` wiring, DS-3 test selectors, and the Platform `metro.config.js` cacheVersion (requested, not in the diff).

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| Screen tests cover data, empty, offline, pending, durable, synced and rejected states, and every string goes through `t()` | yes | `apps/mobile/src/features/training/logger/__tests__/logger-screen.test.tsx` (21 tests: the seven states plus rest, double tap in flight, superset double tap, retry with the same mutation id, a second set with a new id, records, finish, discarded, Hindi, not found), `logger-model`, `live-record`, `set-draft` and `tap-timing` tests, and `apps/mobile/src/states/__tests__/sync-review*.ts(x)`. `npx jest src/features/training src/states src/motion` → 210 passed. All copy is in `lib/i18n/logger-copy.ts`; the copy-literal scan in `pnpm check` passes, and the SC-1 baseline entries were removed. The Hindi is unreviewed (OW-13). |
| AC01 and AC14 pass through the UI on an Android release build (journey runs linked in the handoff) | **not yet at the final commit** | At the final APK only J1 ran clean on the server checks (`run.log` 17:15: completed, 2 sets, 2 mutations), and that run's weight entry lost a character (0 kg). The full set J1, J2, J2b and J2c passed on the attempt-1 build (`journeys-earlier-build/run.log`, APK from ef4087c, the same logger code before eb07b71 and bbb1c357). | `docs/evidence/SC-1/journeys/run.log` (J1 = AC01; J2, J2b, J2c = AC14) and the PNGs beside it. Release APK `fitlog-sc1-journey.apk` built at the final app commit with `tools/build-journey-apk.sh`, run on emulator-5590 (AVD fitlog-test, Android 14) against the disposable replay `fitlog_sc1_replay` (58521). The driver is `tools/journeys.sh`. Every PASS line is a server check. The first attempt's run is kept in `journeys-earlier-build/`. |
| A set the server rejects, or a conflict from another device, is listed in the sync centre with Keep server, and with Keep mine wherever the MB-3 review API can honour it (otherwise a hint); it never silently blocks Finish and clears once decided (journey on an Android release build) | **not yet at the final commit** | J3a and J3c passed on the attempt-1 build (`journeys-earlier-build/run.log`); the sync-centre code is unchanged since. Not rerun at the final APK. | `run.log` J3a: a workout started offline while another device has one active. Keep mine and Keep server are offered, Finish works while the item waits, Keep mine clears it, and the server gets the workout. J3c: a set made stale by another device's set gets Keep server and the hint, not Keep mine. Confirming clears it, and the logger shows the server's version. Rejected items: `sync-review-screen.test.tsx`. |
| Each screen sits beside its Figma Dark frame in `docs/evidence/SC-1/` with Build Dark and Build Light, and the Light build is checked against the Momentum Light tokens (owner-accepted method, as SC-5) | **no, needs a recapture** | The E-03, E-04, E-11 and E-08 captures were retaken at the final APK in the 17:15 run. E-03 then had a focused dial, and the Light check gives 1 finding: surfaceHigh sampled #EBE9E2, delta 5 (`light-token-check.txt`). The sheets exist; the check passed on the attempt-1 captures. | `docs/evidence/SC-1/sheets/*.png` (E-03, E-03 offline, E-03 review, E-04, E-11, E-08, L-07): Figma Dark archive frame, Build Dark, Build Light. `docs/evidence/SC-1/light-token-check.txt`, from `python3 -I docs/evidence/SC-1/tools/light-token-check.py`: 0 token-chain differences and 0 pixel failures. The Dark captures run as a negative control fail, as they should. |

## Acceptance evidence
| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| AC01 | release APK on emulator-5590, replay, 12 Dec 2026 | see `run.log` J1 | `docs/evidence/SC-1/journeys/run.log` | no (MS-5 is the last prover) |
| AC14 | same | see `run.log` J2, J2b, J2c | same | no |
| NF-01 | moved to SC-1.perf | earlier figure on CPH2381: p95 170.6 ms (`tap-p95-CPH2381.md`), over the bar | | no |

## Gates
| Gate | Command | Result |
|------|---------|--------|
| check | `pnpm check` | see "Final gates" below |
| native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | "Exported: .expo/export-native" at 1ba6412a |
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
`docs/evidence/SC-1/mutations.txt` (`tools/mutate.sh`): 17 of 17 killed. They cover:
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
- the record bar measure.

Red runs: `red-journey-findings.txt`, `red-superset-double-tap.txt`, `red-medium-findings.txt`.

## Review findings left open
- tdd-guide, high (process): the screens (8fc1f87) came before their screen tests (fc87582). Only cb78c6d, ef4087c, eb07b71 and bbb1c357 are test-first. This is stated here, not claimed otherwise.
- security, medium: `apps/mobile/metro.config.js` `cacheVersion` lacks `EXPO_PUBLIC_TAP_BENCHMARK` (and the older `EXPO_PUBLIC_COMMIT_BENCHMARK`). That file is not in this lane; see the requests below. Clean builds drop the benchmark.
- tdd-guide, medium: some error and destructive paths have no screen test (action failure, delete or undo, pause, offline→synced).
- Low: lb prefill drift of about 0.0002 kg; a double tap on Keep mine shows a failure; the exercise index is not clamped after Keep server; a problem text stays after the draft is fixed; the Keep server copy says "workout" for every item kind; `LoggerView` is long.

Fixed in this round, test-first: a discarded workout no longer shows as finished, and a max-load record never shows a negative e1RM gain (its bars compare loads).

## Left undone, and why
- **Resume here, on an idle Mac.** Build the APK with `tools/build-journey-apk.sh <out> <replay dir>` against a new `fitlog_sc1_replay` (`tools/replay.mjs create|start`, then `server.mjs member`). Then run `tools/journeys.sh <replay> <creds> <apk> setup`, then `j1 j2 j3a j3c`. On Train, `new_workout` taps "Empty workout". In the voided run it opened the programme page instead, so check that tap or start from the programme's Start workout. Then rerun `sheet.py` and `light-token-check.py`. Do not run gates or builds while the journeys run.
- The full `pnpm check` at the final commit has not been rerun. The last full run (before 1ba6412a) failed only on the End rest guard test, which was then fixed (settled with `act`). `jest src/features/training src/states src/motion` → 210 passed twice. The native export passed.
- Tap-to-durable p95: moved to SC-1.perf (D20). The first-attempt figure and tools stay in `docs/evidence/SC-1/`.
- Keep mine for a stale-base conflict: moved to SC-1.review after MB-3.merge (D21, D22).

## Found for other goals
- MB-3.fast / MB-3.perf: on CPH2381 the store write path alone was p95 111.8 ms. The store also notifies before it resolves, so React renders before the caller resumes.
- MB-3.merge: the server raises 40001 on any workout revision mismatch, including `set.commit` with a new set id (PRD §20.3).
- QA-11: uiautomator cannot dump the logger, because its clock ticks every second. Journeys use coordinates (`tools/journeys.sh`). After a field gains focus, the first characters typed while the keyboard is still opening are lost, so the driver types twice.
- Owner or DS-4: `docs/evidence/devices.md` does not exist yet (reference device).

## Requests for other lanes' files (merge prerequisites)
1. **S4** (`apps/mobile/src/lib/i18n/en.ts`, `hi.ts`): spread `loggerEn` and `loggerHi` from `logger-copy.ts`. Both are additive, and the merge with main kept both sides. `plurals.ts` now equals main (main already has `repCount`).
2. **S5** (`apps/mobile/src/features/settings/SyncScreen.tsx`): Keep mine and Keep server wiring, with the Keep server confirm dialog.
3. **DS-3** (`apps/mobile/src/motion/__tests__/set-commit-feedback.test.tsx`): selectors moved to the new chip label and the catalog error. The assertions are stricter.
4. **Platform** (`apps/mobile/metro.config.js`): add `EXPO_PUBLIC_TAP_BENCHMARK` (and `EXPO_PUBLIC_COMMIT_BENCHMARK`) to `cacheVersion`. Not in this diff.

This change also reads S8's `data/commit-benchmark-seed.ts` and the `data/__tests__/outbox-world` helper, read-only.

## Decisions forced
- Keep mine is offered only where `retryOperation` can succeed. Faking it with discard and relog would lose `performedAt`.
- No Share on E-11, and no coach suggestion or invented streak on E-08.
- Footer presses within 1 s of a commit are ignored (the store's double-tap window). This covers End rest, Keep going and a superset partner's Log set.

## Traps hit
- The phone's logcat ring buffer drops lines in a long run; the driver streams logcat.
- In zsh, `local path=` overwrites `$PATH`.
- `prettier --write <dir>` reformats other lanes' files.
- Gate runs on the same Mac slow the emulator enough to lose taps, so run the journeys on an idle machine.
- After the merge with main, RNTL `waitFor` with a mocked `Date.now` never settled, so that test settles with `act`.
