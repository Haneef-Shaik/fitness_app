# Handoff — DS-5 · Shell and navigation        attempt 1 · plan/ds-5-shell-navigation · code at 6981879 (this file is the next commit)

**Outcome claimed.** Both tab sets come from one `tabsFor(workspace, role)` seam, every route resolves identity, tenant, consent and entitlement before its screen mounts (a denied or missing route returns to the current workspace), and the minimum OS and native versions are in architecture record 004 with the DEC-12 (MS-2) row set to pass.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| Shell tests cover both tab sets through one `tabsFor(workspace, role)` seam. Member: Today · Train · Food · Progress · Gym, with Gym hidden until enabled and Join gym when unlinked. Staff: Today · Members · Money · Visits · More, with restricted actions absent for front desk. | yes | `apps/mobile/src/shell/__tests__/tabs.test.ts` (member tabs per Gym state; staff tabs for owner, manager, front desk; fail-closed for any other role; 28-row action matrix; per-role action set equals `canDo`), `layouts.test.tsx` (web and native layouts render exactly what `tabsFor` returns, including a planted tab set), `gym-tab.test.tsx`, `shell-provider.test.tsx` (pilot default hidden). `pnpm exec jest src/shell` result: all pass (see Gates). Limit: front-desk restrictions are proven at the seam (`ShellTab.actions`); no screen renders actions yet (S5 does). |
| Deep-link tests resolve identity, then tenant, consent and entitlement before showing content; a denied or missing route returns to the current workspace. | yes | `deep-link.test.ts` (74 tests: order identity, route and tenant, consent, entitlement; foreign tenant and missing route give the same answer; fallback is never a route the same context denies), `shell-gate.test.tsx` (gate never mounts a denied screen, replaces once, returns to the gym the member was in), `shell-navigator.test.tsx` (4+1 cases in a real expo-router navigator: allowed staff route, foreign gym, missing route, unreadable gym list, gym workspace whose role is unreadable). Limit: no real route carries consent or entitlement yet, so that part of the order is proven with injected rules. |
| The minimum Android and iOS versions and the native dependency versions are in the architecture record, and the DEC-12 (MS-2) ledger row has a pass result. | yes | `docs/architecture/004-minimum-os-and-native-versions.md` (iOS 16.4, Android 10 / API 29 promise on a build minSdk 24, generated version table). `native-floors.test.ts` compares the record with the installed packages and the evidence manifest on every run. Ledger row DEC-12 in `docs/plan/ACCEPTANCE.md` is `pass · 2026-12-05 · ...`. Evidence: `docs/evidence/DS-5/README.md`, `merged-release-manifest.xml`. |

## Acceptance evidence
| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| DEC-12 (MS-2) minimum OS and native versions | installed packages at lockfile versions (Expo 57.0.34, React Native 0.86.3), Android release manifest merge on JDK 17 and SDK 36, iOS prebuild, 2026-12-05 | pass: iOS 16.4, Android 10 supported on a build floor of API 24 | `docs/evidence/DS-5/README.md`, record 004 | yes (DS-5 is the only prover) |

Limits stated in the evidence: no device or simulator ran Android 10 or iOS 16.4; the Android build was a manifest merge, not a full APK; no iOS build was made.

## Gates
| Gate | Command | Result |
|------|---------|--------|
| Check | `pnpm check` (run from the worktree root) | exit 0; `Test Suites: 66 passed, 66 total`, `Tests: 1745 passed, 1745 total`; `plan.json and board.html match GOALS.md` |
| Coverage ratchet and format | inside `pnpm check` | `Coverage ratchet verified.`, touched-format clean, eslint `--max-warnings=0` clean |
| Native export | `pnpm exec expo export --platform ios --platform android --output-dir .expo/export-native` in `apps/mobile` | exit 0, `Exported: .expo/export-native` (android and ios hbc bundles) |

`pnpm backend:test` not run: no supabase, domain, scripts/backend or `src/data` file changed, and the shared local stack was left alone.

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| DS-4 | Component kit (`Screen`, `StatePanel`, `AppButton`, `AppText`) and `renderKit` harness | yes, used for the gate panel and Gym tab |
| DS-3 | Reanimated fake and motion providers for tests | yes; import order matters (`@/motion` first) in the navigator test |
| DS-1/DS-2 | Theme tokens, `t()` | yes, no literal user-facing string added outside the catalogs |
| DEC-12 / PRD 19.1 | PRD target iOS 16, Android 10 | partly: iOS 16 not reachable (every Expo SDK 57 podspec needs 16.4); Android 10 holds |

