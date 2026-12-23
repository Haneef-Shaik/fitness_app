# Handoff — G20.app · Today's calls and follow-up outcomes        attempt 1 · plan/g20-app · HEAD is in the final block

**Outcome claimed.** Owners and managers get O-14: overdue renewals, higher- and low-confidence absence and praise, each explained. The contact result and the absence check are chosen apart and start at Unknown, a member who turned gym messages off is listed with no contact action, and a dialler or WhatsApp opens only from a button press.

**Where it is.** Screen `apps/mobile/src/features/gym/screens/CallsScreen.tsx`, parts in `features/gym/calls/`, route `/gym/[gymId]/calls`, entry card on the gym Today screen. The outcome (O-14a) is a sheet on the same screen. No server, contract or migration change.

**Order of work.** `a7182bc6` holds only failing tests (8 suites: 7 failed, most on missing modules; 9 failed tests, 24 passed). `c4d223f5` is the implementation. After the three reviews, `76f38a50` holds the failing tests for their findings (13 failed, 156 passed on the `bd2e369c` code, measured before the two-presses test was added to that same commit) and `71cdb977` the fixes. One test came after its code: "a day nobody marked reads as not checked" (`bd2e369c`); mutation `unmarked-day-reads-captured` shows it can fail. A few later tests (two presses before a redraw, and the test-only fixes for the AppState and focus mocks) landed with or just before the fixes; each guard they cover has a mutation.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| Unknown evidence never becomes a confirmed absence, and contact and verification outcomes are separate fields (tests) | yes | `calls/__tests__/outcome.test.ts` (every contact result x every evidence choice against the shared `alertOutcomeRefusal`; a contact result alone always sends `unknown`/`none`; contradicted evidence falls back to Unknown); `screens/__tests__/calls-screen.test.tsx` "unknown evidence never reads as a confirmed absence" (the sheet starts with no contact result and Unknown evidence; the two outcome lines are separate; capture evidence only for a fully captured period; closing an alert records no outcome) and "capture days" |
| The calling or chat app opens only on a deliberate tap, and no automated AI call exists (test) | yes | calls-screen "the calling or chat app opens only on a deliberate tap" (nothing on load, tab change, sheet, reload, app return; one press = one `openURL`, no command) and "never opens a link through React Native either"; `calls/__tests__/no-automated-call.test.ts` (source scan of app, app config, Edge Functions, migrations, domain: only `calls/contact.ts` builds a call or chat link or hands a link to another app; no telephony vendor or dialling permission; planted strings are caught) |

Guard also required by G20.api: `contactAllowed: false` = member listed, no contact control at all (renewals, both absence lists, praise).

## Acceptance evidence
No row written: AC11's last prover is G23, and AC13 does not list G20.app.

| Ledger row | Run | Result | Evidence | Row written here? |
|------------|-----|--------|----------|-------------------|
| AC11 (app part: confidence and coverage reason explicit) | jest, this tree | pass | calls-screen "keeps higher and low confidence apart and explains each" | no |

