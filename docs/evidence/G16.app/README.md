# G16.app evidence: personal and gym workspaces on an Android emulator

Captured 6 Dec 2026 on the `fitlog-mb3` emulator (`emulator-5558`, 1080x2400), text size 100%.
Build: the app APK from `docs/evidence/MS-2/build-apks.sh`, built from commit `493a299` plus the entry fix committed
next (`apps/mobile/src/shell/gym-entry.ts`, `ShellGate.tsx`). APK sha256
`557d7cfb2f06b774f58b02900e91621b4a8c293ccfc6c9147a22ac0560642858`. The APK is not committed: it bakes in the local
backend URL and publishable key. Backend: the shared local stack (`127.0.0.1:55321`), read-mostly; only disposable
accounts were created.

The scripts here are the MS-2 tooling with the serial, AVD name and a cold-start link changed (`signin.sh`,
`capture-shell.sh`, `ui.mjs`, `seed-users.mjs`, `cleanup-users.mjs`), plus `verify-gone.mjs` (a read-back).

## What was captured (36 PNGs in `captures/`)

For each of owner (English), front desk (English) and owner (Hindi): Today, Members, Money, Visits, More and the
Workspaces switcher, each in dark and light. Names: `<run>-<theme>-<screen>.png`, for example
`en-frontdesk-dark-money.png` and `hi-owner-light-switcher.png`.

Every capture followed a cold start through `fitlog://gym/<id>/today` (app force-stopped, user signed in). I viewed
these captures: en-owner dark Today, Money and Visits, light Members and More; en-frontdesk dark Today and Money,
light More and switcher; hi-owner dark Today and light switcher. The others were taken by the same script and not
opened one by one. What the viewed ones show:

- **Owner:** the staff Today with the money tiles and receipts; Money with outstanding dues, the payment and a
  Receipts button; More with Membership plans and Workspaces. The role reads "Owner" and the date "6 Dec 2026", not
  the database word and the ISO date (MS-2 finding 2).
- **Front desk:** Today shows counts only and "Money totals are for the owner and manager"; Money shows that
  explanation and Record received payment, with no totals and no receipts; More shows Workspaces and Sync now and no
  Membership plans (MS-2 finding 3). Absent, not disabled.
- **Switcher (O-01b):** Personal and the gym, with the role under the gym name and "Selected" on the workspace in
  use. Opened from a gym it marks the gym. The Hindi run reads the same in Hindi.
- **Hindi:** tabs, headings, tiles, role and dates read in Hindi. The gym name is the seeded English name. The Hindi
  copy is unreviewed (OW-13).

## Finding made on the device, and fixed

After the Jest fix (roles loading), the cold-start link into the staff workspace still landed on the personal Today
on the device. A temporary `console.warn` in the gate (removed) showed the real cause: the router first reports the
gym route with only its id, so the path is `/gym/<id>`, which is no screen; the gate read it as a missing route and
sent the member to personal Today. `gym-entry.ts` now treats that bare path as the entry to the workspace (staff: its
Today; a linked member: the card). Test first in `shell/__tests__/cold-start.test.tsx` (4 failing, then passing),
with a mutation check. The first capture run, before the fix, landed on the personal Today (not kept).
Limit: a cold link to a deeper gym screen (for example `/gym/<id>/members`) lands on the gym's Today on the device,
because the router reports only the gym id; not fixed here.

## Not done, said plainly

- **Figma comparison (a follow-up for QA-3 or G17.app):** the Figma connector was not available to this run, so the
  Light and Dark frames for O-01 and O-01b were not fetched or compared. The Done-when boxes do not require it. The "both themes" evidence is the captures above and the Jest tests, not a
  design comparison.
- **Emulator only, Android only, 100% text size.** No physical device, no iOS. The 200% text size and the other
  section 19.3 states are covered by Jest, not captured. Error, empty and loading states of the staff screens were not
  provoked on the device.
- **Seeded names:** the gym, member and users carry `MS2 Evidence` names from the MS-2 seed script.
- More shows the timezone id (`Asia/Kolkata`) next to the role. "1 Members" on the Members tab is the existing count
  copy. Both left as they are.

## Cleanup and read-back

First attempt, with `cleanup-users.mjs` (a plain gym delete): it failed (13 failures per run, HTTP 500 from the auth
admin API). `verify-gone.mjs` read it back and found the accounts and both gyms still there.

Fix, in the tooling and not in any guard: `purge-evidence.mjs` (new, here) removes a disposable gym through
`purgeGyms` from `scripts/backend/gym-fixtures.mjs`, the helper main's backend suites use for their fixture gyms. It
closes the gym two years back, removes the ledger rows in one transaction that restores the retention period before it
commits, then deletes the children and the gym; the script then deletes the accounts and reads everything back. It
lists what it will remove first, and aborts unless every account is `g16-evidence-<role>-<run>@example.invalid` of the
run named in the credentials file and every gym is the "MS2 Evidence Gym (disposable)" named there. No trigger,
policy, grant or function was altered, and no reset was run.

Result, run only for runs `cf579f2d` and `7bf82cea`:

```
will remove run cf579f2d: 4 accounts, gym ada5fca1-... (present)
will remove run 7bf82cea: 4 accounts, gym ad878fa8-... (present)
Read back: 2 run(s): every account and gym answers not found.
```

Independent read-back with `verify-gone.mjs` for each run: "4 accounts and the gym answer not found." (both runs).
`purge-evidence.mjs --list` afterwards (read-only, scans the whole shared stack):

```
evidence accounts: 0 g16-evidence-*@example.invalid (runs none), 0 ms2-evidence-*@example.invalid
evidence gyms: 0 named "MS2 Evidence Gym*" (none)
```

Before the purge the same listing showed 6 g16 accounts (8 were created, 2 had already been deleted by the first
attempt), 2 gyms and 0 ms2-evidence accounts. The stack holds one other account that matches no evidence pattern; it
was not listed and not touched.