## Mutation checks
Full list with the first failing test per mutant: `docs/evidence/DS-5/mutation-checks.txt` (61 mutants, 61 killed, 0 survived). Examples:
- front desk granted refunds → `staff action matrix ... charge.refund` fails.
- consent checked before tenant → 18 deep-link tests fail.
- gate renders children for a denied route → shell-gate tests fail.
- fallback returns into a gym whose role is unconfirmed → `never returns a fallback that the same context would deny` fails.
- grace never expires on its own → `ends the grace period on a timer` fails.
- pilot on by default → `gym-pilot.test.ts` fails.
Two mutants showed SURVIVED once in a full run because a grace-boundary test raced a zero-length timer; its timers are now held and both were killed on three reruns.

## Review findings left open
Two rounds of `code-reviewer`, `security-reviewer` (QA-2 override first) and `tdd-guide`, all sonnet. No critical findings. Fixed: unmounted-Stack redirect, stale memoised workspace, `memberId=new`, web links, repeated memberId, consent ties, fallback into an unconfirmed gym (high), grace timer, real auth status on failed reads, dead i18n keys, second source of staff role, vacuous test ids, pilot default and id-shape tests. Left open:
- medium · `routes.ts` `/membership`, `/freezes`, `/plans` · scopes are role-blind (front desk passes the gate); S5 screens must apply `canDo`. Box 1 restriction is proven at the seam only.
- medium · `ShellGate.tsx` · "Checking access" has no timeout while gym memberships load on a hanging connection; no back control. Needs a load timeout (follow-up).
- low · `routes.ts` · the pilot flag gates only `/gym`; `/gyms`, `/gym-new` and gym-scoped routes open by link with the flag off. Decision needed whether they are pilot routes.
- low · `ShellGate.tsx` · an unfocused screen is not re-resolved until it regains focus (`isFocused()` snapshot). Server (RLS) stays the authority.
- low · `access.ts` · linked/staff access ignores closed gyms and archived members; the server denies the data.
- low · `shell-gate.test.tsx` · the gate itself never sees a route with consent or entitlement (`ROUTES` has none yet).
- low · `layouts.test.tsx` · render order of tabs and the native icon wiring are not asserted.
- low · evidence manifest shows Expo defaults `allowBackup="true"` and `SYSTEM_ALERT_WINDOW` in a release build (not a DS-5 change).

## Left undone, and why
- Offline staff cold start has no cached access, so staff routes fail closed until gym memberships load (personal logging still works).
- The Gym tab label can flip from Gym to Join gym once memberships load.
- Entitlements always read as unavailable until the paywall (S6) supplies them; any route naming one is denied.
- Android 10 is a support promise on a build minSdk of 24. Owner decision needed on whether to raise minSdk to 29.

## Found for other goals
- S5: apply `canDo` on role-blind staff screens (`/membership`, `/freezes`, `/plans`) and render `ShellTab.actions` on More.
- S6: supply entitlements to `ShellProvider`.
- Gym-join goals: the Join gym tab only explains; the invite and claim flow is theirs.
- A follow-up goal for `android.allowBackup: false` and dropping `SYSTEM_ALERT_WINDOW` in `app.config.ts`.

## Requests for other lanes' files
- None required. `en.ts`/`hi.ts` carry three new strings (`joinGym`, `joinGymBody`, `checkingAccess`). Hindi is unreviewed (OW-13).

## Decisions forced (for the tracker decision log)
- iOS minimum recorded as 16.4, not the PRD's 16 (no Expo SDK 57 package supports 16.0).
- The route gate is the root Stack `screenLayout`, not a wrapper around the Stack, so navigation state survives a denial.
- Gym roles may stand for 5 minutes through a failed refresh, never past an auth failure; consent is never carried across a failure.
- A denied route falls back to the gym workspace only when its staff role is confirmed; otherwise to the personal workspace.
- Gym tab is controlled by the build flag `EXPO_PUBLIC_GYM_PILOT=1`, off by default.

## Traps hit
- `expo prebuild` rewrites `package.json` scripts; reverted.
- Prettier on a whole folder reformatted unrelated i18n files; restored from `main` (the diff touches only `en.ts`, `hi.ts` and the root-language test there).
- Test ids made only of digits made upper-casing a no-op, so three tests were vacuous; replaced with hex-letter ids.
- A zero-length grace timer raced a boundary test; timers are held in that test.
- The `renderRouter` harness needs `@/motion` imported first, a theme and reduced-motion provider, and a `+not-found` route.