## Gates
| Gate | Command | Result |
|------|---------|--------|
| Check | `pnpm check` (at `c7c6bcbd`) | exit 0: domain 326 pass; mobile 308 suites, 5529 tests; lines 91.32, branches 86.35; new code `features/gym/calls` lines 100, branches 95.09; floors unchanged |
| Native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` (at `71cdb977`, before a format-only change) | exit 0 |
| Backend | `pnpm backend:test` | not run: nothing under `supabase/`, `packages/domain/`, `scripts/backend/` or `apps/mobile/src/data/` changed |

Result lines: `docs/evidence/G20.app/gates.txt`.

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| G20.api | `gym_calls_v1`, `gym_alert_command_v1`, `callsSchema`, `alertOutcomeRefusal`, `ALERT_ROUTE_HINTS`, `contactAllowed` | yes (read from the migration and the contract; not run against a server here) |
| G20.api | The lists leave out archived members | only for overdue renewals. Absence and praise alerts of an archived member still come back; the app now drops them (see Requests) |
| G17.app | `useLoad`/`LoadGate`, `commandErrorKey`, shared screen harness | yes |

## Mutation checks
`python3 docs/evidence/G20.app/mutate.py apps/mobile`; output in `docs/evidence/G20.app/mutation-checks.txt`. **23 of 23 caught**, each with its named failing test. Guards: contactAllowed (model; screen), open on mount, tap records a command, default evidence verified, contact result sets verification, refused evidence kept, outcome lines merged, capture evidence always offered, unmarked day reads captured, new id on retry, only one lost id remembered, front desk allowed, call link elsewhere, second link opener, telephony vendor, archived member kept, no reload on focus, no reload on app return, stale lists dropped, no in-flight guard, stale full-capture claim, card error hidden.

## Review findings left open
security-reviewer, code-reviewer and tdd-guide (all sonnet) ran on `bd2e369c`. **No critical or high from any of them.** The privacy override text was in the security brief. P1 exit 1, P2 exit 0, P4 `state Done`, P5 exit 0; P3 and P3b were refused by the worktree isolation as written (they run git in the main checkout), so I ran the same `git grep ... main --` from my own worktree (exit 1 and exit 0).

Fixed after review (not re-reviewed by a sub-agent; covered by tests and mutations): archived members' alerts offered contact (security, medium); a slow save could close another member's sheet (Log is disabled while a command runs); card errors drawn off screen; invisible Call button on the tonal praise card; a failed reload hid a success; only one retry id remembered; no reload after a refusal; the tab moved by itself; "fully captured" claimed beside a gap; stale opt-out until refocus (now also reloads when the app returns); scan gaps (React Native `Linking`, more vendors and link forms, imports).

Left:
- low · no reviewer or test has seen the screen on a device: the three tab segments at 200% text and the sheet's scroll are pinned only by jest (no fixed heights, no line clamps).
- low · a failed first load while offline is not separately tested (a refused first load is).
- low · the opt-out is as fresh as the last successful read: a member who opts out while the list is open keeps the buttons until a reload, and when a refresh fails offline the last-read list stays up with its contact buttons until a read succeeds.
- low · `calls/PagedList.tsx` keeps its page count only while its list is mounted; changing tab returns to 20.

## Left undone, and why
- **No captures and no phone run.** The card has no device box; a phone run was optional, needed a release build and a replay backend, and the phone is shared. I did not touch the phone lock. Screen tests are the only rendering evidence.
- **Precision figure (`gym_alert_precision_v1`) is not shown.** The card asks for calls, confidence and outcomes. For G23 if PRD 15.2 wants it in the app.
- **Figma differences (PRD and API win):** no "Drafted" WhatsApp message (nothing supplies it and it is styled as AI; no text is prefilled); no "usually 4 a week" or "about 10 minutes" (no data); tabs in PRD order (renewals, drifting, praise), not drifting first; the outcome is a sheet, not a full page; buttons name the person ("Call Meera Das").
- Overdue renewals have no outcome control (there is no alert to record against); praise has none (the server refuses it).

## Found for other goals
- **S2 / G23:** `private.gym_calls` should leave archived members out of `absenceHigh`, `absenceLow` and `praise` (or archiving should resolve their alerts). The app filters them now.
- **G23:** show precision if wanted; the G20.api open question about `not_contacted` then applies. Turn the screen's flow into a release-build journey.

## Requests for other lanes' files
- **S8 (`packages/domain/src/gym.ts`):** add `gym_alert_command_v1` (`coverage.mark`, `alert.outcome`, `alert.snooze`, `alert.resolve`: owner, manager) to `gymPermissions`; then move `retention.follow_up` from `NO_SERVER_COUNTERPART` into `PAIRS` in `shell/__tests__/matrix-parity.test.ts`.

**Shared or other-lane files edited (small):** `apps/mobile/src/shell/routes.ts` (one route), `shell/staff-actions.ts` (action `retention.follow_up`, owner and manager), `shell/tabs.ts` (the Today tab carries it), and their pins in `tabs.test.ts`, `route-permissions.test.ts`, `matrix-parity.test.ts` (rows added, none removed or loosened); `lib/i18n/gym-owner-copy.ts` (spreads the new `gym-calls-copy.ts`; Hindi unreviewed, OW-13). `apps/mobile/src/data/` is untouched.

## Decisions forced (for the tracker decision log)
1. Today's calls is owner and manager (`retention.follow_up`); the front desk has no entry and no route.
2. Evidence is one choice of five (verification, basis) pairs, Unknown by default; a contact result never sets it.
3. Call and WhatsApp open the dialler or chat with no prefilled text and record nothing.
4. Archived members are left off every list.
5. Last-read lists stay on screen only when the server cannot be reached; any refusal shows the error.

## Traps hit
- `jest.spyOn(AppState, 'addEventListener').mockRestore()` leaves the preset's mock returning nothing and breaks every later test in the file; swap the function and put it back.
- A multi-edit script stops at the first text Prettier has reflowed, leaving the earlier edits applied; check what landed before re-running.
- `pnpm check` stops at the format step before any test runs, and a command that ends in `tail` reports exit 0 for it; record the check's own exit code.
