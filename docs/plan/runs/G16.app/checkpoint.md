# G16.app checkpoint

Branch `plan/g16-app-workspaces`, merged with main cd9546e (no rebase).

## Done
- Route actions: `/plans` (plan.manage), `/membership` (membership.issue, now staff-only), `/payment`, `/members`, `/money`, `/visits`, `/member-edit`.
- GymProvider reads the role from the shell (`gymRoleFor`), `can(action)` from the matrix; SC-7 states.
- Staff screens: Today/Money/Visits/More/Members; front desk gets no money; localized role and dates.

## Next
- Cold-start deep link (RED test first), stale workspace preference, O-01b switcher on gym_workspaces_v1, parity test,
  revocation test with a real navigator, reviews, gates, capture, handoff.
