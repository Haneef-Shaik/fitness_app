# QA-9 · Attempt 2 evidence (3 December 2026)

| Field | Value |
|---|---|
| Branch | `plan/qa-9-ratchet-gates`: the attempt-1 checkpoint branch `codex/checkpoint-2026-11-02-qa9` merged (`--no-ff`) onto `main` at `1235bf7` |
| Machine | Local macOS (Darwin 27.2.0), Node v22.23.1, pnpm 10.27.0, `pnpm install --frozen-lockfile` |
| Backend | The shared local stack on 55321, read-only as `pnpm backend:test` is designed |
| Hosted CI | Not run: this session cannot push or open pull requests. The box-3 probe is prepared (§4) |

Raw logs were kept in the session scratchpad; the lines below are copied from them verbatim.

## 1. The merge exposed a touched-format bug, fixed test first

After the merge, `pnpm check` failed at `touched-format` naming about 50 files that only `main` had
changed (DS-3, PL-1, G14.app, QA-2). The cause: the fork point `1235bf7` does not hold
`scripts/quality/touched-format.mjs`, so `ruleStart` moved the base to the parent of `06c8220` (the
commit that adds it), which is `c8a5d57` on the old `main`, *behind* the fork point. The same would
have happened in hosted CI on the integration push (`github.event.before` = `1235bf7`).

Fix: the base only moves forward. When the rule's start is an ancestor of the fork point
(`git merge-base --is-ancestor`, exit 1 = no, anything else throws), the fork point stays the base.

- **RED** (`node --test --test-name-pattern='merged main|ancestry' scripts/quality/touched-format.test.mjs`, before the fix):
  ```
  not ok 1 - a branch that merged main before main holds the rule is measured from the fork point, so main-only files never count as touched
    expected: '7d40467aa3157f26b1a6043f2a53995c5259dad6'
    actual: '9578f3851249c75370e32abf5439bfbeac4b6cb6'
  not ok 2 - when the ancestry of the rule start cannot be read, the base is never guessed
    error: 'Missing expected exception.'
  # pass 0
  # fail 2
  ```
- **GREEN**: `node --test scripts/quality/touched-format.test.mjs` → `# pass 19`, `# fail 0`.
- **Mutation** (the clamp disabled as `if (false && first && isAncestor(…))`, then restored):
  ```
  not ok 10 - a branch that merged main before main holds the rule is measured from the fork point, so main-only files never count as touched
    expected: '1d8e9ad8fba0b0bb74cf975acb7f6c1c3c8a4058'
    actual: 'ac32ca720f41c65b4c62fbe1c39cfd2cac66b2e0'
  not ok 11 - when the ancestry of the rule start cannot be read, the base is never guessed
  # pass 17
  # fail 2
  ```
- **On this repository** (`node scripts/quality/touched-format.mjs`):
  `Formatting verified: the 19 touched JavaScript and TypeScript files match Prettier 3.6.2 with .prettierrc.json. Base: main@1235bf7279d2, after the parent of 06c822050d76, which adds scripts/quality/touched-format.mjs.`

## 2. Thresholds re-measured on current main and raised

Method and per-metric counts are in [coverage-baseline.md §5](coverage-baseline.md#5-baseline-thresholds-attempt-2-re-measured-on-current-main-3-december-2026).
Mobile 2 runs identical; domain 5 runs (branches and functions identical, lines 533–537 of 583).

| Package | Metric | Was | Now |
|---|---|---|---|
| Mobile | statements / branches / functions / lines | 12.23 / 10.57 / 10.23 / 18.67 | **36.19 / 31.17 / 27.44 / 49.96** |
| Domain | lines / branches / functions | 91.42 / 86.90 / 90.59 | **91.42 / 87.22 / 90.59** |

`apps/mobile/coverage-thresholds.json`, `scripts/quality/coverage-floor.json` and the domain `test`
flags were raised together. Nothing went down.

## 3. `pnpm check` fails when a threshold is lowered (box 1, seen at the new values)

Each edit was uncommitted and restored with `git checkout --`; `git status` was clean after.

- Mobile `statements` 36.19 → 36.18 in `apps/mobile/coverage-thresholds.json`; `pnpm check` exit 1:
  ```
  coverage-ratchet failed:
  - apps/mobile/coverage-thresholds.json global.statements is 36.18, below 36.19 at the floor (scripts/quality/coverage-floor.json); coverage thresholds never go down
  ```
- Domain branches 87.22 → 87.21 **and** the floor lowered with it; `pnpm check` exit 1 (the Git baseline catches what the floor alone cannot):
  ```
  coverage-ratchet failed:
  - packages/domain/package.json --test-coverage-branches is 87.21, below 87.22 at scripts/quality/coverage-floor.json at HEAD@bccb219a5e65; coverage thresholds never go down
  - scripts/quality/coverage-floor.json domain.branches is 87.21, below 87.22 at scripts/quality/coverage-floor.json at HEAD@bccb219a5e65; coverage thresholds never go down
  ```

## 4. Box 3 probe: branch `plan/qa-9-probe-lint`

One commit on top of the goal branch's implementation head, adding
`apps/mobile/src/qa9-lint-probe.ts`:

```ts
export const qa9LintProbe = '#ff0000';
```

It is Prettier-clean and type-correct, so the ratchet, touched-format and typecheck steps pass, and the
design-token rule (`no-restricted-syntax`, `apps/mobile/eslint.config.js`) refuses it. Simulated hosted
run (`CI=1 GITHUB_ACTIONS=true FITLOG_CONTRACT_BASELINE=1235bf7279d26570b1ce930b5126b3b16901129c pnpm check`
on the probe branch), exit 1:

```
Coverage ratchet verified. Mobile (apps/mobile/coverage-thresholds.json): statements 36.19, ...
Formatting verified: the 20 touched JavaScript and TypeScript files match Prettier 3.6.2 with .prettierrc.json. Base: FITLOG_CONTRACT_BASELINE@1235bf7279d2, ...
> tsc --noEmit
> eslint . --max-warnings=0 && node scripts/test-design-rules.cjs
  3:29  error  Use semantic theme colors. Define palette values in src/theme/themes/  no-restricted-syntax
✖ 1 problem (1 error, 0 warnings)
 ELIFECYCLE  Command failed with exit code 1.
```

The same simulation on the goal branch without the probe exits 0. The hosted run and its link are
still owed: see the handoff for how to get it.

## 5. Gates on the goal branch

| Gate | Result |
|---|---|
| `pnpm check` | exit 0; mobile `Tests: 264 passed, 264 total`; domain exact lines 534/583, branches 273/313, functions 106/117 |
| `pnpm check` in simulated CI mode (baseline `1235bf7…`) | exit 0 |
| `node --test scripts/quality/*.test.mjs` | 99 pass, 0 fail (run inside `pnpm check` by mobile `test:ci`) |
| `node --test scripts/ci/*.test.mjs` | 43 pass, 0 fail (no workflow file changed) |
| `pnpm backend:test` | exit 0; `# tests 39`, `# pass 39`; every integration suite passed |
| `expo export --platform ios --platform android` | exit 0, `Exported: .expo/export-native` |
