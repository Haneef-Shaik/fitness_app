# QA-11 checkpoint (attempt 1, branch plan/qa-11-journey-suite)

## Plan
1. Toolchain smoke: own AVD `fitlog-qa11` (not 5554/5556/5558), release APK with own applicationId, one-line Maestro flow.
2. `scripts/journeys/`: replay stack `fitlog_qa11_replay` (586xx), fault proxy, seed, runner `pnpm journeys`.
3. Flows `journeys/flows/` AC01 and AC14 (kill after local feedback), server-side assertions.
4. Workflow draft at `scripts/journeys/ci/journeys.yml` (the workflow guard refuses new files in .github/workflows; S1 owns it).
5. `docs/evidence/devices.md`, tool choice record, broken-journey run, reviews, handoff.

## Done
- Entry gate: MB-3 and DS-5 Done. Branch renamed.

## Next
- Step 1.

## Surprises
- `scripts/ci/workflow-guard.mjs` refuses any workflow file other than the three reviewed ones, so the journey workflow cannot live in `.github/workflows/` without an S1 guard change.
- Root `test`/`check` scripts are pinned by `scripts/quality/gate-wiring.mjs`; journey tests get their own script.
