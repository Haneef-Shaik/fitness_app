# Evidence for G20.api

All runs are on the disposable replay `fitlog_g20_replay` (ports 649xx). Nothing touched the shared 55321 stack.

| File | What it shows |
|------|---------------|
| `red.txt` | The three server suites failing on a replay of `main`, before any G20 migration existed (commit `f29a6ffd`). |
| `red-domain.txt` | The domain test failing before `gymRetention.ts` existed. |
| `red-hardening.txt` | The first block of hardening checks failing before their fixes. It does NOT cover the checks added later (opt-out flag, cancelled current term, resolved then next window, offboarded gym, trainer); those are proved by their mutations in `mutation-checks.txt`. |
| `mutation-checks.txt` | One full `mutate-g20.mjs` run on a replay built fresh from the final migrations, with no earlier suite run on it. Each mutation names the check that must fail. |
| `suite-repeatability.txt` | The three G20 suites run twice more on that same replay after the mutation run. |
| `fresh-replay-run.txt` | `pnpm backend:test:replay-g20` on another fresh replay: every suite, `supabase db lint`, the contract check. |
| `gates.txt` | `pnpm check`, the backend unit tests, the SQL source check. |

The handoff is `docs/plan/runs/G20.api/handoff.md`.
