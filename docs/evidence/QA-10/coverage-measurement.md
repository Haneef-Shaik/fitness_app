# QA-10 · Client coverage to 80% — measurement

Measured 20 December 2026 on `main@14990d8f` (this branch's base) in a fresh worktree after `pnpm install --frozen-lockfile`, macOS, Node/pnpm as pinned by the repository. No source or test file under `apps/mobile/src` or `packages/domain/src` changed in this goal: since QA-9 measured the floor (3 December: 36.19 / 31.17 / 27.44 / 49.96 on 2,448 statements), the other goals have raised mobile coverage by themselves, and this goal records the level and holds it.

## Method

- Mobile: `pnpm check` runs `pnpm --filter @fitlog/mobile test:ci`, which is `jest --runInBand --ci --coverage --no-watchman` with `collectCoverageFrom: ["src/**/*.{ts,tsx}", "!src/**/__tests__/**"]` (unchanged scope: all of `src/`, files no test imports count as uncovered). The QA-9 scan finds no coverage-suppression comment in 875 files.
- Domain: `pnpm --filter @fitlog/domain test`, Node's built-in coverage over `src/**/*.ts` minus tests, checked unrounded by `scripts/quality/exact-coverage-reporter.mjs`.
- Sample: mobile 3 identical full runs (89.31 % statements each: the first run and the two inside `pnpm check`, plain and hosted-shape); domain 6 runs, lines 4358 to 4365 of 4481 (97.26 to 97.41 %), branches 1107/1175 and functions 376/385 every time.

## Results

| Package | Metric | Measured | Threshold before | Threshold now |
|---|---|---|---|---|
| mobile | statements | 89.31 % (11084/12410) | 36.19 | 87 |
| mobile | branches | 85.67 % (7739/9033) | 31.17 | 83 |
| mobile | functions | 83.73 % (3361/4014) | 27.44 | 81 |
| mobile | lines | 90.65 % (9549/10533) | 49.96 | 88 |
| domain | lines | 97.26-97.41 % | 91.42 | 95 |
| domain | branches | 94.21 % (1107/1175) | 87.22 | 92 |
| domain | functions | 97.66 % (376/385) | 90.59 | 95 |

Mobile suites: 289 passed, 5,168 tests passed. All are above the 80 % target the card sets; the thresholds are the measured values rounded down with about two points of headroom (line coverage of the domain varies by 7 lines run to run, QA-9 residual R3; the mobile run has had no variation, but a Linux runner is not the Mac measured here).

## Evidence in this folder

- `mutation-checks.md`: five guard mutations, each with the failing output.
- `check-outputs.md`: the result lines of `pnpm check` and of its hosted shape.
