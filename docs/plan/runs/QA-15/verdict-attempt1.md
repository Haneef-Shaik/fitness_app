# QA-15 · verdict, attempt 1 · fail · 24 December 2026

Recorded by the integrator from the verdict summary the orchestrator relayed; the verifier's full report is not on file.

| Finding | What happened |
|---|---|
| Licences that are not allowed | Disallowed licences on assets, vendored files and Edge modules passed the check |
| Local module binaries | Passed the check |
| Seed SQL | A seed SQL source passed the check |
| Images under `src` | Passed the check |
| Status wording | Reached the screen without going through `t()` |

The fixes are described in [handoff.md](handoff.md), "What attempt 1 missed, and the fix".
