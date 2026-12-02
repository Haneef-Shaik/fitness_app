# Checkpoint — DS-1 · Colour tokens and theme

attempt 2 · branch `plan/ds-1-colour-tokens` · base main `5255e35` merged with the earlier attempt's
checkpoint (`codex/checkpoint-2026-11-02-ds1-theme`, `77f565d`)

The earlier attempt's long checkpoint (Codex phases, with everything UNRUN) is in git history at
`77f565d:docs/plan/runs/DS-1/checkpoint.md`. This file replaces it.

## Steps done

1. Adopted the earlier work: a `--no-ff` merge with no conflicts, then `pnpm install --frozen-lockfile`.
2. Ran every gate the earlier attempt left UNRUN. tsc, lint and 490/490 theme and ui tests pass, and
   `theme:generate` reports no diff.
3. Box 2 seen to fail: the probe file and G1 (unwiring). Mutations G1–G5, D, E and F1–F3 were run and
   restored. Evidence: `docs/evidence/DS-1/runtime-2026-12-02.md`.
4. `docs/THEMING.md`: the stale "until it is wired" sentence is replaced.
5. `.gitignore`: added `apps/mobile/android/` and `apps/mobile/ios/`.

## Next step

Box 3: Today in both themes on an Android release build, beside the archived Figma frames.
- Today renders only for a signed-in member (`MemberProvider`). The app has no demo mode, and the shared
  55321 stack must not be touched.
- Route: a disposable second Supabase project (scratch copy of `supabase/`, its own `project_id` and
  ports, never started from the repo root), a synthetic account on it, and a release build whose
  `EXPO_PUBLIC_*` values point at it.
- Fallback: report box 3 as partial, with the exact blocker.

Then: root `pnpm check`, the both-platform `expo export`, the three reviews, and the handoff.

## Surprises

- None in the runtime: every prediction held, except two small count differences explained in the
  runtime note.
