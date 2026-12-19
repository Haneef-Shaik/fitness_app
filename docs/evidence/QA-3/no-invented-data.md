# QA-3 box 4: no member screen renders sample or invented data (DEC-13, MS-3)

Date: 2026-12-19. Environment: repository at the QA-3 branch, jest (unit and screen tests); no device needed.

## The search

The sources that make data up are listed in the test, and each one is reachable only behind a build-time flag or
`__DEV__`. The test `apps/mobile/src/data/__tests__/no-invented-data.test.ts` (16 tests) scans every non-test
source file under `apps/mobile/src`:

| Check | What it proves |
| --- | --- |
| each inventor exists and is named | the list is current (a rename fails the test) |
| `TapBenchmarkScreen`, `CommitBenchmarkScreen`, `commit-benchmark*`, `ComponentGalleryScreen`, `StatesGallery`, `KitGallery`, `TypeSpecimen` are imported only by another inventor or a gated entry | no member screen reaches an inventor |
| the gated entries (`app/_layout.tsx`, `data/MemberProvider.tsx`, `app/design-system.tsx`, `AppearanceScreen.tsx`) test `EXPO_PUBLIC_*` or `__DEV__` before the require | normal builds drop the inventors |
| nothing outside the inventors imports a fixture, a test file or the benchmark seed | no fixture is shipped into a screen |
| gallery copy (sample sets and meals) is read only by the galleries | |
| no screen calls `Math.random`, `crypto.getRandomValues` or `faker` (the store's retry jitter is the one exception, and never reaches a screen) | no random figures |
| no route file is a trainer, coaching, health, import, connect or share route (the gym staff register import `gym/[gymId]/import.tsx` is gym scope, G-lane) | DEC-13: no trainer or coaching, health and imports are P2 |
| the member tabs are Today, Train, Food, Progress and the Gym card only | DEC-13: no trainer tab |

Superset is in scope (MVP): `supersetId` is carried by the programme and history models and the logger footer.

Manual search (run on this branch):

```
rtk proxy grep -rniE "trainer|coach|healthkit|health connect|google fit|apple health|import (workout|meal|data)|connect(ed)? (app|device)" \
  apps/mobile/src/app apps/mobile/src/features/{today,training,food,progress,settings} --include='*.ts' --include='*.tsx'   (non-test)
```

No hits. The only member-facing "Coach" strings are the design-system kit gallery copy (`kitCoach*`), shown only
when `EXPO_PUBLIC_KIT_GALLERY` is set (a build-time QA mode) or in `__DEV__`.

## Mutation check

`dec13-mutations.txt` (spec `tools/dec13-mutants.json`): 4 of 4 mutants caught (the commit benchmark made unconditional,
the tap benchmark loaded in every build, a random figure in the Today screen, a "coach" tab added).

## Empty states: the screen tests that show a new member nothing invented

In `apps/mobile/src`:

- `features/today/__tests__/today-screen.test.tsx`: "shows a new member what to do next and no invented progress"
- `features/progress/__tests__/analytics-screens.test.tsx`: "shows a new member an empty state, not zero results", "each view has an empty state for a new member", "Progress strength shows No records to a new member, and no e1RM", "Progress habits for a new member"
- `features/food/__tests__/food-diary-screen.test.tsx`: "an unlogged day says Not logged, with an empty state and no zero figure anywhere"
- `features/training/__tests__/history-screens.test.tsx`: "says so when there is no history, and offers to start one", "says there is nothing to compare with"
- `features/progress/__tests__/photos-screen.test.tsx`: "shows a new member an empty state, with no sample photos"

(The five files run together: 113 tests pass.)

## On the device

The journey flows start from a freshly seeded member and read what the screens show against the server; they are the
on-device counterpart (see the AC run results in this folder).
