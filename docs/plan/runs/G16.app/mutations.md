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
