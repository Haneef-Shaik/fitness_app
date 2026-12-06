# Handoff — G17.app · Owner, manager and front-desk screens        attempt 1 · plan/g17-app-owner-screens · see `git log -1`

**Outcome claimed.** The register, imports, plans, dues, payments, receipts, staff, reports and exports work in Momentum with role controls, front-desk requests, correction previews and the offline roster, proved by tests and (box 4) by device captures where stated below. Box 1 is owner-gated and is not claimed.

## Attempt 2 (6 Dec 2026): bounded pass after G17.api-fix1 (main 0c72648)
- **Merged main** (no rebase). New commits only.
- **M4 closed** (see Review findings): the outbox and Reconcile read the server's `error.hint`; no message parsing remains for duplicate versus stale.
- **Import proved on a device with the fixed backend.** Fresh replay at the merged HEAD, `seed-gym.mjs` with `IMPORT_PROOF=1`: preview 150 valid, commit 150 saved, **150 imported members, 0 invalid ids** (it was 138 of 150 invalid). On `emulator-5558` (release build of the merged HEAD): the Members list loads and member 8's link opens the member, not Today (`docs/evidence/G17.app/captures/fixed-*.png`, `defect/README.md`).
- **Timed-setup dry run by the implementer, not a timing record, box 1 not met.** Steps 1, 2, 5 and 7 were done by hand on the device, steps 3 to 4 and 6 only in part (the emulator cannot paste 150 rows; the 150-row import was run by script). Six problems were found in the procedure and its text was corrected (step 7 had no plan step and the phone needs `+91`; the gym is reached through Settings, Workspaces; and others), see `docs/evidence/G17.app/timed-setup-procedure.md`. No times were taken.
- **README** now lists, by name, what was not captured on a device.
- Teardown, `pnpm check` and the native export were re-run at the final HEAD (see Gates).

## Attempt 2b (6 Dec 2026): documentation and tooling pass on the timed-setup procedure
Docs and tooling only; no app code changed (check: `git diff f04aff0 HEAD --stat` lists only `docs/evidence/G17.app` and `docs/plan/runs/G17.app`). Gaps a stranger would hit, now closed or stated:
- **Route:** the supported route is the Mac's Android emulator (AVD `fitlog-mb3`, `emulator-5558`); the build is a **release** build (the old text said debug). `build-apk.sh` gained a `BACKEND_URL` option (default `http://10.0.2.2:59021`); a LAN phone route is written down (what to check, port 59021, firewall, LAN address, health URL) and marked **untested**.
- **CSV on the clipboard:** the emulator used could not take the 150 rows (clipboard not shared; fast typing garbled). Only slow chunked typing for 4 lines was verified (`type-csv.sh`); the emulator-window paste and a real phone note-copy are untested. A garbled paste shows as error rows, not a bad import.
- **Sign-in handoff:** credentials file outside the repo, `users.tester` with email and random password, how to type it, `signin.sh` works only on `emulator-5558`.
- **Smaller:** 18 of the 150 rows carry an opening due (every eighth, 500 to 3,500) and how to tell; step 1 names the four Today tiles to read (all zero); the 24h and 72h roster stops are stated as tested in code only.
- App change I would suggest but did not make: a file picker or share-sheet import (the screen takes pasted text only), which is what makes the 150-row paste hard on an emulator.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| AC06 timed setup: 150 members in 90 minutes or less, by someone who did not build it, with a timing record in `docs/evidence/G17.app/` | **no: owner-gated, procedure ready** | `docs/evidence/G17.app/timed-setup-procedure.md` (steps, blank timing sheet, pass condition) and `sample-150-members.csv`. The sample was run through the real `import.preview` and `import.commit` on my own replay: 150 rows, 150 valid, 0 errors, 0 duplicates, 150 saved (`seed-gym.mjs`). A unit test (`csv.test.ts`, "the timed-setup sample file") pins the file at 150 importable rows. The blocker found on the way (imported members got invalid UUIDs) is fixed on main and proved on a device (Attempt 2). A dry run by the implementer is recorded in the procedure; it is not a timing record. No timing numbers exist or are claimed. |
| An offline payment gets a provisional acknowledgement only, and authorized reconciliation issues exactly one receipt (AC37 journey) | yes by tests and on a device (README "AC37 device journey") | `payment-screen.test.tsx` "payment entry offline (AC37)": from a fresh roster a provisional acknowledgement and no receipt; reconnecting confirms once with the same operation and payment ID; `gym-outbox-g17.test.ts` (classification, replay with the same ID); `reconcile-screen.test.tsx` (owner and manager review a duplicate with a real boolean, front desk is told to ask, discard after review). Device: offline payment gave "Saved on this phone ... not a receipt", database read-back 0 payments and 0 receipts; after reconnect the app sent it by itself, "Payment confirmed", and read-back showed 1 payment and 1 receipt (`captures/ac37-*`). Server side "same operation ID replays the stored result" is G17.api's (`verify-gym-finance`). |
| The cached roster stops staff mutations at 24h, purges at 72h and holds no sensitive fields (tests) | yes | `roster-policy.test.ts` (23), `roster-store.test.ts` (incl. `sweepAllRosters`, too-large guard), `roster-sweeper.test.tsx`, `gym-outbox-g17.test.ts` ("roster gate"). Mutation checks below killed the allow-list, 24h, 72h, clock-skew, account and gym guards. |
| Every listed screen works in English and Hindi and both themes, and receipt print, PDF and share are checked on a device | **yes on an Android emulator; physical-phone print is owner-side** | Jest: every screen renders in en and hi, dark and light. Device (emulator-5558, own replay): owner English 17 screens x 2 themes, owner Hindi 9 screens x 2 themes, front-desk gating, cold-link decision, the AC37 journey with database read-back, receipt screen, share sheet and Android print preview in English and Hindi (all in `docs/evidence/G17.app/captures/`, described in the README). Not checked: a print on a physical phone, Save as PDF, Drive and Messages targets; Hindi screens for manager and front desk were not captured (the Hindi set is the owner account, 9 of 17 screens). |

