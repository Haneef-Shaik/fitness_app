# Handoff — QA-10 · Client coverage to 80%        attempt 1 · plan/qa-10 · see HEAD in the orchestrator summary

**Outcome claimed.** Mobile and domain coverage thresholds, and the ratchet floor that holds them, are raised from 36/31/27/50 (mobile) and 91/87/91 (domain) to 87/83/81/88 and 95/92/95, all above the 80% target, and the real suites meet them (mobile 89.31/85.67/83.73/90.65, domain 97.3/94.2/97.7).

**What happened.** Since QA-9 set the thresholds at the measured values of 3 December, other goals raised mobile coverage (tree now 12,410 statements, 289 suites, 5,168 tests). No new coverage tests were needed; this goal measured, raised the thresholds and floor in one diff, and added tests that state the 80% target. No source file changed. Evidence: `docs/evidence/QA-10/`.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| The global coverage thresholds for `@fitlog/mobile` (`apps/mobile/jest.config.cjs`) and `@fitlog/domain` are at 80%, and CI passes | yes (at or above 80, see Decisions) | Mobile `apps/mobile/coverage-thresholds.json` (read by `jest.config.cjs` as `coverageThreshold.global`; scope unchanged, all of `src/`): 87 / 83 / 81 / 88. Domain `packages/domain/package.json` `test` flags: 95 / 92 / 95. Floor `scripts/quality/coverage-floor.json` raised to the same. Tests `coverage-ratchet.test.mjs` "every mobile coverage threshold Jest enforces is at least the 80% target", "every domain ... Node enforces ...", "the floor carries the target too ...". `pnpm check` exit 0: `Statements 89.31% (11084/12410)`, `Branches 85.67%`, `Functions 83.73%`, `Lines 90.65%`, `Tests: 5168 passed`; domain `Exact branches coverage 1107/1175 (94.2128%) meets the threshold of 92%`; quality `# pass 102`. Hosted-shape `CI=1 GITHUB_ACTIONS=true FITLOG_CONTRACT_BASELINE=<main> pnpm check` exit 0 ([check-outputs.md](../../../evidence/QA-10/check-outputs.md)). Hosted CI on `main@14990d8f` is green (run 50645713298). This branch was not pushed (no pushes by this goal), so its own hosted run is at integration |

## Acceptance evidence
| Ledger row | Run | Result | Evidence | Row written here? |
|------------|-----|--------|----------|-------------------|
| none (`status.mjs show QA-10` lists no ledger rows) | | | | no |

## Gates
| Gate | Command | Result |
|------|---------|--------|
| Check | `pnpm check` | exit 0 (ratchet, touched-format, typecheck, lint, domain + mobile + quality + plan tests, plan build check) |
| Check, hosted shape | `CI=1 GITHUB_ACTIONS=true FITLOG_CONTRACT_BASELINE=$(git rev-parse main) pnpm check` | exit 0 |
| Backend, native export | not run | no `supabase/`, `scripts/backend/`, `src/data/` or `apps/mobile` source change; only a JSON threshold file in `apps/mobile` |

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| QA-9 | Ratchet fails when a threshold or floor is lowered; collects all of `src/` | Held: M1-M3 below |
| QA-9 | Domain line coverage is noisy (R3) | Held: 4358-4365 of 4481 lines over 6 runs; domain lines threshold set 2 points under |

## Mutation checks
Full output in [mutation-checks.md](../../../evidence/QA-10/mutation-checks.md).
- Mobile threshold 87 → 86 → `coverage-ratchet failed: ... global.statements is 86, below 87 at the floor`, exit 1.
- Threshold and floor both to 79 → ratchet fails against the Git baseline, and the new `not ok 33 - every mobile coverage threshold ... at least the 80% target` and `not ok 35 - the floor carries the target too ...`.
- Domain branches threshold and floor to 79 → ratchet fails, `not ok 34`, `not ok 35`.
- Mobile statements threshold 95 (above measured) → `Jest: "global" coverage threshold for statements (95%) not met: 89.31%`, exit 1.
- Domain branches flag 96 → `exact branches coverage 1107/1175 (94.2128%) does not meet the threshold of 96%`, exit 1.
Tests-first: the target tests failed on the old numbers (2 of the 3-test draft failed on 36.19; the final three tests fail at 79, above). The thresholds and tests share one commit, so the log does not show red first; the mutations stand in for it.

## Review findings left open
code-reviewer, tdd-guide and security-reviewer: no critical or high.
- low · `docs/evidence/QA-10/coverage-measurement.md` · Linux hosted coverage is not measured, only inferred from the green hosted run on main at the old thresholds. Headroom is 2.3-2.7 points on every metric. First hosted run after integration should be read; if a metric lands within 1 point, lower that one by 1-2 (still above 80) with the reason recorded.
- low · `coverage-ratchet.test.mjs` `domainFlags()` · matches only `--flag=N`; a space-form duplicate flag is invisible to the new tests but caught by the ratchet's exact `DOMAIN_PATTERN` and its test 1. Left: not a hole in the gate.
- low · the floor test does not check the floor's key set; it still fails on a missing key. Left.
- low · 2-3 points of headroom lets a small slip pass silently; deliberate, against flakiness.

## Left undone, and why
Nothing in the scope. The card needed no new coverage tests: measured coverage already exceeded 80% on every metric.

## Found for other goals
None.

## Requests for other lanes' files
None. `gate-wiring.mjs` QUALITY_FILES was deliberately not touched: the new tests were added to the already-listed `coverage-ratchet.test.mjs` rather than to a new file.

## Decisions forced (for the tracker decision log)
- Thresholds are set at "at or above 80%", not exactly 80: the measured levels are 84-91%, and an exact 80 would let 9 points of coverage vanish unseen, against docs/23 §9 rule 3 ("a diff that raises coverage raises its thresholds"). Mobile 87/83/81/88, domain 95/92/95 (measured rounded down, about 2 points of headroom for run noise and Linux).
- The floor (`coverage-floor.json`) was raised with the thresholds. docs/23 §9 asks for a stated reason for changing the floor: the card itself raises it, upwards only, and `source` in the file now points to `docs/evidence/QA-10/coverage-measurement.md`. The QA-9 evidence §5 stays the initial floor; the ratchet requires the floor to be at least that, which holds.

## Traps hit
- A new `scripts/quality/*.test.mjs` file fails `gate-wiring.test.mjs` test 57 until it is listed in `QUALITY_FILES` (a guarded list). Tests were moved into `coverage-ratchet.test.mjs` instead.
- Shell: this environment's hook rewrote a `( ...; tail )` one-liner into a parse error; plain commands worked.
