# Handoff — SC-6 · Settings, privacy and account        attempt 2 · plan/sc-6-settings-privacy-account · app code and APK at 98a41c13 (later commits change only evidence and docs: `git diff --stat 98a41c13 HEAD -- apps packages supabase scripts` prints nothing)

**Outcome claimed.** The member settings area is built and tested. It covers the K-01 hub, edit profile, K-02 account and security, K-03 units and language, K-04 logging, K-06 notifications, K-07 data and privacy (with the export list and export detail), K-07b delete account, K-08 AI permission (read-only) and K-10 about and licences. Every string goes through `t()`. On an Android release build, export and deletion run end to end against a disposable replay. On the same build, every settings path stays usable with notifications and photos denied, at 200% text, with animations off and with TalkBack on. Every action failure names a support reference, and a refused load shows an unauthorized state. The final device run is 117 PASS, 0 FAIL. All four Done-when boxes are met, and the goal is ready for verification.

**Attempt 2 (verdict `docs/plan/runs/SC-6/verdict-attempt1.md` on main).** Box 1 failed on support references for action failures. Fixed:
- every action failure on K-02, K-03, K-04, K-06, edit profile, export request, export save, K-07b (request, reauth, receipt Close, device clean-up note) and K-01 sign-out now names a support reference, never the error;
- a refused load (42501) shows an announced unauthorized state with a reference;
- the K-01 row now says what K-02 holds;
- the journeys reach each screen's main action at 200%, walk K-02, K-06, K-07 and K-07b under TalkBack, and tap the disabled Delete button on a near miss.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| Each listed screen exists with the §19.3 states and tests, and every string goes through `t()` | yes, with one honest limit (below) | **Screens:** `apps/mobile/src/features/settings/` (13 screen and helper files) and 11 routes under `apps/mobile/src/app/`. **Tests:** 15 suites in `src/features/settings/__tests__/`, run with `pnpm --filter @fitlog/mobile exec jest src/features/settings` → `Tests: 182 passed, 182 total` (on 98a41c13) (see Gates). **RED captures:** `docs/evidence/SC-6/red/*.txt`, taken before each screen and each review fix, including `red/review-late-device-fixes.txt` for the late review and `red/attempt2-support-references.txt` for attempt 2 (17 tests failing before the fix, then the announcement test). **Guard mutations:** 54 of 54 caught (`docs/evidence/SC-6/mutations/guards.txt`). **Copy:** all copy is in `src/lib/i18n/settings-copy.ts` (en and hi, `satisfies Record<keyof typeof settingsEn, string>`). The copy-literal scan is part of `pnpm check`, and its baseline shrank 12 → 10 because two SC-6 entries were removed. **Support references (PRD 19.3):** every action failure shows fixed words plus `Support reference: FL-xxxxxxxx` (`failedStatus` and `StatusLine` in `parts.tsx`; the reference hashes a fresh random UUID, so it cannot carry error text). Each screen's failure test asserts the reference with `expectSupportReference` (and, where the error has words, that they are absent); successes and checks made before sending (empty field, short password, invalid profile, unsynced work) assert no reference, because nothing failed. **States:** loading, error with a support reference and retry, unauthorized for a load the server refuses (42501: `settings-unauthorized`, announced, with a reference and Try again), stale cached content with "Last updated" (`RemoteView` and `useRemote` in `parts.tsx`), empty (exports), not found (export detail), unauthorized (notifications denied, sole gym owner) and expired (export). **Limit:** K-08 is read-only. No RPC exists that records an `ai_processing` decision from settings, and there is no AI notice version, so K-08 shows the current decision (off by default) and offers no switch it could not honour. K-08a (withdraw) is not built. Requests are below. |
| Export and account deletion run end to end from the UI on an Android release build (AC05 export and deletion, AC30 member part) | **yes** | `docs/evidence/SC-6/journeys-run.txt`, J3 (export) and J9 (deletion), with real assertions on screen and on the server. The near-miss check now finds the button by its full label (`Delete account · type DELETE first`), asserts it is disabled, taps it (the tapped node is printed), and asserts that nothing changed on screen or on the server. See the run record at the top of that file and the README. |
| With photo and notification permissions denied, at 200% text, with Reduce Motion and with TalkBack, every settings path stays usable (AC31 member part; journey plus audit notes) | **yes** | **On the release build** (`journeys-run.txt`, final run `117 PASS, 0 FAIL` on the APK from 98a41c13):<br>- **J4, notifications denied for good.** The run starts from a fresh app launch with POST_NOTIFICATIONS revoked and flagged user-set and user-fixed. K-06 opens, and no primer is offered while reminders are off. Android 14 still reported the permission as askable, so the primer showed once and the journey tapped Continue (the system answered with a denial and no dialog). After that, the device shows the manual alternative **Open Settings**, the primer is gone, and no permission dialog is on screen. The choices save with the waiting-for-permission copy. Reopening K-06 shows Open Settings again and does not prompt.<br>- **J5:** the app declares no photo permission, and every walk ran without one.<br>- **J6:** at 200% text, every settings screen opens with its own content (the hub, K-02, K-03, K-04, K-06, K-08, K-07, exports, K-10 and licences), and each screen's main action is scrolled into view as a clickable control with its own label: Change password (K-02), Save preferences (K-03, K-04, K-06), Delete account (K-07), Request export (exports). K-08 is read-only and has none.<br>- **J7:** with animations off, the same walk passes, main actions included.<br>- **J8, TalkBack:** each screen is scrolled into place with TalkBack off (TalkBack takes one-finger swipes for itself), then TalkBack is turned on and the node tree it reads is dumped (`docs/evidence/SC-6/talkback/*.jsonl`). Each control must be a clickable node with its own label: the 6 hub rows; K-02 Current password, New password, Change password; K-06 Back, Workout reminder, Save preferences; K-07 Request or download an export, Delete account; K-07b Type DELETE to confirm. The disabled Delete account must be read out as unavailable, with the reason.<br><br>**Jest also covers** the denied, manual and no-re-prompt paths (`notification-settings-screen.test.tsx`), and K-01 at `fontScale: 2` and `reduced: true` (`settings-screen.test.tsx`). Audit notes: `docs/evidence/SC-6/a11y-audit.md`. The previous partial run (73/6) is kept in `earlier-runs/journeys-fdaf7f29.txt`. |
| The licences screen (K-10) lists every bundled font and seed source | yes | `src/features/settings/__tests__/licences-screen.test.tsx`. It works out the bundled fonts from `apps/mobile/package.json`, the `@expo-google-fonts/*` entries in `pnpm-lock.yaml` and the `useFonts` families in `src/app/_layout.tsx`, and the seed sources from `content/catalogue.json`. It asserts that each one is rendered and that the licence texts equal `assets/licenses/*.txt` byte for byte, so it fails when a bundled font or source has no entry. The device walk also opens the licences screen at 100% and 200% (J2, J6). |

