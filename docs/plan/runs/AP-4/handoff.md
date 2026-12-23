# Handoff — AP-4 · Muscle body map        attempt 1 · plan/ap-4 · code at 56ce48ff; the handoff commit on top is docs only

**Outcome claimed.** Exercise detail (D-02), muscle balance (G-05) and the finished workout (E-08) show a front and back
body diagram with the worked muscles lit and the same information in words; the outlines are our own conversion of
MIT-licensed art, with both notices in the in-app licences.

Client only: no migration, contract, domain or `src/data` change, and no new dependency (`react-native-svg` was there).

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| D-02, G-05 and E-08 show the map with an accessible text equivalent (tests) | yes | `apps/mobile/src/features/training/body-map/__tests__/screens.test.tsx` (blocks "D-02 body map", "G-05 body map", "E-08 body map"): each asserts the image's `accessibilityLabel` and which outlines are lit. `BodyMap.test.tsx`: one `image` node, paint and order, unknown names, Hindi, contrast in both schemes. `cd apps/mobile && npx jest src/features/training/body-map` |
| We convert the outlines ourselves from a permissively licensed source such as MuscleMap (MIT), never by copying openGym's conversion, and the notice is in the in-app licences | yes | `apps/mobile/scripts/convert-body-map.cjs` (pinned commit and SHA-256s; refuses other input); `outlines.generated.ts`; `assets/licenses/musclemap-MIT.txt` and `react-native-body-highlighter-MIT.txt`; `features/settings/artwork-licences.ts`; `licences-screen.test.tsx` "(AP-4)" tests. openGym was not opened or read |

To check the conversion: clone `https://github.com/melihcolpan/MuscleMap` at `d53ddf4d480b65979f1008b203e6b6eda0e67e54`,
run `node apps/mobile/scripts/convert-body-map.cjs <clone>`, then `git diff --exit-code`. Run at `56ce48ff` on 23 Dec 2026: the converter wrote the file and `git diff --exit-code -- apps/mobile` was clean.

**Provenance, checked and worth knowing.** MuscleMap's male outlines are largely react-native-body-highlighter's
(MIT, © 2022 ELABBASSI Hicham): 115 of 123 front and 72 of 78 back path strings are identical (compared with that
repository at `446e6c004d131795fb4f7d0c5532446a59f63eca`). So the app carries both notices. A search of both projects'
README and source files found no credit to any further art source.

## Acceptance evidence
| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| DEC-16, barcode database and body-map licences (body-map half) | Source and test review, 23 Dec 2026 | Body map: MIT × 2, notices in the app | This handoff; `outlines.generated.ts` header; `assets/licenses/` | No: AP-7 is the last prover |

## Gates
| Gate | Command | Result |
|------|---------|--------|
| Standard | `pnpm check` | exit 0; mobile 343 suites, 6248 tests passed; coverage 90.89 statements, 87.23 branches, 85.8 functions, 92.3 lines; domain 350 pass; format, lint, types, plan build clean |
| CI scripts | `node --test scripts/ci/*.test.mjs` | exit 0; 131 pass, 0 fail |
| Native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | exit 0; iOS 2721 and Android 3021 modules bundled |

All three ran at `56ce48ff` on 23 Dec 2026 while holding `/private/tmp/fitlog-phone.lock` (taken 14:41 after waiting for
G19.cold, released 14:44).

`pnpm backend:test` not required: the diff touches no `supabase/`, `packages/domain/`, `scripts/backend/` or
`apps/mobile/src/data/`.

## Captures
`docs/evidence/AP-4/` (method in `captures.md`): each of the 21 catalogue muscles lit alone, and role and period
examples, light and dark, drawn from the props the real component passes. No device or release build.

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| MS-3 (needs) | Done | Yes, per `status.mjs show AP-4` |
| SC-3 / domain | `trainingSummary().muscles` counts primary muscles only, never summed across muscles | Yes, `packages/domain/src/training.ts` |
| AP-1/SC-2 | Muscle names are free text from the catalogue, the custom editor and imports | Yes; see "Found for other goals" |

