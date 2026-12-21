# Handoff — G18.app · Join gym, gym card and operational permissions attempt 1 · plan/g18-app · HEAD is in the final block

**Outcome claimed.** An invited adult signs in by phone code, enters the gym's invite, confirms, and lands on the card of that gym; Gym permissions (N-05) explains what the gym keeps and what stays private; a declined invite, a wrong phone and a minor each leave nothing linked and a working personal app; no member-facing gym screen shows staff-only text (H1). Linked-member access no longer reads `gym_members` directly.

**Honest notes on order.** The failing runs are in `docs/evidence/G18.app/red-01..20-*.txt`. Written together with their code, with no RED capture: `card-standing.test.ts`, `use-my-gym-card.test.tsx`, `no-fitness-sharing.test.ts`, `gym-link-copy.test.mjs` (the tdd-guide audit confirmed this list). The H1 screen test was red for one screen only (the freeze screen, red-13): the other screens were already clean, so that test is mainly a regression guard.

## Done when

| Box                                                                                                                                 | Met                               | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ----------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| AC07 passes on an Android release build in English and Hindi (journey)                                                              | yes                               | Release APK `com.fitlog.app.journeys` with the gym pilot (`build-apk.mjs --gym-pilot`), OnePlus CPH2381 Android 14, 21 Dec 2026, replay 646xx. `docs/evidence/G18.app/phone/run-1/summary.json`: G18E (English) and G18H (Hindi) passed, plus G18D (decline), G18W (wrong phone) passed; G18M (minor) passed in `phone/run-2-minor/summary.json` (run-1's G18M was a harness fault, no test number left, see the README). Each journey signs in by phone code, enters the invite, reaches the preview, and the server end state is judged (`scripts/journeys/gym-link-judge.mjs`, tested). English and Hindi captures of the card and N-05 are in the run folders. |
| A declined invite leaves a working personal app, and no trainer, body-sharing or diet fields exist (tests)                          | yes                               | Decline: `gate-gym-invite.test.tsx` (decline returns to the same setup step, no claim, no save), `join-flow.test.tsx` ("Not now leaves without a single call", "declining the preview sends no claim"), phone G18D (decline, back at setup, Next saves the next step, server: row unlinked, invite unclaimed). No such fields: `no-fitness-sharing.test.ts` (permissions schema is exactly three keys, the card has only operational parts, a planted `trainerId`/`shareBodyEntries`/`dietPlan`/`shareHealth` makes the card unreadable, copy scan), plus `gym-permissions.test.tsx` "has one switch, no consent or share control".                                |
| N-05 explains operational ownership and the private personal-data boundary (screen test and capture)                                | yes (capture is light theme only) | `gym-permissions.test.tsx` (11 tests plus a Hindi test; both themes, 200% text). Phone captures `phone/run-1/G18E/g18-n05-{records,private,messages}.png` (English) and `phone/run-1/G18H/g18-n05-*.png` (Hindi). The phone was in its light appearance and I changed no device setting, so there is no dark phone capture; the dark theme is the screen test.                                                                                                                                                                                                                                                                                                     |
| H1: no member-facing gym screen shows a linked member the staff-only notes, tags or `external_id` of their own record (screen test) | yes                               | `apps/mobile/src/features/gym/__tests__/h1-member-screens.test.tsx` (21 tests, both themes): card, Gym permissions, member record, receipt, freeze screen, join flow and join preview with sentinels planted in notes, tags, `external_id` and every staff-typed text; a card whose member row carries `notes`, `tags` or `external_id` is refused whole; the printed receipt omits the reason for a member (red-20); staff still see the freeze reason (no over-hiding). Mutation-checked, see below.                                                                                                                                                             |

## Acceptance evidence

G18.app is not the last prover of AC07 or AC13 (G23 is last for both). No row of `docs/plan/ACCEPTANCE.md` was written.

| Ledger row                                                                                               | Run (build or environment, date)                                           | Result                                                      | Evidence                       | Row written here? |
| -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------- | ------------------------------ | ----------------- |
| AC07 (app level: invited adult verifies phone and reaches the right card; minor and wrong phone refused) | Android release build, gym pilot, phone CPH2381, replay 646xx, 21 Dec 2026 | pass (Android only; no iOS build here)                      | `docs/evidence/G18.app/phone/` | no                |
| AC13 (Hindi for the member-gym flows: join, card, N-05)                                                  | same Android build, Hindi chosen with the welcome language chip            | pass for G18.app's screens; the Hindi is unreviewed (OW-13) | `phone/run-1/G18H`             | no                |

## Gates

| Gate                                         | Command                                                                                                            | Result                                                                                                                                                                |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Standard gates (before the final fix commit) | `pnpm check`                                                                                                       | exit 0: coverage ratchet verified, typecheck, lint, `Tests: 5346 passed, 5346 total` (301 suites), plan build `131 goals ... plan.json and board.html match GOALS.md` |
| Standard gates after the review fixes        | `pnpm check`                                                                                                       | see "Final run" below                                                                                                                                                 |
| Coverage                                     | jest `--coverage` inside `pnpm check`                                                                              | statements 89.65, branches 85.91, functions 84.1, lines 91.01; floor in `apps/mobile/coverage-thresholds.json` raised 87/83/81/88 to 88/84/82/89 (raised only)        |
| Journey scripts                              | `pnpm journeys:test`                                                                                               | `# tests 273 # pass 273 # fail 0`                                                                                                                                     |
| Native export                                | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | `Exported: .expo/export-native`, exit 0 (run before the last review-fix commit, which touches `gym-link-api.ts` and `ReceiptScreen.tsx` only)                         |
| Backend suites                               | not run                                                                                                            | no migration, `packages/domain` or `scripts/backend` change in this diff                                                                                              |
| Privacy checks before security-reviewer      | P1 exit 1, P2 exit 0, P3 and P3b (in-worktree `git grep ... main --`) exit 1 and 0, P4 `state Done`, P5 exit 0     | all "corrected"; the override text was supplied to the reviewer anyway                                                                                                |

## Inherited and used

| From         | Claim                                                                                                                                | Held?                                                                                                            |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| G18.api      | `gym_workspaces_v1`, `my_gym_card_v1`, lookup/claim/utility/unlink RPCs, strict card, H1 stripping in `gym_account_v1` for non-staff | yes. Used as stated; the member card schema is strict and a planted `notes` field makes it unreadable.           |
| G18.api      | Test numbers `916000000101..` in the replay's own config copy                                                                        | yes, reused in `tools/replay.mjs` (now 40 numbers)                                                               |
| G17.app      | Route table, shell access, D19 staff skip                                                                                            | yes; the skip was extended (see decisions)                                                                       |
| QA-11 / QA-3 | Journey harness, wrapper pattern                                                                                                     | yes; one fix needed: the journey build stopped on a Sentry source-map upload step asking for a token (see traps) |

## Mutation checks

`docs/evidence/G18.app/mutation-checks.txt` has the exact output. Each was broken, a named test failed, the file was restored.

- Card member schema made non-strict (`.passthrough()`) → 5 failures (H1 refused-whole tests, `gym-link-api`, `my-gym-card`).
- `FreezeScreen` draws reasons for a member (`staffText = true`) → the freeze screen H1 test fails in both themes; `staffText = false` → the three staff tests fail.
- Not-now on the preview also calls `claimInvite` → 1 join test fails.
- `/gym/[gymId]/permissions` scope `gym-linked` → `personal` → 6 route tests fail.
- `staffSkipsSetup` `holdsStaffRole !== linked` → `holdsStaffRole` → 13 auth tests fail.
- Double-claim guard removed → the new same-tick double press test fails (the older test passed without the guard, so it was replaced by a stronger one).
- `membershipStanding` end made inclusive → 1 card-standing test fails.
- `loadGymAccess` reads another source → 1 access test fails.
- Journey judge: the three inversions (linked compare flipped, linked-row check removed, setup advance allowed everywhere) each fail a named `gym-link-judge` test.
- Hindi `permPrivateBody` replaced with English text → the new Hindi N-05 test fails.
- Not mutation-checked: the printed-receipt role check (red-20 shows the failing state before the fix), the pilot-off gate (the tdd-guide checked it: 1 gate test fails), the Join-flow offline mapping beyond its two new tests.

## Review findings left open

Reviews ran on `git diff main...HEAD` at HEAD ff244ab2's parent (code-reviewer, security-reviewer, tdd-guide, all model sonnet). No critical or high finding in any of them. Fixed after review: offline failures with `status 0` (medium), printed receipt reason (low), journey judge untested (high per tdd-guide), staff-still-see-reasons test, Hindi N-05 pin, the assertion-free H1 test.

Left open (not fixed):

- medium · `features/gym/join/GymJoinScreen.tsx:26-37` · a successful claim whose access re-read fails or is slow ends on `/today` after 10 s without saying the member joined. The Gym tab shows it on the next refresh. Fix needs `ShellProvider` to expose the refresh outcome (S3 file); not done.
- medium · `features/auth/OnboardingGate.tsx:150-163` · same situation inside the setup gate: if the access read times out right after a claim, the member sees the setup step again with no hint. Re-entering the code is safe (repeat claim by the same user answers linked).
- low · `GymPermissionsScreen.tsx` `answered` override is not cleared when a newer card arrives.
- low · after "Leave gym" the session keeps skipping setup until the next gate run (stored admission); `setup_step` on the server is untouched so the next online start asks for setup.
- low · `shell/access.ts` `toGymAccess`, `RoleRow`, `LinkRow` are only used by tests now; left because tests pin the mapping.
- low · `/gym-join?code=` is accepted but nothing emits or preserves such a link (`deep-link.ts` drops it on a signed-out return). No deferred link across an install.
- low · `GYM_JOIN_NOTICE_VERSION = 'development-notice:v1'` is a placeholder until counsel approves a notice (same as the import flow); a launch blocker for real gyms, not for this goal.
- low · the linked-only setup skip is not tied to the pilot flag (a non-pilot build with a linked account lands on the card).
- low · `no-fitness-sharing.test.ts` scans English copy only and its forbidden-word list is brittle; the Hindi copy has the new N-05 pin.
- low · tdd-guide: no gate-level test for "decline, finish setup, no Gym tab" (G18D shows setup continues; unit tests cover the tab); `FreezeScreen.tsx` is mostly staff paths with low coverage (pre-existing).

## Left undone, and why

- No challenge switch in N-05 (no backend, G22). No check-in button (G19.app). No deferred link across install or domain association.
- No dark-theme phone capture of N-05 (device settings are off limits; the in-app theme switch is not reachable before linking). The dark theme is covered by the screen test.
- No iOS build or run (the card asks for Android; AC07 and AC13 need iOS at G23).
- The journeys ran on the APK built from commit `3850a81e`. After it I changed `data/gym-link-api.ts` (offline status 0 mapping) and `features/gym/ReceiptScreen.tsx` (printed reason), neither of which the journey paths touch, plus prettier whitespace in app files. I did not rebuild and rerun; a verifier who wants the exact HEAD can: `node scripts/journeys/build-apk.mjs --gym-pilot ...` then `docs/evidence/G18.app/tools/phone-run.sh`.
- Hindi is unreviewed (OW-13); no Hindi review work done.

## Found for other goals

- G19.app: the card has no check-in; the member card is the screen to add it to (`GymCardScreen.tsx`).
- G23: the AC07 and AC13 rows need iOS release builds of the same commit and the dark capture of N-05.
- S3 (shell): expose the refresh result from `ShellProvider.refresh()` (it is synchronous and leaves `gyms` stale until the read resolves), so the join host can show "joined, could not load yet" instead of waiting.

## Requests for other lanes' files

Edits I made outside S5 because the card or the journey needs them, minimal diffs (G16.app and G17.app did the same):

- S3: `shell/routes.ts` (two routes), `shell/start-target.ts` (a linked-only member starts on their card), `shell/access.ts` (`loadGymAccess` from `gym_workspaces_v1`), `shell/GymTabScreen.tsx` ("Enter invite code"), `features/auth/OnboardingGate.tsx`, `SetupStepScreen.tsx`, `staff-skip.ts`.
- S4: `lib/i18n/gym-join-copy.ts` (new), `en.ts`, `hi.ts`.
- S8: `data/gym-link-api.ts` (new).
- S7: `scripts/journeys/*` (`--gym-pilot`, `gym-link-copy`, `gym-link-judge`, `seed-gym-link`, the Sentry strip in `build-apk.mjs`), `journeys/flows/g18-*.yaml`, `coverage-thresholds.json` (raised).
  Please accept or rework these in the owning lane.

## Decisions forced (for the tracker decision log)

1. **D19 reversal for linked-only members.** `staffSkipsSetup` is now `holdsStaffRole !== linked`: a linked-only member skips personal setup and starts on their gym card; a member who is both staff and linked, or neither, gets setup. The server `setup_step` is left alone (same as staff).
2. Join entry points: the first setup step ("I have a gym invite", pilot only), the Gym tab, the workspace switcher, and `/gym-join?code=` (prefills, never auto-sends).
3. Shared "either" routes (`member`, `receipt`, `freezes`) still load through `gym_account_v1`, which the server already strips for non-staff; the screens also hide staff text from a member (defence in depth, H1).
4. Hindi in the journey: a member picks Hindi with the welcome language chip (the language choice is a device preference, not the profile's), so the Hindi journey taps the chip first.
5. A minor is refused at claim with `not_adult` (a profile bypassing onboarding's age check, as G18.api's tests); the journey uses such a profile.
6. The journey build now strips `SENTRY_AUTH*` and sets `SENTRY_DISABLE_AUTO_UPLOAD`, so it never uploads source maps.

## Traps hit

- `jest.mock` factories read a top-level `const ACCOUNT` as another object (hoisting); a `mock`-prefixed name fixed it.
- The copy-literal scanner flags `setError('key')` calls and constant placeholders: the join flow uses `setProblem` and a copy key for the code placeholder.
- The preview's Join button is below the fold on the phone; flows must scroll to it, not wait for it.
- The journey build failed on the Sentry upload step; the journey build now disables it.
- Language is a device preference: seeding the profile locale `hi` does not change the app language.
- The replay's phone block of 12 numbers ran out after trial runs; accounts are deleted through the admin API to free them, and the replay tool now adds 40.
- zsh treats `"$A:run-1"` as a modifier; use `${A}`.