## Acceptance evidence
| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| AC05 (export and deletion part) | Android release APK (sha256 in the run record), emulator-5640 AVD fitlog-sc6 (Android 14), replay fitlog_sc6_replay, 12 Dec 2026 | pass for export and deletion (every J3 and J9 check) | `docs/evidence/SC-6/journeys-run.txt` J3, J9 | no (SC-6 is not the last prover) |
| AC30 (member part) | same run | pass (member part) | J3 (≤24 h due time shown, worker run, ready, audited downloads), J9 (deletion_pending, sessions revoked, ban, erasure past the 7,500 s object wait, tombstone, sign-in refused) | no |
| AC31 (member part) | same run | pass (member part): every J4–J8 check (117/0 run) | J4–J8 and `a11y-audit.md` | no |

## Gates
| Gate | Command | Result |
|------|---------|--------|
| Repo check | `pnpm check` | exit 0 on 98a41c13 (the final app code): `Tests: 3557 passed, 3557 total`. The coverage ratchet is verified, and `plan.json and board.html match GOALS.md`. |
| Native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | `Exported: .expo/export-native`, exit 0 (on 98a41c13) |
| Settings tests | `pnpm --filter @fitlog/mobile exec jest src/features/settings src/lib/i18n` | in `pnpm check` |
| Guard mutations | `zsh docs/evidence/SC-6/tools/mutations.sh` | `caught 54, missed or not applied 0`; `source after the run: unchanged` |
| Device journeys | `zsh docs/evidence/SC-6/tools/journeys.sh <replay> <apk> <member json> <register>` | final run `journeys-run.txt`: `117 PASS, 0 FAIL` (12 Dec 2026 09:47Z, fresh member, APK sha256 `2bbf74ad…` built from 98a41c13). Every run is kept in `docs/evidence/SC-6/earlier-runs/`. Attempt 1: the 73/6 partial run, 81/0 on the da25ee71 APK, and the b7fc8960 runs (14/67 with no member file, 80/1 with the welcome-screen wait, then 81/0 in `journeys-b7fc8960.txt`). Attempt 2, on the 582e50c0 APK: run 1, 101/16. The driver looked for the disabled button as `Delete account`, but its label is `Delete account · type DELETE first`, and at 200% the walk lost its place after K-02. Run 2, 104/13: a hub row clipped under the navigation bar was tapped, which opened nothing, so the driver now taps only nodes fully on screen. Run 3, 117/0. The app then changed once more (the announcement), so the APK was rebuilt from 98a41c13 and the final run is 117/0. |
| Light captures against Light tokens (SC-5 method) | `python3 -I docs/evidence/SC-6/tools/light-token-check.py` | `light-token-check.txt` on the final captures: `token chain differences: 0; pixel checks failed: 0`. The earlier K-07 failure was a wrong role in the check, not in the app. The check assumed surfaceHigh for every card, but `src/ui/Card.tsx` maps the default tone `surface` to surfaceContainer (#F5F4EA) and only `tone="high"` to surfaceHigh (#EFEEE4). The check now takes each capture's card role from the tone that screen uses: K-01 and K-07b use `high`, K-07 uses the default. No token was changed. |
| Backend tests | not run | No change under `supabase/`, `packages/domain/`, `scripts/backend/` or `src/data/` |

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| MB-7 | `account_export_request_v1`, `account_exports_v1`, `account_export_get_v1` and `account_export_file_v1` (audited, PT410 when expired) | yes. The parsers match the real shapes, and the journey's download audit rows are read from `private.account_export_downloads`. |
| MB-7 | `account_deletion_preview_v1` / `account_deletion_request_v1`: recent sign-in within 10 minutes (42501), sole owner (PT409), revoke, ban, then erasure after 7,500 s | yes. Reauth is exercised by aging the session (J9). |
| MB-7 | `scripts/backend/account-worker.mjs` `runAccountJobs` and `fileRegister` | yes. Used unchanged by `tools/fixture.mjs`. |
| MB-1 | `update_preferences_v1` (writes `profiles.locale` etc.), `my_sessions_v1`, `revoke_session_v1` | yes. `revoke_session` does **not** refuse the current session, so the UI hides that action (code-review L3). |
| S3 | `usePermissionPrimer`, `ErrorState`, `CachedContent`, `StatePanel` | yes |
| SC-5 | Device tooling (`build-apk.sh`, `drive.mjs`, `cap.sh`, `light-token-check.py`) | adapted into `docs/evidence/SC-6/tools/` |

## Mutation checks
`docs/evidence/SC-6/mutations/guards.txt`. All 36 were caught by a named test, and the source was unchanged afterwards. The guards covered are:
- the L9 notifier kind and time filters;
- the K-07b typed word, reauth, sole owner, on-device forgetting, operation-id reuse and reporting of a failed clean-up;
- the K-01 sign-out pending guard, and the reminder and zip clean-up on sign-out;
- export operation-id reuse and renewal, the expiry judgement and the non-UUID id;
- the bundle name regex, and the zip being deleted after sharing;
- the K-06 day and time validation, primer gating, denied fallback, and scheduling on grant;
- K-03 zone validation;
- K-02's strength check, current-password requirement and stale-session removal;
- the reauth and expired failure kinds;
- the re-plan of upkeep after a blocked outcome;
- the two device bugs: `rpc` called as a method, and Postgres microseconds cut before they reach Hermes;
- the late-review guards: export files untouched by the cut, a synchronous client throw mapped to a failure kind, short fractions padded, short offsets written in full, and an unreadable time mapped to a failure kind.

`docs/evidence/SC-6/mutations/language-tests.txt` holds two mutations for the re-pointed G14 test, both caught.

## Review findings left open
The `code-reviewer`, `security-reviewer` and `tdd-guide` reviews ran on `git diff main...HEAD`. Every critical and high finding is fixed. The attempt-2 diff had its own `code-reviewer` pass (no critical or high).

**Fixed:**
- **K-02 password change needs no current password (security HIGH).** It now reauthenticates with the current password first.
- **Reminders never re-planned (code HIGH).** `ReminderUpkeep` now re-plans on launch and on return, every 6 h and straight away after a `blocked` outcome, and a primer grant schedules the saved plan.
- **`account-device` untested, PT410 on open untested, mutation run not recorded (tdd HIGH).** All three are now covered.

**Mediums fixed:**
- the plaintext export zip is now deleted after sharing, and its folder is swept on sign-out and deletion;
- deletion now cancels reminders and reports a failed clean-up;
- the receipt now blocks Android back and reports a failed Close;
- edits made during a save in flight are kept;
- `replace` is now guarded against a stale load;
- a revoke the server no longer knows is now treated as signed out;
- the AI copy no longer promises a switch;
- the zipped files are shown by their file names.

**Left open:**
- **MEDIUM:** `export-bundle.ts:57-60`. The zip holds `JSON.stringify(content, null, 2)`, but the manifest's `sha256` covers Postgres `jsonb::text`, so the checksums in the zip never verify. Fixing it needs the file RPC to return the canonical text (S8 request).
- **MEDIUM:** `apps/mobile/src/data/member-store.ts:751`. `store.clear()` neither runs through `serialize()` nor stops the 15 s sync, and the SQLCipher file and its key stay on the phone. This is S8's file (request). The screen does report a failed clean-up.
- **Fixed in attempt 2:** support references on action failures, and the unauthorized state for a refused load. The attempt-2 review's MEDIUM (the unauthorized panel was not announced) is fixed too.
- **MEDIUM (attempt-2 review), not SC-6's file:** `AppearanceScreen.tsx:157-170` (QA-1's screen, not on the SC-6 card) shows a theme storage failure with no reference. Listed under Found for other goals.
- **LOW (attempt-2 review):**
  - `failedStatus` calls `Crypto.randomUUID()` in catch blocks; if that ever threw, no message would show.
  - The exports test expects `op-3`, because the failure's reference takes one mocked UUID. The retry-reuses-`op-1` assertion is unchanged.
  - Some `hidden` checks match one word of the error, not the whole message.
  - A failed export *job* row shows `setExportFailed` with no reference. It reports the server job's state, not a failed action.
