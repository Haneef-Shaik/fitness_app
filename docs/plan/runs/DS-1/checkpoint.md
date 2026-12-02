# Checkpoint — DS-1 · Colour tokens and theme

attempt 2 · branch `plan/ds-1-colour-tokens` · base main `5255e35`, merged with the earlier attempt's
checkpoint `77f565d`

## Steps done

1. Adopted the earlier work and ran every gate and mutation it had left UNRUN
   (`docs/evidence/DS-1/runtime-2026-12-02.md`). Boxes 1 and 2 are met.
2. Fixed the code-review, security-review and tdd-guide findings: the high and the mediums, each test
   first.
3. Box 3:
   - Root-caused and fixed the release sign-in blocker in `src/data/cache.native.ts`: writes went through
     an unkeyed transaction connection. Safe recovery was added, test first.
   - `app.config.ts` gained the id `com.fitlog.app` and a splash image.
   - The native tab colours were themed.
   - Today was captured in Dark and Light on a release build, beside Figma page 02.
4. Gates are green: `pnpm check` (736 mobile tests) and the both-platform export. The handoff is written.

## Next step

None for DS-1. It is ready for verification.

## Surprises

- The release bug was in expo-sqlite's transaction API, not in stale files.
- The scratchpad is shared between parallel agents. Use a unique subfolder.
