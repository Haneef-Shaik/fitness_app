# AP-6 attempt 1 verdict: FAIL (box 2)

Verifier: goal-verifier, 23 Dec 2026, on branch plan/ap-6 as handed back (036ea53b then; d9f2f40a since the rebase). Written by the attempt 2 implementer from
the verdict summary in its task.

| Box | Verdict |
|-----|---------|
| 1. History, analytics and the diary open after a cold start in airplane mode with a last-sync time | pass |
| 2. Gym and staff data are not cached offline beyond PRD §20.1.1 (test) | **fail** |

**Why box 2 failed.** A revoked staff role or an offboarded gym did not purge that gym's downloaded roster when the shell's own
role read (`gym_workspaces_v1`, in `ShellProvider`) detected it, unless a screen under `/gym/[gymId]` was mounted:
`RosterSweeper` was mounted only there, and the sweep in `gym-sync-loop.ts` passes no `staffGyms`. A staff member revoked while
the app was closed kept names, numbers and dues until the 72-hour age limit.

The handoff's open-findings row for this said the phone had not detected the revocation. It had: the shell reads the roles at
every start and foreground.
