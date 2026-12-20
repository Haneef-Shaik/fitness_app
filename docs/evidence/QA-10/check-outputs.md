# QA-10 · gate outputs (result lines only, 20 Dec 2026, branch plan/qa-10 at 1f4fb198)

## `pnpm check` (exit 0)
```
Coverage ratchet verified. Mobile (apps/mobile/coverage-thresholds.json): statements 87, branches 83, functions 81, lines 88. Domain (packages/domain/package.json test): lines 95, branches 92, functions 95. Nothing is below the floor or 2 Git baseline(s). No @ts-ignore, @ts-nocheck or @ts-expect-error without a reason is in the 
Formatting verified: the 1 touched JavaScript and TypeScript file matches Prettier 3.6.2 with .prettierrc.json. Base: main@14990d8f69b4. Not checked: 3 not JavaScript or TypeScript. Untouched and untracked files are never checked.
Coverage ratchet verified. Mobile (apps/mobile/coverage-thresholds.json): statements 87, branches 83, functions 81, lines 88. Domain (packages/domain/package.json test): lines 95, branches 92, functions 95. Nothing is below the floor or 2 Git baseline(s). No @ts-ignore, @ts-nocheck or @ts-expect-error without a reason is in the 
Exact lines coverage 4358/4481 (97.2551%) meets the threshold of 95%
Exact branches coverage 1107/1175 (94.2128%) meets the threshold of 92%
Exact functions coverage 376/385 (97.6623%) meets the threshold of 95%
Coverage counts all 24 files that --test-coverage-include matches
# tests 102
# pass 102
# fail 0
Coverage ratchet verified. Mobile (apps/mobile/coverage-thresholds.json): statements 87, branches 83, functions 81, lines 88. Domain (packages/domain/package.json test): lines 95, branches 92, functions 95. Nothing is below the floor or 2 Git baseline(s). No @ts-ignore, @ts-nocheck or @ts-expect-error without a reason is in the 
Statements   : 89.31% ( 11084/12410 )
Branches     : 85.67% ( 7739/9033 )
Functions    : 83.73% ( 3361/4014 )
Lines        : 90.65% ( 9549/10533 )
Test Suites: 289 passed, 289 total
Tests:       5168 passed, 5168 total
# tests 22
# pass 22
# fail 0
# tests 76
# pass 76
# fail 0
# tests 126
# pass 126
# fail 0
plan.json and board.html match GOALS.md
```

## `CI=1 GITHUB_ACTIONS=true FITLOG_CONTRACT_BASELINE=$(git rev-parse main) pnpm check` (exit 0)
```
  FITLOG_CONTRACT_BASELINE@14990d8f69b4: checked; records the floor, mobile thresholds, domain thresholds
Formatting verified: the 1 touched JavaScript and TypeScript file matches Prettier 3.6.2 with .prettierrc.json. Base: FITLOG_CONTRACT_BASELINE@14990d8f69b4. Not checked: 3 not JavaScript or TypeScript. Untouched and untracked files are never checked.
  FITLOG_CONTRACT_BASELINE@14990d8f69b4: checked; records the floor, mobile thresholds, domain thresholds
  FITLOG_CONTRACT_BASELINE@14990d8f69b4: checked; records the floor, mobile thresholds, domain thresholds
Statements   : 89.31% ( 11084/12410 )
Branches     : 85.67% ( 7739/9033 )
Functions    : 83.73% ( 3361/4014 )
Lines        : 90.65% ( 9549/10533 )
Tests:       5168 passed, 5168 total
```

## Hosted runs on main (public API, `GET /repos/Haneef-Shaik/fitness_app/actions/runs?branch=main`)
Main at 14990d8f: Mobile foundation, Backend replay and CI guard all concluded success (https://github.com/Haneef-Shaik/fitness_app/actions/runs/50645713298). The same suite at the same coverage therefore passes on the hosted Linux runner with the old thresholds; this branch was not pushed (no pushes by this goal), so its own hosted run happens at integration.