- **LOW:** `account-api.ts` `same_password` maps to `unknown`.
- **LOW:** reauthentication leaves the previous session alive until deletion.
- **LOW:** notification taps are not routed (`data.destination` is unused).
- **LOW:** K-03 reports "couldn't save" if the local profile write fails after the server saved.
- **Declined:** relaxing the typed word to case-insensitive (code-review L5). The confirmation stays exact by design, and the field auto-capitalises.

## Left undone, and why
- **K-08 write and K-08a.** No backend path records an `ai_processing` decision, and AI-3 and G15.api are Blocked.
- **Rows dropped because they have no backend.**
  - K-06: meal reminders, weigh-in, new records and quiet hours.
  - K-03: week start.
  - K-04: warm-ups, weight rounding and keep-screen-on.
  - These are listed as Figma differences, and PRD 19.3 forbids fake reminders.
- **Email and phone change, and provider linking (K-02).** Not built. Password change is built.
- **K-10 support contact.** None exists (PL-9 / owner), and none is invented.
- **The logger does not yet read K-04's `restSeconds`, `loggerFields`, `sound` or `haptics`.** That is SC-1/S4's work.

## Found for other goals
- **QA-1 / DS (Appearance):** `AppearanceScreen.tsx` storage failures should carry a support reference too (PRD 19.3).
- **B-04 inbox (S4).** The inbox entry point belongs to the Today family.
- **SC-1 / S4.** The logger should consume K-04 preferences.
- **S8.** The export file RPC should return canonical text so the zip checksums verify. `store.forget()` should stop sync, delete the SQLCipher file and its key, and run when `account_status` reports `deletion_pending`.
- **S8 / MB-1.** `revoke_session` could refuse the current session server-side.
- **S6 / S8.** An RPC to record and withdraw `ai_processing` consent, plus an AI notice version, would unlock K-08 and K-08a.
- **Backend.** `secure_password_change` (`supabase/config.toml`), or a server-side recent-sign-in check on password change, so a raw `updateUser` cannot skip the app's current-password step.

