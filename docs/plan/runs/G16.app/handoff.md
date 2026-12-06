# Handoff — G16.app · Personal and operational gym workspaces        attempt 1 · plan/g16-app-workspaces · see `git log` (last code commit named below)

**Outcome claimed.** Staff switch between Personal and the gyms they hold a role in (O-01b, on `gym_workspaces_v1`), land in the owner, manager or front-desk shell, and see only what the PRD section 9 matrix gives their role; retired trainer routes and stale workspace preferences are refused; boxes 1 and 2 are met, box 3 is met by tests and device captures but not by the Figma comparison, which could not be done.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| Navigation, role-revocation and permission tests cover owner, manager, front desk and member contexts, with restricted actions absent rather than disabled. | yes | `shell/__tests__/route-permissions.test.ts` (route actions for owner, manager, front desk, member, retired roles; `/plans` and `/membership` denied to front desk as a missing route); `shell/__tests__/cold-start.test.tsx` (real navigator: front desk denied a cold link to `/plans`; manager downgraded to front desk leaves `/plans`; owner revoked leaves staff Today and the stored workspace is cleared); `features/gym/__tests__/gym-role-gated-screens.test.tsx` (member, plans and freeze screens: buttons absent for the role); `gym-staff-screens.test.tsx` (front desk shows no money, no Membership plans); `gym-provider.test.tsx` (`can` per role, downgrade); `shell/__tests__/matrix-parity.test.ts` (shell matrix equals the server's `gymPermissions`). Command `pnpm check`: 87 suites pass, see Gates. 31 guards mutation-checked, `mutations.md`. Device: `docs/evidence/G16.app/captures/en-frontdesk-*` show no money and no Membership plans. |
| Retired trainer routes cannot be reached by direct link or a stale workspace preference (test). | yes | `route-permissions.test.ts › no trainer route exists …` (trainer, trainers, coach, schedule, clients, assignments not found even for an owner) and `the role 'trainer' … reaches no staff route`; `shell-gate.test.tsx › a stale workspace preference … is dropped` (revoked, trainer, unknown role); `cold-start.test.tsx › lands on personal Today for a retired trainer role` (also for the bare gym path). Mutation: removing the `setCurrentGymId(null)` effect fails 3 tests. |
| Both languages, both themes and the §19.3 states are covered. | partly | Tests: `workspace-switcher.test.tsx`, `gym-staff-screens.test.tsx`, `gym-role-gated-screens.test.tsx`, `gym-provider.test.tsx` run en and hi in dark and light, with loading, empty, error (`ErrorState`, no raw message) and unauthorized states. Device: 36 captures on the emulator (owner en, front desk en, owner hi, each dark and light, five tabs and the switcher), `docs/evidence/G16.app/README.md`. NOT met: the comparison with the Figma frames for O-01 and O-01b. The Figma connector was not available to this run, so no frame was fetched. Hindi copy is unreviewed (OW-13). |

Count for BOXES: 2 of 3 fully met; the third lacks the design comparison.

## Acceptance evidence
| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| AC13 (part) | Android emulator `fitlog-mb3`, app APK sha256 `557d7cfb…2858`, 6 Dec 2026 | staff shells by role, switcher, cold link all seen | `docs/evidence/G16.app/` | No. This goal is not the last prover of AC13; I wrote no ledger row. |

## Gates
| Gate | Command | Result |
|------|---------|--------|
| Full check | `pnpm check` | exit 0 on the final code: 87 suites, 2062 tests passed (coverage ratchet, touched-format, typecheck, lint, tests, plan:build all pass). |
| Export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | exit 0 ("Exported: .expo/export-native") |
| Release build | `docs/evidence/MS-2/build-apks.sh <dir> app` | BUILD SUCCESSFUL, APK sha256 `557d7cfb2f06b774f58b02900e91621b4a8c293ccfc6c9147a22ac0560642858` (not committed) |
| `pnpm backend:test` | not run | no change under `supabase/`, `packages/domain/` or `scripts/backend/` (`src/data/` was not edited either) |

## Follow-ups after the first hand-in (coordinator request)
1. **Merge of main (3731d2f), commit 445f3d2.** One conflict class: `lib/i18n/en.ts` and `hi.ts` (my `workspaceEn/Hi` spread and main's `foodEn/Hi`); both kept. `routes.ts` auto-merged. After the merge: `pnpm check` exit 0 (105 suites, 2215 tests passed); `pnpm --filter @fitlog/mobile exec expo export --platform android --output-dir .expo/export-native` exit 0. No test of mine changed.
2. **Disposable data removed, tooling fixed.** New `docs/evidence/G16.app/purge-evidence.mjs`: removes a gym through `purgeGyms` (`scripts/backend/gym-fixtures.mjs`, the helper main's suites use), deletes the accounts, reads back; lists first and aborts unless every account is `g16-evidence-<role>-<run>@example.invalid` of the run in the credentials file and every gym is the "MS2 Evidence Gym (disposable)" in it; `--list` is read-only. A first try with `purgeGym` (singular) could not remove the ledger tables and was stopped by the guards, so nothing changed; `purgeGyms` is the ledger-aware one. No trigger, policy, grant or function was altered; no reset. Run for `cf579f2d` and `7bf82cea` only. Output: "Read back: 2 run(s): every account and gym answers not found."; `verify-gone.mjs` agrees for both runs; `--list` afterwards: 0 g16-evidence accounts, 0 ms2-evidence accounts, 0 "MS2 Evidence Gym*" gyms (one unrelated account matches no pattern and was not touched). `purgeGyms` sets the ledger retention period to 0 inside one transaction and restores it before commit; that is the suites' own mechanism.
3. README and this handoff updated. Box 3 stays met by tests and captures; the Figma comparison is recorded as not done.

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| DS-5 | `resolveDeepLink` order identity, tenant, consent, entitlement; a denial equals a missing route | Yes, and extended with a route action checked by `canDo`. |
| MS-2 | tooling (build, signin, capture, seed, cleanup) | Used with serial 5558. Its cleanup claim did NOT hold: the read-back shows leftovers (see below). |
| G16.api | `gym_workspaces_v1` exists on the shared stack | Yes: the switcher listed the seeded gym with its role on the device. |
| SC-7 | shared state components | Used (`StatePanel`, `ErrorState`, `NotFoundState`). |

## Mutation checks
Full table in `docs/plan/runs/G16.app/mutations.md` (31 rows, each: guard, how broken, tests that failed; two equivalent mutants listed and not counted). Last additions: bare gym path opens the workspace (4 tests fail when the staff test is inverted); bare path waits for loading roles (1 test fails); gym id must be a uuid (6 tests fail). One mutant survived and is explained: returning the card target for a gym with neither role nor link in `gym-entry.ts` (the resolver denies `/card` for it anyway).

## Review findings left open
- Medium · `shell/gym-entry.ts` · a cold link to a deeper gym screen (for example `/gym/<id>/members`) lands on the gym's Today on a device, because the router reports only the gym id first. Left: the device gives no nested route to read. Today is correct for the Today link, which is what MS-2 finding 1 and the captures used.
- Low · `ShellGate.tsx` · the entry fallback is labelled `reason: 'unavailable'` and bypasses the resolver's identity step. Identity comes from `profile.id` above the gate and the target is re-gated; left as is.
- Low · security review gaps in tests: staff in gym A opening bare gym B, and trainer plus link: the second is covered in `gym-entry.test.ts`; the first is covered by "a gym the account holds nothing in" there, not by a navigator test.
- Low · legacy screens (`GymPaymentScreen`, `ReceiptScreen`, `GymNewScreen` and others) can still print raw server errors; G17.app owns them.
- Low · `role !== 'member'` special cases remain in two staff screens; the switcher loads its list once per visit; `GymProvider`'s support reference is `gym-access:<id>`.
- Low · some tests were written after the code (the layouts and screen tests); the route, shell-gate, cold-start and entry tests were written first (RED, then GREEN).
- The tdd-guide, code-reviewer and security-reviewer ran on the main diff earlier (findings fixed in commit `493a299`). For the last commit (bare gym path) code-reviewer and security-reviewer ran again: no critical or high; the medium (loading roles) is fixed and tested, the lows are above. tdd-guide was not re-run for that small commit.

## Left undone, and why
- Figma comparison for O-01 and O-01b: the connector was not available.
- Error, empty and loading staff states were not provoked on the device (Jest covers them).
- Deep-link cold start to a non-Today gym screen (above).
- Figma comparison for O-01 and O-01b is a follow-up for QA-3 or G17.app (the connector was unavailable to me; the Done-when boxes do not require it).
- Disposable test data: cleaned up in follow-up 2 (below). Nothing is left.

## Found for other goals
- **H1 (open, owned by G18.api/S5):** not touched. The member app does not read `notes`, `tags` or `external_id`. Also, `gym_account_v1` returns the full member row to the caller; that belongs to H1.
- **Cleanup tooling (QA):** `docs/evidence/MS-2/cleanup-users.mjs` reports HTTP success, not a read-back, and its plain gym delete is refused by the append-only guards. Use `docs/evidence/G16.app/purge-evidence.mjs` (below) or `purgeGyms`. A listing of the shared stack found no `ms2-evidence-*` accounts and no other MS2 evidence gym left.
- **AC13:** the ledger row is for the last prover; this goal supplied evidence only.
- **Copy:** More shows the timezone id next to the role; "1 Members" is the existing count copy.

## Requests for other lanes' files
- Shell and i18n files were edited under the orchestrator's folding of DS-5 and MS-2: `shell/routes.ts`, `shell/deep-link.ts` (a route `action`, and `UUID` exported), `shell/ShellGate.tsx`, `shell/use-tabs.ts`, `app/_layout.tsx`, the staff `(tabs)` layouts, `lib/i18n/en.ts` and `hi.ts` (spread of `workspace-copy.ts`).
- Prettier reflowed `FreezeScreen.tsx`, `GymMembersScreen.tsx` and `GymPlansScreen.tsx` (the touched-format gate requires it); a large part of their diff is formatting only.

## Decisions forced (for the tracker decision log)
- `/membership` is now staff-only (it was open to a linked member through `gym-either`); the matrix action `membership.issue` decides.
- The navigator waits for the gym roles but at most 3 s (`WORKSPACE_WAIT_MS`): personal logging must work offline. The gate still fails closed.
- `keepsWorkspace` on `/gyms` and `/gym-new`: opening the switcher does not drop the current gym.
- The bare path `/gym/<id>` is the entry to that workspace (staff Today, member card), not a missing route.

## Traps hit
- The cold-start bug had two causes. Jest reproduced one (the roles loading while the navigator mounts). The device showed the other (the router first reports the gym route with only its id). Only a device log found it; the Jest fix alone left the bug on the device.
- `expo prebuild` rewrites `apps/mobile/package.json`; run `git checkout` on it after a build.
- `cleanup-users.mjs` reports success on HTTP only; always read back.
- The copy-literal scanner flags a string constant used as a title even through a const; the touched-format gate also covers evidence scripts.
- Sign-in check in `signin.sh` looks for the English "Today", so it reports failure for a Hindi profile although sign-in worked.
