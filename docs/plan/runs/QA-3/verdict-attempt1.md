# QA-3 verifier verdict, attempt 1: FAIL (19 Dec 2026)

Branch plan/qa-3 at a9c4b77d, judged against the narrowed card (bdd644f6). Boxes 1, 2, 3, 4, 5, 6, 7 and 9 are met. The verifier re-ran AC01, AC14 and AC38 on a clean HEAD build on the CPH2381: 3 of 3 passed.

Why it fails:
1. `node --test scripts/backend/*.test.mjs` fails (232 of 233): `journeys/flows/kb-6-code.yaml`, added by the branch, holds the local test phone number and OTP code, which `scripts/backend/check-auth-config.mjs` refuses. The handoff's gate table omitted this command.
2. Box 8 (keyboard) is not met as evidenced: the phone captures (runs 10, 13, 18, 19) come from dirty APKs built at 500ca789, before commit 6c74de01 changed `apps/mobile/src/ui/keyboard.ts`. `keyboard-mutants.json` is stale (5 of 7 `from` strings no longer match), and the Header and focus-move mutant specs are not committed.

Retry guidance:
1. Take the test number and code out of kb-6-code.yaml (header comment too); have the runner supply them as env variables read from supabase/config.toml at run time; extend `scripts/journeys/scrub.mjs` to cover the new names, with a unit test. `check-auth-config.mjs` and `node --test scripts/backend/*.test.mjs` must pass.
2. Add `node --test scripts/backend/*.test.mjs` to the handoff's gate table and to the checks run before claiming done.
3. Build the journey APK from a clean tree at the new HEAD and re-run the KB journey at normal text and at 200% text; commit the runs and record the clean build commit in README.md and journey-drift.md. Re-run the default suite if any other flow or app code changes.
4. Refresh keyboard-mutants.json so its `from` strings match keyboard.ts and re-run it; commit the Header and focus-move mutant specs into tools/.
5. Optional: assert the title style in header-large-text.test.tsx, move LARGE_TEXT into the theme, update the handoff to the narrowed card.

Everything else (p95 36.8 ms, 30.8 MB download, D17 parking, SC-1 weight, PRD, DEC-13, a11y audit) stood up and needs no rework.