## Requests for other lanes' files (touched in this diff, smallest change)
- **`apps/mobile/package.json` and `pnpm-lock.yaml`:** `expo-notifications ~57.0.26`, added via `npx expo install`. There is no config plugin, because the library manifest declares POST_NOTIFICATIONS and the plugin would add a push entitlement.
- **`docs/architecture/004-minimum-os-and-native-versions.md`:** the generated native-versions block was regenerated (`node apps/mobile/scripts/native-versions.cjs`). No floor changed.
- **`apps/mobile/src/lib/i18n/en.ts` and `hi.ts` (S4):** one import and one spread each.
- **`apps/mobile/src/lib/i18n/__tests__/profile-language.test.tsx` (S4, G14.app):**
  - Language moved to K-03, so the three shipping-app tests now drive `UnitsLanguageScreen`.
  - The assertions are equally strong: one `update_preferences_v1` call carries `locale: 'hi'`, there is no direct table write, the exact offline copy is checked, and the locale and cache stay `en` on failure.
  - Mutations are recorded.
- **`apps/mobile/src/shell/routes.ts` (S3):** 11 personal routes.
- **`apps/mobile/src/app/_layout.tsx` (S3):** mounts `<ReminderUpkeep />` inside `ShellProvider`.
- **`src/ui/__tests__/root-layout-gate.test.tsx` and `src/shell/__tests__/root-shell.test.tsx` (S3):** one `jest.mock` line each, stubbing `ReminderUpkeep`, which reads the member workspace those tests replace.
- **`apps/mobile/scripts/copy-literal-baseline.json`:** two SC-6 entries removed. The baseline shrank.

