# AP-1 checkpoint (attempt 1, branch plan/ap-1-manage-items)

Both Done-when boxes are met by tests (all committed): store + UI tests for every cell of programmes, plan days, custom exercises, custom foods
(rename, copy, archive/restore, delete), confirm-before-send, archived items findable and restorable, near-duplicate exercise name warns on
create and on rename. Backend: migration 20261220090000_ap1_manage_commands.sql, suite verify-manage.mjs (14 checks), replay-ap1.mjs
(full verify green, lint zero), 25 backend + 34 client guard mutations all caught. `pnpm check` exit 0, expo export exit 0.
Reviews done (code-reviewer, security-reviewer, tdd-guide); findings fixed: delete waits for the outbox (store.onlineDelete), per-input
operation ids, rename warns on look-alikes, day delete and staff backend checks, lower() id compare, archived-day start via params.

Remaining: (1) merge main (keep migration order after 20261219090000; mine is 20261220090000), (2) device journeys on emulator 5790 (release APK
built; programmes journey ran, days/exercises/foods partly walked by hand), both-theme captures + light-token check, (3) final gates, handoff.
Device replay: dir /private/tmp/claude-502/s/966233228089/scratchpad/ap1-device-replay (fitlog_ap1_replay, running); emulator-5790 running. Stop both at the end.
