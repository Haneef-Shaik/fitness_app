# Checkpoint — G14.app · Strings catalog, locale formats and the Hindi spine

Attempt 2 · branch `plan/g14.app-i18n-hindi-spine` · base `main` 5255e35. It adopts attempt 1's work
(Codex, no shell, every test unrun) through merge `b91a34d`.

## Steps done (attempt 2)

1. **Adopted attempt 1 and ran everything.** Merged `codex/checkpoint-2026-11-02-g14-i18n` with no
   conflicts and ran `pnpm install --frozen-lockfile`. All 67 inherited i18n tests passed, along with
   typecheck, lint and the scan CLI. 17 inherited mutations were all killed (run 1).
2. **Fixed review findings** M1, M2, L1, L2 and L3, test first (`0416dc4`).
3. **Proved box 3 against the contract on `main`** (`profiles.locale`):
   - migration and type tests;
   - a real MemberProvider + ProfileScreen + member-cache round trip (`0416dc4`).
4. **Stated the catalog rule in docs/23 §9 rule 4.** A test pins the text, and the scan's walk is
   checked against an independent walk of `src/` (`5fed2b6`).
5. **Mutation run 2**: 13 mutations, all killed (`7513eb1`).
6. **Self-review** with code-reviewer, security-reviewer and tdd-guide:
   - closed the tdd gaps and formatter lows (`bc5a5e2`);
   - mutation run 3: 6 mutations, all killed (`3075650`);
   - updated the notes (`e751b9b`).
7. **Gates passed on `e751b9b`**: `pnpm check` and the native export.
8. **Handoff written.**

## Next step

None in this goal. The verifier reads `handoff.md`.

## Surprises

- The profile contract for the language already exists on `main`: the `profiles.locale` check, the update
  grant and the own-row policy. Attempt 1 called it missing.
- Local persistence in the shipping app is the encrypted member cache, which predates this goal. The
  device-copy provider is unmounted, and its mount is an S3 request that depends on onboarding.