## Decisions forced (for the tracker decision log)
- **Language and time zone moved from edit profile to K-03,** as in Figma. Edit profile keeps name and weekly goal.
- **K-08 is read-only** until a consent write path exists.
- **Reminders are re-planned on launch and on return** (at most every 6 h), because the plan only covers 14 days.
- **The export zip lives only for the share sheet.** It is deleted afterwards and swept on sign-out and deletion.
- **A password change requires the current password.**

## Device bugs the release build found (fixed, with tests)
- **Every settings RPC failed on the phone.** `account-api.ts` `rpc()` called `backend.rpc` detached, but supabase-js reads `this.rest`, and Jest fakes hid this. It is now called as a method (RED: `red/device-rpc-this.txt`).
- **Hermes cannot parse Postgres microsecond timestamps.** Every RPC answer is now cut to milliseconds by `hermesTimestamps` (RED: `red/device-hermes-timestamps.txt`).

## Late review of the two device fixes (after the main reviews)
A `code-reviewer` pass on `38eb535a`, `da25ee71` and `ac73ec51` found the following. All are fixed test-first (RED in `red/review-late-device-fixes.txt`), with guard mutations:
- **HIGH, fixed.** The Hermes timestamp cut also ran on `account_export_file_v1`, so the member's exported data was rewritten in the zip (microseconds cut, and a space turned into `T`). The export file now goes through `rpcRaw` untouched. Nothing parses its dates.
- **MEDIUM, fixed.** A client that throws on the call itself escaped as a raw error. The call now starts inside `then`, so a throw becomes a failure kind.
- **MEDIUM, fixed.** The timestamp pattern now reads every form a text cast gives: `+00` and `+0530` offsets, no fraction, and 1–2 digit fractions (padded to milliseconds). An unreadable session or consent time is now a `SettingsFailure`, not a raw `RangeError`.
- **LOW, folded into the fix above:** the unchecked `as string` cast on `recorded_at`. Still open: `published_at` keeps its cast; a null there is treated as unpublished, as before.

The APK in the final device run was rebuilt after these fixes, from b7fc8960 (see the run record).

## Traps hit
- **The journeys need a finished personal setup.** `fixture.mjs` sets `setup_step = 'done'` on the replay only.
- **TalkBack's own first-run notification prompt covers the app.** The journey pre-grants it.
- **Android 14 reports a revoked, user-fixed POST_NOTIFICATIONS as askable** on the first request after the revoke, so the primer shows once. The journey taps Continue and then asserts the manual path and no re-prompt.
- **A disabled button's label is not its visible text.** The K-07b button reads `Delete account · type DELETE first` while disabled, so the old near-miss tap on `Delete account` matched nothing. The journey now finds it by that label.
- **At 200%, a row clipped under the navigation bar gets tapped and opens nothing.** The driver taps only nodes fully on screen.
- **The hub is long at 200% text.** The driver scrolls further down before giving up, so K-10 is reached by scrolling, as a person would.
- **The replay and the emulator are stopped:** 0 sc6 containers, 0 volumes. The AVD `fitlog-sc6` is kept on disk, stopped. (Also true after attempt 2.)
- **The worktree started 50 commits behind main.** It was fast-forwarded first.
- **react-hooks lint rules** (`purity`, `set-state-in-effect`, `refs`) rejected draft-syncing effects and ref writes during render. The drafts are now derived as `edited ?? draftFrom(prefs)`.
- **Adding expo-notifications drifts the generated table in record 004,** which the `native-floors` test catches.
- **expo-notifications prints an Expo Go push warning in Jest.** It is harmless.
- **`git -C <main checkout>` is refused from an isolated worktree.** P3 and P3b ran with `git grep … main` from the worktree (same object store), and P5 for the main path compared the file content with `git show main:` (all passed).
