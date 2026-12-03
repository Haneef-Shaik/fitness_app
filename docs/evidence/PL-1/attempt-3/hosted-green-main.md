# PL-1 — hosted CI green on main's head (box 1 evidence)

Recorded 3 December 2026 by the coordinator session.

`main` head `4280463` (pushed 2 Dec 2026 ~19:3xZ; contains the PL-1 CI fixes from attempts 2 and 3:
offline Expo dependency check, backend replay job, and `--output-format json --agent no` for the
Supabase CLI summary). Every required workflow concluded **success** on that head:

| Workflow | Run |
|---|---|
| Mobile foundation (`check`) | https://github.com/Haneef-Shaik/fitness_app/actions/runs/46951632539 |
| Backend replay (`backend`) | https://github.com/Haneef-Shaik/fitness_app/actions/runs/46951632057 |
| CI guard (`ci-guard`) | https://github.com/Haneef-Shaik/fitness_app/actions/runs/46951632313 |

Read from the public Actions API (`GET /repos/Haneef-Shaik/fitness_app/actions/runs?head_sha=…`);
the job logs need sign-in and were not read.

Earlier on the same day, head `2422e52` had Mobile and CI guard green but Backend replay red at
"The replayed schemas equal a fresh shadow replay": Supabase CLI 2.121.0 prints its JSON summary
only when it detects an AI-agent environment variable, which hosted runners lack. Diagnosis:
`docs/evidence/PL-1/attempt-3/backend-diff-diagnosis.md`.

Boxes 2 and 3 (a failing check shown to block merging; branch protection on) still need the
repository admin's GitHub settings: see `docs/evidence/PL-1/box3-owner-checklist.md`.
