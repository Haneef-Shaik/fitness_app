# QA-10 mutation checks (20 Dec 2026, branch plan/qa-10 at 1f4fb198; each mutation reverted with git checkout)

## M1 mobile threshold lowered 87 -> 86 (floor left at 87): ratchet
```
coverage-ratchet failed:
- apps/mobile/coverage-thresholds.json global.statements is 86, below 87 at the floor (scripts/quality/coverage-floor.json); coverage thresholds never go down
exit 1
```
## M2 mobile threshold AND floor lowered to 79 (a hand that edits both): ratchet (git baseline) then target tests
```
coverage-ratchet failed:
- apps/mobile/coverage-thresholds.json global.statements is 79, below 87 at scripts/quality/coverage-floor.json at HEAD@1f4fb1980877; coverage thresholds never go down
- scripts/quality/coverage-floor.json mobile.global.statements is 79, below 87 at scripts/quality/coverage-floor.json at HEAD@1f4fb1980877; coverage thresholds never go down
exit 1
not ok 1 - this repository passes under its own environment, so in CI it is judged against the trusted baseline
not ok 33 - every mobile coverage threshold Jest enforces is at least the 80% target
  error: 'mobile statements threshold 79 is below 80'
not ok 35 - the floor carries the target too, so a threshold lowered back under 80 fails the guard and not only this test
  error: 'floor mobile statements 79 is below 80'
# pass 32
# fail 3
```
## M3 domain branches threshold AND floor lowered to 79
```
coverage-ratchet failed:
- packages/domain/package.json --test-coverage-branches is 79, below 92 at scripts/quality/coverage-floor.json at HEAD@1f4fb1980877; coverage thresholds never go down
- scripts/quality/coverage-floor.json domain.branches is 79, below 92 at scripts/quality/coverage-floor.json at HEAD@1f4fb1980877; coverage thresholds never go down
exit 1
not ok 1 - this repository passes under its own environment, so in CI it is judged against the trusted baseline
not ok 2 - the floor never sits below the baseline evidence, and equals it exactly until main anchors it
not ok 34 - every domain coverage threshold Node enforces is at least the 80% target
  error: 'domain branches threshold 79 is below 80'
not ok 35 - the floor carries the target too, so a threshold lowered back under 80 fails the guard and not only this test
  error: 'floor domain branches 79 is below 80'
# pass 31
# fail 4
```
## M4 mobile statements threshold raised to 95 (above the measured 89.31): Jest itself must fail the run (config edited, ratchet bypassed by calling jest directly)
```
Statements   : 89.31% ( 11084/12410 )
Jest: "global" coverage threshold for statements (95%) not met: 89.31%
Tests:       5168 passed, 5168 total
jest exit 1
```
## M5 domain branches flag raised to 96 (above the measured 94.21), ratchet bypassed by running the node test command directly
```
ℹ Error: 94.21% branch coverage does not meet threshold of 96%.
Exact lines coverage 4358/4481 (97.2551%) meets the threshold of 95%
Error: exact branches coverage 1107/1175 (94.2128%) does not meet the threshold of 96%
Exact functions coverage 376/385 (97.6623%) meets the threshold of 95%
exit 1
```