## Mutation checks
Each guard was broken on purpose, `jest src/features/training/body-map` plus the licences test run, and the file restored.
| Guard broken | Failed | First failing test |
|---|---|---|
| main wins over also-worked | 2 failed, 118 passed, 120 total | roleMap (D-02, E-08) › a muscle that is both stays main, whichever is listed first |
| period takes max, not sum | 1 failed, 119 passed, 120 total | volumeMap (G-05) › two names on one outline take the larger count, never the sum |
| unknown name is kept | 5 failed, 115 passed, 120 total | roleMap (D-02, E-08) › keeps a name it cannot draw, once, rather than dropping it |
| warm-up only exercise unlit | 3 failed, 117 passed, 120 total | workoutMuscles (E-08) › counts only exercises with a working set: not skipped, warm-up only or deleted |
| deleted set does not count | 1 failed, 119 passed, 120 total | workoutMuscles (E-08) › counts only exercises with a working set: not skipped, warm-up only or deleted |
| main never also listed | 1 failed, 119 passed, 120 total | workoutMuscles (E-08) › lists each name once and never lists a main muscle as also worked |
| every stored name has a region | 2 failed, 118 passed, 120 total | muscle names on the diagram › Outer hips lights at least one outline that exists |
| no prototype keys | 1 failed, 119 passed, 120 total | muscle names on the diagram › gives no region for a name it does not know, including object prototype keys |
| no blank body | 2 failed, 118 passed, 120 total | G-05 body map › says an unknown muscle in words, and shows no shading note without a diagram |
| one accessible image | 7 failed, 113 passed, 120 total | D-02 body map › lights the main and secondary muscles and says both in words |
| text equivalent names secondary | 5 failed, 115 passed, 120 total | D-02 body map › lights the main and secondary muscles and says both in words |
| glute split | 1 failed, 119 passed, 120 total | convert-body-map › splits the glutes into gluteus maximus and the upper gluteus medius pieces |
| D-02 shows the map | 2 failed, 118 passed, 120 total | D-02 body map › lights the main and secondary muscles and says both in words |
| G-05 shows the map | 3 failed, 117 passed, 120 total | G-05 body map › shades by working sets in the range and lists each muscle’s sets in words |
| E-08 hides it with no work | 1 failed, 119 passed, 120 total | E-08 body map › has no map or heading when only warm-ups were logged |
| licence text is byte for byte | 1 failed, 119 passed, 120 total | LicencesScreen (K-10) › carries both body diagram notices byte for byte, copyright lines included (AP-4) |
| a broad name covers its overlays | 3 failed, 117 passed, 120 total | roleMap (D-02, E-08) › a broad name covers its parts, so a faint part never hides a strong muscle |
| a name lights its own outline | 3 failed, 117 passed, 120 total | muscle names on the diagram › Quadriceps lights exactly its outlines |
| lit outlines are painted lit | 1 failed, 119 passed, 120 total | BodyMap › paints each outline by its strength, an overlay above its host on an opaque backing |
| overlays sit above the base | 1 failed, 119 passed, 120 total | BodyMap › paints each outline by its strength, an overlay above its host on an opaque backing |
| lit fill has an opaque backing | 1 failed, 119 passed, 120 total | BodyMap › paints each outline by its strength, an overlay above its host on an opaque backing |
| no shading note without a diagram | 1 failed, 119 passed, 120 total | G-05 body map › says an unknown muscle in words, and shows no shading note without a diagram |
| a name is read once whatever its case | 1 failed, 119 passed, 120 total | workoutMuscles (E-08) › reads a name once whatever its case |
| source file is pinned | 1 failed, 119 passed, 120 total | convert-body-map › refuses a source file that is not the pinned one |
| only path data is written | 1 failed, 119 passed, 120 total | convert-body-map › refuses a path holding anything but SVG path data |
| no region listed twice | 1 failed, 119 passed, 120 total | convert-body-map › refuses a region listed twice, which would silently drop the first |
| outlines not hand edited | 1 failed, 119 passed, 120 total | convert-body-map › the checked-in outlines are what the converter wrote from the pinned source |

Red first, for what it covers: the model, region and converter tests failed on the missing modules (3 suites), the screen
tests failed 5 of 7 before wiring, the licence test failed on the missing registry, and the 11 tests for the review
findings failed before the fixes. `BodyMap.test.tsx` was written together with the component and its only early failure
was a missing mock, so its proof is the mutation checks above. History does not show any of this: tests and code share
commits.

## Review findings
`code-reviewer`, `security-reviewer` and `tdd-guide` ran on the first commit. No critical or high bug or security
finding. The `tdd-guide`'s three High test gaps and both Medium painting defects are fixed in the second commit; the
reviewers did not re-read that commit.

Left open (all low):
- `BodyMap.tsx` / `WorkoutComplete.tsx` — a screen reader hears some text twice: undrawn names (image label and visible
  line) and, on E-08, the muscle lists. Left, because hiding visible text from a screen reader is worse.
- `regions.ts` — side delts light the whole shoulder cap, so on the back view they look like rear delts: the artwork has
  no lateral head. The text says which is meant.
- `ExerciseDetailScreen.tsx` — a stored exercise naming one muscle as both main and secondary would say it twice in the
  label (the editor prevents this).

## Left undone, and why
- **Not seen on a device.** Layout of the diagram on Android and iOS is unverified; the phone was held by G19.cold and
  the box asks for tests. Worth one look at D-02, G-05 and E-08 at the next phone pass.
- Not compared with Figma frames: the card names screen ids only, and I did not open the Figma file.
- One figure (MuscleMap's male front and back); the female outlines are not converted.

## Found for other goals
- The custom exercise editor offers coarse names (`Quads`, `Back`, `Core`) while the launch catalogue stores 21 finer
  ones (`Quadriceps`, `Lats`, `Abs`). G-05's rows group by exact string, so one muscle can appear under two names. The
  diagram maps both, but the lists do not merge them.
- The header of `features/settings/licence-texts.ts` names a `font-licence-texts.test.ts` that does not exist; the
  byte-for-byte check is in `licences-screen.test.tsx`.

## Requests for other lanes' files
None. Outside S4's files I edited, because the card names them: `features/training/logger/WorkoutComplete.tsx` (E-08,
S3) and `features/settings/LicencesScreen.tsx` plus `artwork-licences.ts` (in-app licences, S5). The font card there is
now a shared `NoticeCard`; its existing tests are unchanged and pass.

## Decisions forced (for the tracker decision log)
- **E-08 accent.** docs/22 says of E-08 "Four numbers, only *Records* in the accent". I read that as a rule about the
  four number tiles, so the map on that screen lights muscles in the accent as it does elsewhere. The accent is the same
  colour as the records gold, and the direction also asks for one vivid thing per screen, so a design owner may want a
  quieter map here. That is a choice for S3; nothing was recoloured on a guess.
- Body diagram credits both MuscleMap and react-native-body-highlighter.
- Muscle mapping: traps = upper trapezius; upper back = rhomboids; outer hips = the upper gluteal pieces (split from
  MuscleMap's glutes); side delts = the whole shoulder cap; a broad name (`Back`, `Shoulders`) lights all its parts.
- G-05 shades in thirds of the busiest muscle's working sets; two names on one outline take the larger, never the sum.

## Traps hit
- react-native-svg's inner nodes carry processed colour objects; a capture that walks the tree must take the `Path`
  elements with string colours, or everything renders black.
