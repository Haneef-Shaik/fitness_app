# Checkpoint — DS-1 · Colour tokens and theme

attempt 2 · branch `plan/ds-1-colour-tokens` · base main `5255e35` merged with the earlier attempt's
checkpoint (`codex/checkpoint-2026-11-02-ds1-theme`, `77f565d`)

The earlier attempt's long checkpoint and handoff are in git history at `77f565d`.

## Steps done

1. Adopted the earlier work, then ran every gate and mutation it had left UNRUN
   (`docs/evidence/DS-1/runtime-2026-12-02.md`).
2. Boxes 1 and 2 are met. The guard was seen to fail, and the mutations G1–G5, D, E and F1–F3 ran.
3. Reviews (code, security, tdd) were run, and the high and two medium findings were fixed, each test
   first:
   - asset glyph backdrops, `momentum-asset-contrast.test.ts`;
   - guard scope per `src/` folder;
   - SVG `url(#id)` and `href` false positives;
   - signing files added to `.gitignore`.
4. Box 3 was attempted on a release build against a disposable Supabase project. It is blocked by the
   S8 local-cache error, and the cause is recorded in `docs/evidence/DS-1/today-release-capture.md`.
5. Gates are green on the final source: `pnpm check` (715 mobile tests) and the both-platform
   `expo export`. The handoff is written.

## Next step (resume here)

Box 3 only, once the encrypted local cache (`src/data/cache.native.ts`, MB-1/MB-3) works on a release
build:
- follow "To redo box 3" in `docs/evidence/DS-1/today-release-capture.md`;
- place the Today Dark and Light captures beside the two Figma PNGs;
- update the handoff's box 3 row.

## Surprises

- The scratchpad is shared between parallel agents. Use a unique subfolder.
- The release build fails at sign-in with an encrypted-cache error. MB-3's durable store has never
  been exercised on a release build before.
