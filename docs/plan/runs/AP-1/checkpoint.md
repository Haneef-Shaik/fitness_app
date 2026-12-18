# AP-1 checkpoint (attempt 1, branch plan/ap-1-manage-items)

Done and committed: domain kinds + contract 0.12.0; migration 20261220090000_ap1_manage_commands.sql (programme.delete, exercise.delete,
food.delete, day.archive, day.restore; schedules skip archived days; private.contracts 'days'); backend suite verify-manage.mjs (13 checks,
red then green on replay fitlog_ap1_replay, ports 618xx), replay-ap1.mjs, mutate-ap1.mjs (25 mutations all caught); store restoreProgramme /
archiveDay / restoreDay; similar-name finder; manage-commands; ManageSheet/RenameSheet; programme + plan-day manage UI (tests green).

Next: (1) exercise manage UI (ExerciseDetail sheet, editor `copyOf`, near-duplicate warning in editor); (2) food manage UI (CustomFoodScreen
sheet, copyOf, search scope Archived); (3) pnpm check, backend:lint on replay + full replay verify, expo export; (4) release APK on emulator
5790 (AVD copy of fitlog-sc6), journeys, light-token check both themes; (5) reviews (security brief needs P1-P5/P3b first), handoff.
The replay dir is /private/tmp/claude-502/s/966233228089/scratchpad/ap1-replay (project fitlog_ap1_replay, running); stop it at the end.
