# DS-5 checkpoint (attempt 1, branch plan/ds-5-shell-navigation)

## Done (everything in scope)
- Entry gate, branch, install. Architecture record 004, scripts/native-versions.cjs, native-floors test, docs/evidence/DS-5, ledger row DEC-12 (MS-2) written pass (DS-5 is the only prover).
- src/shell: workspace, staff-actions, tabs (tabsFor), use-tabs, ShellProvider, ShellGate (root Stack screenLayout), GymTabScreen, routes table, deep-link resolver, access loaders; layouts (member and staff, web and native) render from tabsFor; strings added en and hi (Hindi unreviewed, OW-13).
- Two review rounds (code-reviewer, security-reviewer with the QA-2 override, tdd-guide; all sonnet). Round 2 high finding (fallback into a gym whose role is unconfirmed) fixed and tested; medium and low items fixed or listed in the handoff.
- Mutation checks: docs/evidence/DS-5/mutation-checks.txt, 61 mutants, all killed.
- Gates on the final code: pnpm check exit 0 (66 suites, 1745 tests); native export exit 0.
- Handoff written: docs/plan/runs/DS-5/handoff.md.

## Left
- Nothing. The verifier runs next.