## Acceptance evidence
| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| AC06, AC13, AC21, AC29, AC35, AC36, AC37, AC43 | Jest, 6 Dec 2026; device on `fitlog-mb3` emulator against own replay `fitlog_g17app_replay` (590xx) | not a last-prover goal | this handoff and the evidence README | no (G23 is the last prover) |

## Gates
| Gate | Command | Result |
|------|---------|--------|
| Check | `pnpm check` (coverage ratchet, touched-format, typecheck, lint, tests, plan build) | exit 0 at the final HEAD (after merging main, which only changed `docs/plan/INBOX.md`); mobile 122 suites, 2,553 tests passing (attempt 2 final HEAD; main 0c72648 merged) |
| Native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | exit 0 at the final HEAD (`Exported: .expo/export-native`) |
| Backend suites | none run | no change under `supabase/`, `packages/domain/` or `scripts/backend/`. `apps/mobile/src/data/` changed (client only). `pnpm backend:test` defaults to the shared stack, so it was not run; the real import, register and command RPCs were exercised on my own replay by `seed-gym.mjs`. |

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| G17.api | `gym_command_v1`, `gym_register_v1` (keyset cursor), `gym_import_command_v1` with `noticeVersion`, `gym_request_preview_v1`, staff, export and offboard reads; a replayed command ID returns its stored result; front desk is refused `reviewDuplicateReference` in any spelling | Held. Import preview and commit, register paging, plan, payment and request commands all ran against a fresh replay at the committed migrations. |
| G16.app | role-pinned routes, `canDo` matrix parity, bare `/gym/<id>` entry | Held. 11 new routes pinned to existing actions; no third table. |
| MB-3 | durable local outbox | Held, hardened (error classes, roster gate, resend, discard). |

