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
8. **Handoff written** (`ec2731c`).
9. **Coordinator follow-up: the open High fixed.** Lane ownership was waived for this change.
   - Wrote `root-language.test.tsx` first and saw it fail (RED on `ec2731c`).
   - Mounted `LanguageProvider` around `MemberProvider`, and onboarding now sends `getCurrentLocale()`
     (`647da88`).
   - Mutation run 4: 4 mutations, all killed (`798c28a`).
   - Gates re-run green on `798c28a`, and the handoff was updated.

## Next step

None in this goal. The verifier reads `handoff.md`.

## Surprises

- The profile contract for the language already exists on `main`: the `profiles.locale` check, the update
  grant and the own-row policy. Attempt 1 called it missing.
- Local persistence was first only the encrypted member cache, which predates this goal. The device copy is
  now mounted too, together with the onboarding fix, which it needed to avoid a PRD §5.3 regression.
