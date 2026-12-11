# SC-3 mutation checks

Each check breaks one guard in the source, runs the named test, records the result and restores the file
(`git diff` empty afterwards).

| # | Guard | Mutation | Test | Result |
|---|---|---|---|---|
| 1 | J-03a review keeps the chosen source set (AC42) | `GoalBaselineReview.tsx`: `baselineSetId: chosen.setId` → `baselineSetId: null` | goal-screens "saves a newly chosen baseline set at the goal revision (J-03a)" | ✕ red (1 failed); restored, green |
| 2 | G-02 a week with no counted work is a gap, not 0 (PRD 8.2) | `analytics-model.ts` weeklyVolumes: `s.sessions ? s.volumeKgReps : null` → `s.volumeKgReps ?? 0` | analytics-model "sums by Monday week and leaves a week with no sessions as null, not 0" | ✕ red (1 failed of 22); restored, green |
| 3 | Zero due occurrences is "Not scheduled", never 0 % (PRD 8.2, G-06) | `AnalyticsScreen.tsx` adherenceText: `t('notScheduled')` → `percentText(0)` | analytics-screens G-01 AC03, G-06 and I-01 habits | ✕ red (3 failed of 22); restored, green |
| 4 | AC42 correct load basis (review finding M1) | `NewGoalScreen.tsx`: `loadBasis: option.loadBasis` → `"total"` | goal-screens "builds a per-hand strength goal with its own load basis (AC42)" | ✕ red (1 failed); restored, green |
| 5 | A saved preference reaches every mounted screen (review HIGH 2) | `use-device-preference.ts` replaced by its 360de388 version (per-instance state) | use-device-preference "updates a second mounted reader when the first saves" | ✕ red (1 failed of 2); restored, green |