## Mutation checks
All run with a scratch script (edit, run the named jest pattern, restore). 26 mutations killed; a 27th, "review flag for any value", first survived, a test was added, and it was then killed. After the device check, removing the new empty-code rule from `isConnectionProblem` also fails 2 tests:
roster allow-list gains `phone` (31 failed) · 24h `>` to `>=` (2) · 72h `>=` to `>` (2) · clock-before-sync fresh (1) · other account keeps roster (2) · other gym keeps roster (1) · PT404 no longer purges (1) · 42501 no longer purges (1) · outbox PT403, PT422, PT423 not rejected (1 each) · PT409 not a conflict (1) · roster gate removed (2) · resubmit status guard removed (1) · resubmit review flag sent for `!== undefined` (killed after adding the explicit-false test) · front desk payload carries the flag (3) · owner payload omits the boolean (5) · routes: staff to `report.view` (4), dues to `member.view` (7), import to `report.view` (3), correction to `payment.record` (4) · import: error rows selectable (1), duplicates need no review (1) · csv row limit and cell limit off by one (1 each) · More entries not filtered by role (4). Also, after the reviews: request-card actions and the register-failure clearing were broken on purpose and their new tests failed.

## Defect found by the device check (fixed here)
The real offline failure on Android was not read as "no connection" (the Jest tests used one assumed error shape), so the offline payment path never started and the import preview said "Couldn't save this". `command-error.ts` now treats no answer from the server (empty `code`) as a connection problem and knows the platforms' wordings; 10 new shape tests, mutation killed (2 failing). The same journey then passed on the device. Request: the shared `states/ErrorState.tsx` has its own anchored copy of the check (a plain load failure offline shows the general text, not the connection text).

## Review findings left open
- Security M1, **partly fixed**: `RosterSweeper` (mounted in `app/gym/[gymId]/_layout.tsx`) now sweeps all rosters on open, role change and foreground, including a gym whose role is gone. It does not run when the app is outside any gym route, and **sign-out does not purge rosters**. Request below.
- Security M4: **closed (attempt 2).** The outbox now stores the server's `error.hint` (`duplicate_reference` or `stale_revision`, whitelisted; anything else is dropped) beside the conflict, and `conflictKind(hint)` reads only that: `duplicate_reference` means a reference the gym already has (owner or manager reviews it; front desk asks), every other conflict is a changed balance. The message text is no longer read anywhere for this. The no-hint 409s that remain are the freeze path ("Membership changed; refresh the date preview") and the import commit ("Member changed since the preview"); they get no hint and are classed stale by default, which is what the old message fallback gave them, so nothing regresses. Resending clears the stored hint. Tests: `gym-outbox-g17.test.ts` (hint stored, no hint, message words alone never make a duplicate, unknown hint dropped, resend clears), `payment-command.test.ts`, and the reconcile and payment screen tests now fail the operation with the hint. Mutations killed: whitelist removed (1 fails), hint not cleared on resend (1), hint never stored (2), any hint read as duplicate (3). Operations stored by an older build keep no hint and read as stale (pre-release, no real data).
- Security M5 (medium): the roster keeps dues and credit for front desk; the PRD allows it and offline payment needs it. Documented.
- Low: receipt PDF stays in cache after sharing; export shared as message text (large exports can exceed intent size, no file); import hint shows financial columns to front desk (server refuses them); header cells not length-capped; raw `e.message` remains in older screens (`GymPlansScreen`, `FreezeScreen`, `MemberProvider`).
- Code review low: double-submit guards in Staff, Requests and Export use state, not a ref; `loadingMore` stays true across a query change; `RosterCard` shows "offline" for every download failure; `data/gym-outbox.ts` imports from `features/gym/roster` (layering).
- TDD gaps left: `ReceiptScreen`, `GymPaymentScreen`, `gym-register-api.ts`, `gym-api.ts` have no direct test (mocked in screens); offline **visit** marking from the roster is not wired (`visit.record` uses server authority), so it is out of scope here; DST/timezone edge for the dues boundary has no test.

