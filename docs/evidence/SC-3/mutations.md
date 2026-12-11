# SC-3 mutation checks

Each check breaks one guard in the source, runs the named test, records the result and restores the file
(`git diff` empty afterwards).

| # | Guard | Mutation | Test | Result |
|---|---|---|---|---|
| 1 | J-03a review keeps the chosen source set (AC42) | `GoalBaselineReview.tsx`: `baselineSetId: chosen.setId` → `baselineSetId: null` | goal-screens "saves a newly chosen baseline set at the goal revision (J-03a)" | ✕ red (1 failed); restored, green |
