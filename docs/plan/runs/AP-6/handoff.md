# Handoff — AP-6 · Offline reads        attempt 2 · plan/ap-6 · app code at 8dfc516b (later commits are docs and evidence only)

**Outcome claimed.** History, analytics and the diary open offline from what the phone last downloaded and say when that was,
and what is kept on the phone is now bounded: downloads leave at sign-out and account switch, and gym records stay within
PRD §20.1.1.

The branch sits linearly on `main` at 5cbb22f7 (AP-5 and AI-3 included). Commit hashes here are today's, after the
integrator's linear rebase and the one onto 5cbb22f7; runs that Traps quotes were made on the same changes before them.

## After verification: the merge gate on current `main`
`pnpm check` failed once the branch sat on `main`: `offline-cache-inventory.test.ts` found four AI-3 files that write to the
device with no decided rule (and the integrator's note is in the tracker). The rules, now recorded in that test:

| File (`features/food/ai/`) | What it keeps after sign-out | Code |
|------|------|------|
| `FoodAiDescribeScreen.tsx` | the meal words typed and not yet accepted, with their resend ids, in the account's own encrypted file (unsent input, like a typed meal) | unchanged |
| `ReviewPanel.tsx` | nothing: the review draft is a copy of the server's analysis, with any correction not yet confirmed. A session that ends on its own keeps it, as it keeps the member's records | `sign-out-copies.ts` drops `ai-review:*` |
| `FoodAiHistoryScreen.tsx` | nothing: it only removes the draft of a deleted analysis; the list stays in memory | unchanged |
| `photo-prepare.ts` (with `FoodAiPhotoScreen.tsx`) | nothing: the original is deleted once prepared and the copy when the screen goes | two leaks closed: a screen that left while the picture was being prepared (sign-out, back) now deletes the copy; an output that cannot be opened is deleted |

The inventory also sees camera shots now (`takePictureAsync`, `saveAsync`), which adds `MealCamera.tsx`, and pins the two AI
drafts. Nothing of one account can be sent as another: the Edge function's `upload` and `finalize` run `image_access_v1` with
the caller's own token, `ai_accept` requires the photo to be the caller's, and `ai_confirm` logs each candidate once, so a
dropped draft cannot log a meal twice. Red run `red-11-ai-files.txt`; 4 mutants in `mutation-checks.txt`.

## Attempt 2: what changed since the verdict
Attempt 1 failed box 2 ([verdict](verdict-attempt1.md)): a role revoked or a gym offboarded was only purged by a screen under
`/gym/[gymId]`, although the shell's own role read had already detected it. Fixed in 5e07bc71:
- `RosterSweeper` is mounted at the shell (`app/_layout.tsx`, inside `ShellProvider`) instead of the gym layout. It runs when
  the roles are read, at every later read and on each return to the foreground. No new server read, no contract change.
- It purges by role only on a successful read. While the roles are loading or unreadable it applies the age and account rules
  alone.
- A lost gym loses its roster, the edit forms filled from its members and the gym commands the server already has, as a
  session end takes them. Unsent commands, the member's own check-ins and a member typed here and not yet added stay. Gyms
  where the role is held keep everything.
- `roster-sweeper-shell.test.tsx` (7 cases) runs the real shell, sweeper, sweep and member store; red run
  `red-10-shell-sweep.txt`; 10 mutants in `mutation-checks.txt`.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| History, analytics and the diary open after a cold start in airplane mode with a last-sync time (journey on a release build) | yes | Journey `OFF` on the reference phone (OnePlus CPH2381, Android 14), release APK built from 8dfc516b (`dirty: false`): `off-1-sign-in.yaml` and `off-2-offline-reads.yaml` passed, `PASS: 1 passed, 0 failed`, no problems. `docs/evidence/AP-6/OFF/` (summary, proxy log, step results, four screenshots) |
| Gym and staff data are not cached offline beyond PRD §20.1.1 (test) | yes | `features/gym/roster/__tests__/roster-sweeper-shell.test.tsx` (a role gone at a cold start and on foreground with no gym screen open; loading, unavailable and failed reads; a role still held; unsent commands kept), `offline-cache-inventory.test.ts` (6 tests: the files that write to the phone are a decided list; the AI meal drafts are decided; no gym table is downloaded with the member's records; the roster keeps exactly the listed fields; no undecided gym draft; record fields stay out of form drafts), `features/gym/__tests__/member-form-offline.test.tsx`, `gym-sync-loop.test.ts` (expired rosters), `gym-outbox.test.ts` (reference and note; a refused payment), `sign-out-copies.test.ts` and `use-account-session-sign-out.test.tsx` (logout, account switch, a session that ended on its own, which also drops gym commands the server already has). The PRD line: "Purge all downloaded roster after72 hours without successful authorization refresh, logout/account switch, detected revocation or gym offboarding." |

## A fix found during AP-6: a refusal deleted unsent gym work
`park` (native and web caches) kept only the unsent operations. The queued gym payments, visit marks and check-ins are
drafts (`gym-outbox:v1`, `gym-checkin:v1`), so refusing an account (banned or disabled, not erased) deleted them. The fault
predates this goal. Fixed in a838d7fb:
- Both caches park the unsent entries of the two queues with the operations, and put them back when the same account is
  admitted again, joined with anything queued since, each entry once.
- They stay in that account's own encrypted store (never read by another account; each entry also carries its owner), and
  erasure (`clear`) still removes them. Sent entries (`confirmed`, `synced`) are not parked.
- `data/queued-work.ts` holds the two keys and the "still unsent" rule, shared with sign-out.
- Tests: `cache-native.test.ts` (8, one going from refusal through re-admission to the send) and `cache-web.test.ts` (5);
  red run `red-07-parked-queues.txt`; 12 mutants in `mutation-checks.txt`.
- A phone on which an earlier build already parked a refused account has lost that queue; nothing here can recover it.

## Acceptance evidence
No ledger row in `docs/plan/ACCEPTANCE.md` names AP-6, and `status.mjs show AP-6` lists none. None written.

## How box 1 was measured
`docs/evidence/AP-6/tools/phone-run.sh <serial> <apk> <results> <replay>` under the shared phone lock, against this goal's own
replay (`fitlog_ap6_replay`, ports 637xx; `tools/replay.mjs`), suite application id only. Sign in and download online; proxy
off; force stop; airplane mode on; cold start; open the diary, food analytics, analytics and history; check; airplane mode off.
- Both cuts are needed: `adb reverse` runs over USB and keeps working in airplane mode.
- Proxy log: 34 requests passed while signing in; all 27 after that were refused, the first at the offline cold start, and
  none reached the server.
- The airplane step waits 5 s after the app is killed before it starts counting (see Traps).
- The journey also checks that the server still holds only what was seeded (3 sessions, 2 meal items).
- Screenshots are reduced to 492 px wide, with the phone's own notification icons painted over in the status bar.
- Airplane mode was off before the run and off after it; the app was uninstalled.

## What changed
- **The diary says how old it is.** Food, a meal and food analytics passed `lastUpdated={null}`; they now use `cachedState`,
  as History and analytics already did. A phone that never synced and holds nothing says "Nothing has synced to this phone
  yet" (English and Hindi) instead of "Showing saved data".
- **Sign-out and account switch** (`data/sign-out-copies.ts`, `data/copy-owner.ts`): every downloaded record, the sync time,
  gym rosters, record-filled form drafts and the edit drafts of downloaded records are removed. Unsent work stays in the
  account's own encrypted file. A clearing that fails or is killed stays owed and is finished at the next start.
- **Any session end** takes the gym copies (roster, member edit forms and the gym commands the server already has), asked
  for or not; the member's own records stay
  when the member did not ask (MB-1.offline). It runs in G19.cold's `ended` effect, beside `dropPhoneCopies`, and a start
  with nobody signed in repeats both.
- **A role that is gone** takes that gym's copies whichever screen is open (attempt 2, above).
- **A refused payment** (`PT404` or `42501`) purges that gym's roster: the server only hints `role_revoked` on visit marks.
- **Gym data**: the member edit form no longer stores name, phone, email, notes, join date or age from the server record;
  a confirmed payment drops its reference and note; a roster past its age is deleted on the sync beat, not only when a staff
  screen is open.

## Gates
| Gate | Command | Result |
|------|---------|--------|
| check | `pnpm check` | exit 0 on 8dfc516b: 382 suites, 6799 mobile tests passed, coverage floors and touched-format hold |
| native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | exit 0 on 8dfc516b, `Exported: .expo/export-native` |
| journeys unit | `pnpm journeys:test` | exit 0 on 8dfc516b: 329 pass, 0 fail |
| CI scripts | `node --test scripts/ci/*.test.mjs` | exit 0 on 8dfc516b: 131 pass, 0 fail |
| backend | `pnpm backend:test` | run by the integrator on the rebased branch (f647332c): passed, as the tracker records (24 December). Not rerun after it; only `apps/mobile/` and docs changed since |

My own backend run in attempt 1 failed for the environment (the shared stack had no edge-runtime container then; it was not
started or restarted). This branch changes no file under `supabase/`, `packages/` or `scripts/backend/`.

No migration, RPC or contract change. Contract 0.27.0 and prefix 20270104 were not used.

The queued gym work holds `payment.record` and `visit.record` only. Neither payload nor result carries a phone, email,
address or name, so dropping `reference` and `note` on confirm leaves nothing private beyond PRD §20.1.1.

## Red first
`docs/evidence/AP-6/red-01-sign-out.txt`, `red-02-gym-leaks.txt`, `red-03-offline-reads.txt`, `red-04-review-findings.txt`,
`red-05-session-end.txt`, `red-06-merge-review.txt`, `red-07-parked-queues.txt`, `red-08-airplane-settle.txt`, `red-09-session-end-queue.txt`, `red-10-shell-sweep.txt`, `red-11-ai-files.txt`. The journey's
first version and its airplane step have no separate red capture.

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| MS-3 / MB-1.offline | a cold start offline opens the admitted account's cache; a session that only ended keeps it | yes; unchanged, and its suite passes with one test added |
| G19.cold (on `main`) | every session end without a refusal drops what a start could open (`dropPhoneCopies`); rewrites of one account's file take turns | yes; its suites pass on the merge. Its `ended` effect now also clears the gym copies, and its open low (a drop lost when the app is killed) is covered by this goal's two retries |

## Mutation checks
75 guards broken one at a time, all caught, each with the failing test names: `docs/evidence/AP-6/mutation-checks.txt`.

## Reviews
- `code-reviewer`, `security-reviewer` and `tdd-guide` on the diff before 3dd1b00b. Fixed there: an account switch after a
  session ended on its own did not clear; a clearing was tried only once; a re-sign-in could race the clearing; Ctrl-C could
  leave the phone in airplane mode; old member drafts kept contact details; join date and age were stored from the record;
  edit drafts of downloaded records survived sign-out; a confirmed payment kept its reference and note; inventory test gaps.
- A second look found two PRD §20.1.1 gaps (a lost session kept the roster; a refused payment did not purge it): 2d494550.
- `security-reviewer` on 3dd1b00b and 2d494550: the session-end clearing deleted a typed new-member form; one failed
  secure-store read could overwrite the owed record. Fixed in 70a8a7e7.
- `security-reviewer` on 70a8a7e7 and the merge: no path showing another account's data; two lows (the owed retry missed
  G19.cold's copies; sign-out still dropped the typed new-member form). Fixed in f4f023c4.
- `security-reviewer` on f4f023c4 and a838d7fb: no path found that still deletes, doubles or exposes parked work; one high
  finding about how the queues record a refusal, listed below.
- `code-reviewer` on 2d494550, 70a8a7e7, f4f023c4, a838d7fb, f15957f6 and the merge resolutions: no critical or high.
- `tdd-guide` on the same: two high, both guards with no test that would fail (clearings of one file taking turns; the web
  cache keeping one database per account). Both pinned. Both reviews also found that a session ending on its own kept sent
  gym commands, and `tdd-guide` that the re-admission test sent no visit mark. All fixed in 18a3c3a8, which no sub-agent
  has reviewed.
- Attempt 2: `code-reviewer` on 5e07bc71 (correctness and privacy): no critical or high; three lows, listed below.
- `code-reviewer` on the AI-file rules: no critical or high. One medium (dropping the review draft also drops corrections not
  yet confirmed) is the decision below; the recorded rule now says so. The inventory pattern was widened as it advised. Two
  lows are listed below.

## Review findings left open
| Severity | Where | Finding | Why left |
|----------|-------|---------|----------|
| high (reviewer's rating; predates this goal) | `data/gym-checkin-outbox.ts`, `data/gym-outbox.ts` | A send that runs after the account is banned but before the app learns of it is refused, so the entry is filed as needing attention. It is kept, parked and restored, but a visit mark or check-in in that state can only be removed, not sent again (a payment can, from Reconcile). **Correction, 24 December 2026:** a payment cannot be sent again either: Reconcile offers a refused payment only removal (OD23-RESEND). Visit marks and check-ins refused with no named reason can now be sent again (merged b5afcfdc). | Nothing is deleted. A set sent in the same window is also marked `rejected`, and PRD §20.1.1 keeps refused staff visits and payments as "Needs attention" that staff cannot push through. Telling "account inactive" apart needs a server hint (a contract change) and a resend action (S5). |
| low | `features/gym/roster/roster-store.ts` (`dropLostGymCopies`) | It decides whether there is anything to take from the store as it is before queued writes land, so a form or a confirmation being saved at that instant is missed. | The next role read or foreground takes it. |
| low | `features/gym/roster/roster-store.ts` (`refreshRoster`) | A register download already on its way when the role goes can still be saved after the sweep. | The next role read or foreground takes it; the server refuses later reads. |
| low | `features/gym/workspaces.ts` (`parseWorkspaces`) | A gym whose row does not parse (say a timezone the phone does not know) is skipped by a successful read, so it counts as a lost role. The sweep removed its roster this way before this change; it now takes member forms and sent commands too. | Needs a server row the app cannot read; unsent work stays. |
| medium (reviewer's rating; decided) | `data/sign-out-copies.ts` | Signing out with an AI review open loses the rows the member added or corrected and had not confirmed. | The draft is seeded from the server's analysis and autosaved untouched, so keeping it keeps a record copy. The same rule as any unsaved edit of a record; the analysis can be reopened from AI history. |
| low | `features/food/ai/photo-prepare.ts` | An app killed while a picture is prepared or previewed leaves the file in the app's cache (during preparation possibly the original, with its metadata). | No screen lists or reopens that folder, so no other account sees or sends it; the system clears the cache. A sweep of the camera, picker and manipulator folders is AI's to add. |
| low (from AI-3) | `features/food/ai/FoodAiPhotoScreen.tsx`, `FoodAiDescribeScreen.tsx` | A send that answers after its screen has gone still navigates to the analysis. | The server filters by owner, so another account sees "not found". Not a write to the phone. |
| low | gym form drafts | Typed payment, freeze, new-member and new-gym drafts survive a sign-out, a lost session and a role revocation. | Unsent input typed on this phone, not downloaded. A new member's form holds that person's contact details, in the staff account's encrypted file. |
| low | `data/use-account-session.ts` | A session that ends on its own, with nobody signing in afterwards, keeps the member's own encrypted records. | MB-1.offline's rule: only the member or the server ends the cache. |
| low | `data/use-account-session.ts` | The app killed between the sign-out removing the session and the owed record being written leaves the records until another account signs in (the gym and start copies still go at the next start). | A window of milliseconds; closing it means writing the record in the sign-out action itself. |
| low (predates this goal) | `data/use-account-session.ts`, `features/auth/forget-refused.ts` | A park that fails or is killed, for a banned (not erased) account, is not tried again at the next start, although the comment says it is. | The downloads stay until another account signs in; no unsent work is lost or shown to anyone. |
| low | `data/copy-owner.ts` | More than 10 accounts still owed a clearing drops the oldest from the list; untested. | Needs ten failed clearings on one phone. |
| low | `data/use-account-session.ts` | A start that throws clears the gym copies only at a later start; untested. | The next start repeats it. |
| low | tests | No test for a web restore cut between its two writes, or for gym queues through refusal, another sign-in and re-admission. | Entries are joined by id, and the refusal test for operations covers the second path. |
| low | `data/sign-out-copies.ts` | Sign-out followed at once by signing in to the same account skips the clearing. | The account is the same, and its new store is already writing. |

## Left undone, and why
Nothing on the card.

## Found for other goals
- S5: a refused visit mark or check-in has no resend or owner-reconciliation action (the high row above; PRD §20.1.1
  describes an owner or manager reconciliation).
  _Closed for the resend, 24 December 2026 (merged b5afcfdc). No separate owner or manager reconciliation action was added. Payments: see the correction in the high row._
- S6: food analytics says "1 logged days" (no singular form).
- AI: `send()` on the two AI input screens navigates after the screen has gone; nothing sweeps the photo cache folders after
  a killed app (both in the table above).

## Requests for other lanes' files
Changed here, outside S1, for the owners to know: `features/food/**` (S6; `features/food/ai/**` is AI-3's), `features/gym/GymMembersScreen.tsx` and
`roster/roster-store.ts` (S5), `data/**` (S8), `states/CachedContent.tsx` and `features/auth/__tests__/session-actions.test.ts` (S3),
`lib/i18n/states-copy.ts`, `lib/i18n/__tests__/root-language.test.tsx` and `features/progress/cached-state.ts` (S4),
`scripts/journeys/**` and `journeys/**` (S7), `app/_layout.tsx`, `app/gym/[gymId]/_layout.tsx` and their root-layout tests.

## Decisions forced (for the tracker decision log)
- Signing out removes downloaded records, including unsaved edits of those records (the draft is a copy of the record), and
  keeps queued operations and newly typed forms. The next sign-in needs a network before History shows anything.
- "Never synced" is said only when there is no sync time and no record at all.
- Food AI: the typed meal words stay in the account's own file at sign-out; the review of an analysis goes, unconfirmed
  corrections included; no meal photo file is meant to outlive its screen.

## Traps hit
- `renderHook(() => useAccountSession(jest.fn()))` restarts the hook's effect on every render; pass a stable function.
- The server reader of the journeys returns meals as `mealItems`. The first phone run passed both flows and then failed in
  the journey's own check, whose unit test had faked the wrong name.
- `adb reverse` keeps working in airplane mode, so airplane mode alone does not cut a journey build off from its replay. The
  journey turns the proxy off as well and judges the proxy log.
- One run on a838d7fb passed both flows and failed the journey's check with "1 request(s) reached the server while
  offline". It was a sign-in download already on its way when the proxy switched off, logged as `dropped`. The proxy runs in
  the runner's process and the adb calls block it, so requests cut off by the switch were logged after the check's start
  mark. Refused ones among them could also have satisfied "the app asked for something while offline" on their own. The
  step now waits 5 s before taking the mark (f15957f6); the check still fails any request after it that is not refused.
- Three tests render the real root layout with a stubbed shell that has no roles. A component mounted at shell level needs a
  stub in each; the third (`root-language.test.tsx`) showed only in the full `pnpm check`.
- A goal that lands while this one waits to merge can add device writes the inventory has never seen (AI-3 did). The test
  fails at the merge gate, which is what it is for.
- A replay port block can be taken by another goal between two runs (618 was, by `fitlog_ap1_replay`); this goal moved to 637.
