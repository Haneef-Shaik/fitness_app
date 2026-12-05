# MB-2 mutation checks

Method: `node scripts/backend/mutate-plans.mjs <replay>` on the disposable replay `fitlog_mb2_replay` (ports 565xx), never on the shared stack. Each mutation breaks one guard (a function body is rewritten from `pg_get_functiondef`, or a policy, grant, index or trigger is changed), runs the suite that owns the guard, and requires a check whose title contains the text in the "Check that must fail" column to fail. The guard is then restored, the restore is compared with the saved original (identical), and the same suite is run again (green).

Run 1 ran 36 mutations and caught 30 as written; six were not caught for the reasons below, the tests or the mutation were fixed, and run 2 re-ran those six (all caught). Both raw outputs are beside this file. An earlier run, before the harness named its checks, aborted at the late-window mutation because it pointed at `apply_member_operation_sessions` (the +7 window lives in `apply_member_operation_core`); that is why the harness now requires every target text to be found.

Findings the mutations forced:

- `exercise.save` base check alone: not caught, because `guard_exercise_version` refuses a non-consecutive version with the same SQLSTATE (40001). The two checks are a defence in depth, so the catalogue breaks both together.
- A prescription naming another member's private exercise: the command filter alone is not caught, because the older `validate_member_record` trigger refuses it too. Broken together, the test fails.
- `authenticated` INSERT on `schedule_occurrences`: the grant alone is not caught, because with no INSERT policy RLS also refuses (same 42501). Broken together with a probe policy, the test fails (HTTP 201).
- Four tests were too weak and were strengthened: programme commands with a base ahead of the version (the old test only used a base behind), `programme.create` with a base (the first version of the test used a mismatched entity id, so it was refused for another reason), a reserved occurrence cancelled by a service-role write, and an overdue pending occurrence that a recurrence edit or an archive must leave alone.

| # | Guard broken | Suite | Check that must fail | Caught (run) | Restored exactly | Green after restore |
|---|---|---|---|---|---|---|
| 1 | exercise.save and the version trigger both accept a stale base (each alone is covered by the other) | plans | a stale base revision on an exercise edit | yes (run 1) | yes | yes |
| 2 | exercise.archive ignores the base revision | plans | a stale archive conflicts | yes (run 1) | yes | yes |
| 3 | programme, day and prescription commands ignore the base revision | plans | every programme command refuses a stale base revision | yes (run 1) | yes | yes |
| 4 | programme commands refuse only a base below the version, not one ahead of it | plans | a base revision ahead of the programme | yes (run 2) | yes | yes |
| 5 | programme.create accepts a base revision | plans | a base revision ahead of the programme | yes (run 2) | yes | yes |
| 6 | archiving keeps the schedule row, so a restore would bring the schedule back | schedule | scheduling covers a rolling year | yes (run 1) | yes | yes |
| 7 | archiving cancels past occurrences too | schedule | an archived programme offers no occurrence to start | yes (run 1) | yes | yes |
| 8 | one exercise id may belong to two owners | plans | the direct insert path | yes (run 1) | yes | yes |
| 9 | a stored exercise version may be changed | plans | a stored exercise version and a programme revision cannot be changed | yes (run 1) | yes | yes |
| 10 | a programme revision may be rewritten | plans | a stored exercise version and a programme revision cannot be changed | yes (run 1) | yes | yes |
| 11 | a cancelled occurrence may be revived | schedule | a cancelled occurrence cannot be revived | yes (run 1) | yes | yes |
| 12 | a workout may hold a cancelled occurrence | schedule | a cancelled occurrence cannot be revived | yes (run 2) | yes | yes |
| 13 | an occurrence may complete with no session | schedule | a cancelled occurrence cannot be revived | yes (run 1) | yes | yes |
| 14 | two completed sessions may share an occurrence (the unique index is gone) | schedule | a second completed session cannot link | yes (run 1) | yes | yes |
| 15 | a session may start in the future | schedule | future | yes (run 1) | yes | yes |
| 16 | the late window is eight days, not seven | schedule | AC38 fixture: window-seven-days | yes (run 1) | yes | yes |
| 17 | the start options reach eight days back | schedule | the options for a start are | yes (run 1) | yes | yes |
| 18 | the start options offer future occurrences | schedule | the options for a start are | yes (run 1) | yes | yes |
| 19 | an archived programme still offers occurrences | schedule | an archived programme offers no occurrence to start | yes (run 1) | yes | yes |
| 20 | an emptied day stays scheduled | schedule | a day emptied of exercises stops being scheduled | yes (run 1) | yes | yes |
| 21 | prescription edits do not reconcile the schedule | schedule | a day emptied of exercises stops being scheduled | yes (run 1) | yes | yes |
| 22 | a recurrence edit cancels history and reserved days too | schedule | recurrence edits change only future pending occurrences | yes (run 2) | yes | yes |
| 23 | late completion is judged on the session zone, not the occurrence zone | schedule | a late completion is judged on the start date in the occurrence zone | yes (run 1) | yes | yes |
| 24 | programme.save may change the archived flag | plans | programme.save still saves a whole programme but cannot archive | yes (run 1) | yes | yes |
| 25 | a prescription stores the client snapshot of its exercise | plans | a prescription snapshots the exercise on the server | yes (run 1) | yes | yes |
| 26 | a prescription id may repeat in another day | plans | a prescription id is used once | yes (run 1) | yes | yes |
| 27 | a command may name another owner in its envelope | plans | unknown operation kinds and malformed envelopes | yes (run 1) | yes | yes |
| 28 | a reused operation id with other input returns the old outcome | plans | replaying a create returns the original outcome | yes (run 1) | yes | yes |
| 29 | another member's operation id is replayed | plans | replaying an applied edit returns its outcome | yes (run 1) | yes | yes |
| 30 | the programme revision policy stops checking the owner | plans | another member and an anonymous caller read none of the plan tables | yes (run 1) | yes | yes |
| 31 | authenticated may update exercises directly again | plans | direct archive writes are closed | yes (run 1) | yes | yes |
| 32 | authenticated may truncate programme revisions | guards | TRUNCATE | yes (run 1) | yes | yes |
| 33 | anon may run the schedule reconciliation | guards | executable by anon or PUBLIC | yes (run 1) | yes | yes |
| 34 | the programme snapshot trigger is off | snapshots | AC15 training part | yes (run 1) | yes | yes |
| 35 | a prescription may name another member's private exercise (the command and the older programme trigger both stop checking the owner) | plans | a prescription must name an exercise the member can use | yes (run 2) | yes | yes |
| 36 | authenticated may insert schedule occurrences (the grant and an insert policy are both open) | plans | direct writes to programmes, revisions, schedules and outcomes are closed | yes (run 2) | yes | yes |

Total: 36 mutations, 36 caught by the named check, restored exactly and green again.


Not mutation-testable here, so covered another way: the per-member advisory lock added to `refresh_my_schedules` (a race, not an assertion; reviewed by reading, see the handoff), the AC15 snapshot test (a regression guard: no command touches a session's own snapshot, so no mutation can break it; the snapshot trigger mutation above breaks the programme side).