## Left undone, and why
- Box 1 needs a person who did not build the app; procedure ready.
- Hindi is unreviewed (OW-13).
- No `finance.group` UI (not in this goal's screens).
- Requests are per member (no list RPC), reached from the member page.
- Teardown done (twice, attempt 1 and attempt 2): replay stopped (0 containers, 0 volumes), `emulator-5558` killed, `apps/mobile/package.json` restored; `git diff main...HEAD -- apps/mobile/package.json pnpm-lock.yaml` is empty.
- Device checks not made: physical-phone print; Hindi captures for manager and front desk; manager role on a device at all (owner and front desk only); a rejected or conflicted payment reviewed on a device (tests only).

## Found for other goals
- **RESOLVED in attempt 2 (G17.api-fix1, main 0c72648, proved on a device). Original report: imported members get invalid UUIDs.** `import.commit` derives member, membership and charge ids as `md5(...)::uuid` (`supabase/migrations/20261212090100_g17_register_import.sql` lines 343, 353, 359; the lifecycle and cancel paths do the same for export and cancel ids). `md5` sets no version or variant bits, so a random one in eight is a valid RFC UUID. On my replay, 138 of the 150 imported members had ids that fail `z.uuid()` (the contract) and the deep-link `UUID` check. Effects seen on the emulator: **the Members list shows "Couldn't load this" for the whole gym** (one bad row fails the page parse), a link or push to such a member's page, payment, renewal or correction falls back to Today, and so the AC06 import is not usable end to end until fixed (`docs/evidence/G17.app/defect/`). Fix (G17.api): generate ids with the version and variant bits set (for example `overlay(overlay(md5(...) placing '4' from 13) placing '8' from 17)::uuid`) in a new migration, and repair existing rows; add a test that every imported id passes `z.uuid()`. Until then the timed-setup procedure cannot pass at step 6. My seed script reproduces it (`IMPORT_PROOF=1`), and all other device captures use members created with `member.save`.
- G17.api: a stable code (not message text) to tell a duplicate payment reference from a stale revision; a list RPC for requests.
- Sign-out must purge `gym-roster:v1:*` and not be blocked by a rejected payment (AC21); owner is the Settings lane.

## Requests for other lanes' files
- `SettingsScreen` / auth sign-out (shell or settings lane): call `sweepAllRosters` with no staff gyms and purge all `gym-roster:v1:*` drafts before `auth.signOut()`; allow sign-out after the new "Remove from this phone" review.
- `MemberProvider` (data lane): mount `RosterSweeper` or call `sweepAllRosters` from its existing AppState handler so the sweep runs outside gym routes too.

## Decisions forced (for the tracker decision log)
- CSV only, through a pasted text field (`expo-document-picker` and `expo-file-system` are not dependencies and none were added). Export shares text through the RN share sheet.
- Import notice version constant `development-notice:v1`.
- Dues (O-11) and Reports (O-17) need `report.view` (owner, manager); front desk sees a member's dues on the member page only. Reconcile "review duplicate" uses `charge.adjust`; no new action.
- Correction previews follow the server's credit-first release.
- Roster in the per-account member store as draft `gym-roster:v1:<gym>`; purge writes `null`. Mutations allowed at age up to 24h, purge at 72h or more, an earlier clock counts as stale.
- A cold link to a deeper gym screen (`/gym/<id>/members`) lands on the gym's Today on a device because the router first reports only `/gym/<id>`: the decision is that **Today is the entry**; deeper links work in the navigator tests (`cold-start.test.tsx`, owner and manager) and for warm links.
- Removing a rejected or conflicted payment from the phone is allowed after one confirmation; the server keeps its own record.

## Traps hit
- `react-hooks/set-state-in-effect` and `refs` lint rules: reads now derive their state from a key instead of setting it in an effect.
- `jest.mock` factories may not use out-of-scope variables (names start with `mock`).
- postgrest-js reports a failed fetch as an error with an empty code and the message `TypeError: Network request failed`; an anchored regex missed it (reviewer found it; tests now use the real shape).
- Operation IDs must be UUIDs in the outbox schema.
- Heredocs and `cd ..` are refused by the worktree guard; files were written with the Write and Edit tools or small Python scripts.
- `adb input text` can drop characters on a loaded host; sign-in is retried.
