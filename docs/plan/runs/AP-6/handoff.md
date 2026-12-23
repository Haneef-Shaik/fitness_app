# Handoff — AP-6 · Offline reads        attempt 1 · plan/ap-6 · code at 958e8906 (later commits are docs and evidence only)

**Outcome claimed.** History, analytics and the diary open offline from what the phone last downloaded and say when that was,
and what is kept on the phone is now bounded: downloads leave at sign-out and account switch, and gym records stay within
PRD §20.1.1.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| History, analytics and the diary open after a cold start in airplane mode with a last-sync time (journey on a release build) | yes | Journey `OFF` on the reference phone (OnePlus CPH2381, Android 14), release APK built from 958e8906 (`dirty: false`): `off-1-sign-in.yaml` and `off-2-offline-reads.yaml` passed, `PASS: 1 passed, 0 failed`. `docs/evidence/AP-6/OFF/` (summary, proxy log, step results, four screenshots) |
| Gym and staff data are not cached offline beyond PRD §20.1.1 (test) | yes | `offline-cache-inventory.test.ts` (5 tests: the files that write to the phone are a decided list; no gym table is downloaded with the member's records; the roster keeps exactly the listed fields; no undecided gym draft; record fields stay out of form drafts), `features/gym/__tests__/member-form-offline.test.tsx`, `gym-sync-loop.test.ts` (expired rosters), `gym-outbox.test.ts` (reference and note), `sign-out-copies.test.ts` and `use-account-session-sign-out.test.tsx` (logout, account switch, a session that ended on its own). The PRD line: "Purge all downloaded roster after72 hours without successful authorization refresh, logout/account switch, detected revocation or gym offboarding." |

## Acceptance evidence
No ledger row in `docs/plan/ACCEPTANCE.md` names AP-6, and `status.mjs show AP-6` lists none. None written.

## How box 1 was measured
`docs/evidence/AP-6/tools/phone-run.sh <serial> <apk> <results> <replay>` under the shared phone lock, against this goal's own
replay (`fitlog_ap6_replay`, ports 618xx; `tools/replay.mjs`), suite application id only. Sign in and download online; proxy
off; force stop; airplane mode on; cold start; open the diary, food analytics, analytics and history; check; airplane mode off.
- Both cuts are needed: `adb reverse` runs over USB and keeps working in airplane mode.
- Proxy log: 34 requests passed while signing in, then 30 were refused and none reached the server.
- The server holds what was seeded (3 sessions, 2 meal items): reading offline wrote nothing.
- Screenshots are reduced to 492 px wide, with the phone's own notification icons painted over in the status bar.
- Airplane mode was off before the run and off after it; the app was uninstalled.

## What changed
- **The diary says how old it is.** Food, a meal and food analytics passed `lastUpdated={null}`; they now use `cachedState`,
  as History and analytics already did. A phone that never synced and holds nothing says "Nothing has synced to this phone
  yet" (English and Hindi) instead of "Showing saved data".
- **Sign-out and account switch** (`data/sign-out-copies.ts`, `data/copy-owner.ts`): every downloaded record, the sync time,
  gym rosters, record-filled form drafts and the edit drafts of downloaded records are removed. Unsent work stays in the
  account's own encrypted file. A clearing that fails or is killed stays owed and is finished at the next start.
- **Any session end** takes the gym copies (roster and member edit forms), asked for or not; the member's own records stay
  when the member did not ask (MB-1.offline). A start with nobody signed in repeats it.
- **A refused payment** (`PT404` or `42501`) purges that gym's roster: the server only hints `role_revoked` on visit marks.
- **Gym data**: the member edit form no longer stores name, phone, email, notes, join date or age from the server record;
  a confirmed payment drops its reference and note; a roster past its age is deleted on the sync beat, not only when a staff
  screen is open.

## Gates
| Gate | Command | Result |
|------|---------|--------|
| check | `pnpm check` | GATE_CHECK_PENDING |
| native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | GATE_EXPORT_PENDING |
| journeys unit | `pnpm journeys:test` | GATE_JOURNEYS_PENDING |
| CI scripts | `node --test scripts/ci/*.test.mjs` | GATE_CI_PENDING |
| backend | `pnpm backend:test` (shared local stack, run on 9d5fee3d plus one test) | **failed (environment)**, exit 1: stopped in `verify-photos` (10 of 14, uploads answer 503 "name resolution failed") |
| backend, rest of the chain | `node scripts/backend/verify-{inbox,push,ai,progression}.mjs` | inbox 6, ai 11, progression 100 passed; push **1 of 13 failed** (the deployed function check) |

The shared stack has no edge-runtime container (`/functions/v1/...` answers 503 "name resolution failed"), and it was not
started or restarted. This branch changes no file under `supabase/`, `packages/` or `scripts/backend/`
(`git diff --name-only main...HEAD` over those is empty), and no backend step reads app modules.

No migration, RPC or contract change. Contract 0.27.0 and prefix 20270104 were not used.

The queued gym work holds `payment.record` and `visit.record` only. Neither payload nor result carries a phone, email,
address or name, so dropping `reference` and `note` on confirm leaves nothing private beyond PRD §20.1.1.

## Red first
`docs/evidence/AP-6/red-01-sign-out.txt`, `red-02-gym-leaks.txt`, `red-03-offline-reads.txt`, `red-04-review-findings.txt`,
`red-05-session-end.txt`. The journey and its airplane step have no separate red capture.

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| MS-3 / MB-1.offline | a cold start offline opens the admitted account's cache; a session that only ended keeps it | yes; unchanged, and its suite passes with one test added |
| G19.cold (unmerged) | `rewriteInTurn` orders every rewrite of an account's cache file | taken verbatim into `data/store-closing.ts`, with `afterRewrites` added |

## Mutation checks
41 guards broken one at a time, all caught, each with the failing test names: `docs/evidence/AP-6/mutation-checks.txt`.

## Reviews
`code-reviewer`, `security-reviewer` and `tdd-guide` ran on the diff before commit 9d5fee3d. Fixed there: an account switch
after a session ended on its own did not clear; a clearing was tried only once; a re-sign-in could race the clearing; Ctrl-C
could leave the phone in airplane mode; old member drafts kept contact details; join date and age were stored from the record;
edit drafts of downloaded records survived sign-out; a confirmed payment kept its reference and note; gaps in the inventory
test. A second look then found two PRD §20.1.1 gaps (a lost session kept the roster; a refused payment did not purge it),
fixed in 4b2ab2d8. A narrow `security-reviewer` pass over 9d5fee3d and 4b2ab2d8 found that the new session-end clearing
deleted a typed new-member form and that one failed secure-store read could overwrite the owed record; both fixed in
28a90fca. 28a90fca itself was not sent to a reviewer.

## Review findings left open
| Severity | Where | Finding | Why left |
|----------|-------|---------|----------|
| low | `features/gym/roster/RosterSweeper.tsx` | A revoked staff member who is signed in, never reopens that gym and sends no gym command keeps its roster until the 72 h purge. | The phone has not detected the revocation; a role check outside the gym workspace needs a gym-role read in the sync loop (S5). |
| low | gym form drafts | Typed payment, freeze, new-member and new-gym drafts survive a role revocation or a lost session. | They are unsent input typed on this phone, not downloaded. |
| low | `data/use-account-session.ts` | A session that ends on its own, with nobody signing in afterwards, keeps the member's own encrypted records. | MB-1.offline's rule: only the member or the server ends the cache. |
| low | `data/use-account-session.ts` | The app killed between the sign-out removing the session and the owed record being written leaves the records until another account signs in (the gym copies still go at the next start). | A window of milliseconds; closing it means writing the record in the sign-out action itself. |
| low | `data/sign-out-copies.ts` | Sign-out followed at once by signing in to the same account skips the clearing. | The account is the same, and its new store is already writing. |

## Left undone, and why
- The saved profile, gym links and gym cards still survive a sign-out on this branch. G19.cold (`data/phone-copies.ts`)
  removes them and was not duplicated.

## Found for other goals
- S8: `park` in `data/cache.native.ts` keeps only operation rows. The gym outbox is a draft, so refusing an account (banned or
  disabled, not erased) deletes its queued payments and visit marks. PRD §20.1.1 says revoked staff work stays on the phone.
- S6: food analytics says "1 logged days" (no singular form).

## Requests for other lanes' files
Changed here, outside S1, for the owners to know: `features/food/**` (S6), `features/gym/GymMembersScreen.tsx` and
`roster/roster-store.ts` (S5), `data/**` (S8), `states/CachedContent.tsx` and `features/auth/session-actions.ts` (S3),
`lib/i18n/states-copy.ts` and `features/progress/cached-state.ts` (S4), `scripts/journeys/**` and `journeys/**` (S7).

**For the integrator, merging with G19.cold:** `store-closing.ts` and `session-actions.ts` carry the same lines and should
merge as one. `use-account-session.ts` will conflict: keep both the `ended` effect and the `owed` effect.
`dropPhoneCopies` removes `__profile`, gym links and cards; `clearSyncedCopies` removes the downloads. Both go through
`rewriteInTurn`, so they can run side by side.

## Decisions forced (for the tracker decision log)
- Signing out removes downloaded records but keeps unsent work (never lose what the member logged). The next sign-in needs a
  network before History shows anything.
- "Never synced" is said only when there is no sync time and no record at all.

## Traps hit
- `renderHook(() => useAccountSession(jest.fn()))` restarts the hook's effect on every render; pass a stable function.
- The server reader of the journeys returns meals as `mealItems`. The first phone run passed both flows and then failed in
  the journey's own check, whose unit test had faked the wrong name.
- `adb reverse` keeps working in airplane mode, so airplane mode alone does not cut a journey build off from its replay. The
  journey turns the proxy off as well and judges the proxy log.
