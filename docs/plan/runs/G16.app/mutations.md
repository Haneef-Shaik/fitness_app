# G16.app mutation checks

Each guard was broken on purpose, the named tests failed, and the file was restored (the harness restores it in a
`finally`; `git diff` is clean after each run). Run from `apps/mobile` with `pnpm exec jest <files>`.

| Guard | Broken how | Tests that failed |
|-------|-----------|-------------------|
| Route action check (`deep-link.ts` `tenantVerdict`) | the `canDo(...)` verdict replaced with `"ok"` | `route-permissions › is denied /plans, as a route that does not exist`; `… is denied /membership, as a route that does not exist` |
| Today money gate (`GymTodayScreen`) | `can('report.view') ? data.money : null` replaced with `data.money` | `Today … front desk is shown no money even if a response carried it` |
| Money report gate (`GymMoneyScreen`) | `can('report.view')` replaced with `true` | `Money › front desk records payments but has no report…`; `… a retired role is offered neither the report nor a payment` |
| More entries from the matrix (`more-entries.ts`) | `actions.includes('plan.manage')` replaced with `true` | `More › front desk is not offered Membership plans, and the role reads by name` |
| Staff-role parse (`roles.ts`) | `parseStaffRole(...)` replaced with the raw string | 8 tests in `roles.test.ts` and `gym-provider.test.tsx` (trainer, coach, '', OWNER, front-desk) |
| No role, no request (`GymProvider`) | `hasRole = true` | `GymProvider … a retired trainer row is no role…` |
| `can` from the matrix (`GymProvider`) | `can: () => true` | `front_desk: offers only what the matrix allows`; `a linked member is a member and may do no staff action`; `a role downgraded to front desk loses the manager actions…` |
| Navigator waits for roles (`WorkspaceReady`) | the `loading` branch removed | `cold-start › waits for the gym roles to load…`; `root-shell › holds the navigator back…` (2 failed) |
| Same, in the real root layout (`app/_layout.tsx`) | `WorkspaceReady` replaced by a pass-through | `root-shell › holds the navigator back until the gym roles are known…` |
| Staff layouts never redirect on loading roles | `if (pending) return <AccessPending />` removed (web and native layout, each) | `layouts › waits, and does not redirect, while the gym memberships are still loading (cold start)` (web and native) |
| Wait is capped (`WorkspaceReady`) | `&& !gaveUp` removed | `cold-start › mounts after the wait, so a personal link is not held behind a gym lookup` |
| Stale workspace dropped (`ShellGate`) | the `setCurrentGymId(null)` effect removed | 3 tests: `shell-gate › a stale workspace preference … is dropped` (revoked, trainer, unknown) |
| Switcher keeps the gym (`ShellGate`, `keepsWorkspace`) | the `keepsWorkspace` exclusion removed | `shell-gate › is kept when the member opens /gyms` and `/gym-new` |
| Route action, in a real navigator | the `canDo` verdict neutralised | `cold-start › denies a cold link to Membership plans for front desk`; `… a manager downgraded to front desk leaves Membership plans for Today` |
| Shell matrix vs server (`staff-actions.ts`) | `plan.manage` given to front desk | 4 tests in `matrix-parity` and `route-permissions` |
| `parseStaffRole` (`workspace.ts`) | accepts any non-empty string | 33 tests across `shell` and `features/gym` |
| Workspace list filter (`workspaces.ts`) | the "no role and no link" skip removed | `parseWorkspaces › leaves out a malformed entry and one with neither a role nor a link` |
| Switcher target (`WorkspaceScreen`) | staff and member-only both open Today | `opens a staff gym on its Today and a member-only gym on the gym card` |
| Gym card row (`GymCardScreen`) | any linked row instead of this gym's | `shows not found, never another member's card…` |
| Member screen gate (`GymMembersScreen`) | `can('membership.issue')` replaced with `true` | `member screen › front desk records a payment … not offered Review membership` |
| Add-member action (`GymMembersScreen`) | `can('member.create')` replaced with `true` | `members list › staff may add a member; a linked member is not offered Add member` |
| Plans screen gate (`GymPlansScreen`) | `can('plan.manage')` replaced with `true` | `plans screen › front desk sees the plans but no way to change them` |
| Freeze decision gate (`FreezeScreen`) | `can('membership.approve')` replaced with `true` | `freeze screen › front_desk is offered neither approve nor reject`; `… member …` |
| Money required of a role that reads it (`dashboard.ts`) | the `requireMoney` throw removed | `shows an error, not a crash, when the server sends money that is not whole paise` |
| Bare gym path opens the workspace (`gym-entry.ts`, found on the emulator) | the staff-role test inverted (`!== null` to `=== null`) | 4 tests: `cold start on a device › opens the staff Today for owner / manager / front_desk` and `… the gym card of a linked member` |
| Bare gym path waits for loading roles (`ShellGate`) | the `isGymEntryPath(...) && loading` branch replaced with `false` | `cold start on a device, with the gym roles slower than the navigator wait › holds the bare gym path while the roles load…` |
| Gym id must be a uuid (`gym-entry.ts`) | `UUID.test(id)` removed | 6 tests in `gym-entry.test.ts` (`/`, `/gyms`, `/gym/<id>/a/b`, not-a-uuid, …) |

Equivalent mutants found and not counted: removing `parseStaffRole` from `canDo` (the role list `includes` already refuses an unknown role), and removing it from `parseWorkspaces` (the zod role enum refuses a retired role first; both layers stay), and in `gym-entry.ts` returning the card target for a gym with neither role nor link (the resolver denies `/card` for it, so the outcome is the same).
