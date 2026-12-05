# DS-5 checkpoint (attempt 1, branch plan/ds-5-shell-navigation)

## Done
- Entry gate, branch, main merged (0858124), install.
- Step 1: architecture record 004, scripts/native-versions.cjs, src/shell/__tests__/native-floors.test.ts, docs/evidence/DS-5, ledger row DEC-12 (MS-2) written pass (DS-5 is the only prover).
- Step 2: src/shell (workspace, staff-actions, tabs, use-tabs, ShellProvider, GymTabScreen), both layouts per shell driven by tabsFor, (member)/gym.tsx route, new strings joinGym etc. (en and hi; Hindi unreviewed).
- Step 3: routes table, deep-link resolver, access loaders, ShellGate wired into the root layout; root-layout-gate and root-language tests got pass-through mocks for the shell (no assertion changed).
- Gates run: pnpm check exit 0 (Tests: 1662 passed, 64 suites), native export exit 0.
- Mutation checks: docs/evidence/DS-5/mutation-checks.txt (18 mutants; one survivor was a redundant guard, removed).

## Next
- Sub-agent reviews (code-reviewer, security-reviewer with QA-2 override, tdd-guide; model sonnet), fix critical/high.
- Rerun pnpm check and export after fixes; write docs/plan/runs/DS-5/handoff.md; final commit.
