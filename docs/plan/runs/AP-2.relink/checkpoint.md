# AP-2.relink checkpoint (attempt 1, branch plan/ap-2-relink)

All five boxes are done and the handoff is written (docs/plan/runs/AP-2.relink/handoff.md). Nothing remains but verification.

- Box 1 split: commit 4fb44928. Box 2 and 3: backend, contract 0.13.0, migration, fixture, suites, mutations (57387ec7 and later). Box 4: client and UI (a07ec660, c34f150a, 0b7e5463). Box 5: journey flow, seed and check (be6cd1f4), phone run PASS recorded in docs/evidence/AP-2.relink/journey-run/.
- Final gates: pnpm check exit 0 (264 suites / 4902 tests), expo export native OK, pnpm backend:test:replay-relink all 13 suites passed on a fresh replay, node --test scripts/backend 233 pass, scripts/journeys 68 pass.
- State: my replays (fitlog_ap2relink_replay 627xx, fitlog_qa11_replay 586xx) are stopped; the phone lock is released and the journey app uninstalled; the migration was never applied to the shared 55321 stack (the integrator does that).
