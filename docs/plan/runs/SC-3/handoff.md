# Handoff — SC-3 · Today, progress, body and goals        attempt 2 · worktree-agent-a5653aa1a1f5bf976 → plan/sc-3-today-progress-body · code at 59ed789a

**Branch.** This attempt ran in the worktree branch `worktree-agent-a5653aa1a1f5bf976`, which first fast-forwarded to
attempt 1's head `d471ebb8`. No history was rewritten. **Moving `plan/sc-3-today-progress-body` is left to the
coordinator:** the worktree isolation guard refused `git update-ref` from here. It is a pure fast-forward: `d471ebb8` is
an ancestor of this HEAD. Worktree `agent-a921650e59557d3bd` has that branch checked out at the old tree. After the move,
its index will look like a revert of attempt 2, so nothing may be committed from it.

**Outcome claimed.** Attempt 1's verdict raised six problems. Each is now dealt with:
- **I-05 photos is built for real.** Its own client lists photos, signs URLs through `personal-image-url-v1`, uploads
  under the AC44 cap with metadata stripped on the phone, deletes, and compares two dates.
- **B-04 is wired to MB-7's inbox.** It shows read and unread state, marks notices read or unread, and opens their
  destinations.
- **J-03 writes keep one operation id per intended change.**
- **Quick actions stay open until a start settles.**
- **The J-03 accent card uses on-container ink.**
- **New device checks on a release APK are real `expect` assertions.** They cover the AC42 edge cases, the AC05
  deletion, AC03 scheduled adherence, B-04 and I-05.

One review HIGH is left open and declared: photos lose their Exif orientation (see "Review findings left open").

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| Each listed screen exists with the §19.3 states and tests, and charts have a touch read-out and a text equivalent (tests) | **yes, with one declared gap** | Attempt 1's screens and tests stand (its box-1 row: `git show d471ebb8:docs/plan/runs/SC-3/handoff.md`), and attempt 2 closes two of its three gaps. **I-05** (`features/progress/PhotosScreen.tsx`, `PhotoAddSheet.tsx`, `use-photos.ts`, `photo-picker.ts`, `photo-text.ts`; client `data/photos.ts`, `data/image-strip.ts`) has these states: loading, offline ("Photos need a connection", with no stale images), error with Retry, empty with an Add action, ready with a usage line, compare, delete with a confirm, add with every refusal in fixed copy. Tests: `photos-screen.test.tsx` (28), `photos.test.ts` (39), `image-strip.test.ts` (6, checked against the server's own `checkImage`), `photo-picker.test.ts` (5) and `photo-text.test.ts` (2). **B-04** (`features/today/NotificationsScreen.tsx`, client `data/notifications.ts`) has these states: loading, offline, error with Retry, empty, ready with "N unread" (the server total), read state in words, mark read or unread, mark all, and an opened notice is marked read and then opens its destination. It shows "Last updated" with its own load time. Tests: `notifications-screen.test.tsx` (12) and `notifications.test.ts` (6). **Declared gap:** the other cached screens still pass `lastUpdated={null}`, because the member store does not record a last-load time. That is a precise request to the data lane below. Charts are unchanged from attempt 1 (`TrendChart` read-out and table, tested and checked on the device). |
| AC03, AC05 (Today part), AC19 and AC42 pass through the UI on an Android release build | **yes** | **Attempt 1:** `journeys/run.log`, 21 PASS. **Attempt 2:** `journeys/run-a2.log`, real assertions made by `tools/check.mjs`. Each line records what was seen, and a FAIL exits 1. Every FAIL is left in the log with its cause noted under it. **APK 1:** `fitlog-sc3-journey.apk`, built from 5af75f91, sha256 48d6342f…0498, on emulator-5600 (AVD fitlog-test, Android 14, IST) against the replay `fitlog_sc3_replay` (58921). **AC42:** a heavier 95 × 3 set before the baseline, a per-hand Dumbbell bench 55 × 3 (another load basis), and a 100 × 3 after the deadline all leave "No new measurement yet"; the late set is named "Outside goal window"; no 95/55/110 and no % appear. J-02 lists the per-hand exercise separately, and J-02a offers no per-hand set. The server refuses a session snapshot whose load basis differs from the exercise row, so a wrong basis on the same exercise cannot exist. The per-hand exercise is therefore the device case, and the per-hand unit test still stands. **AC05:** deleting the 78 kg source entry makes Today and Goals show 79 kg and 20 %, and the server row is deleted. **AC03 adherence:** the planned Push day was started from Today, logged and finished, and G-06 reads "100% · 1 of 1 planned sessions done". The server's `schedule_occurrences` has 12 Dec completed. **APK 2 (final code):** built from 59ed789a, sha256 d6801fc0f05754aae6e9aed58c32bb4718d208fb23bbb417900256d3680d4b6a. It re-runs I-05 and B-04, plus a smoke of Today, Goals and Analytics, because the code after 5af75f91 changes only photo, inbox and photo-copy files (`git diff --stat 5af75f91..59ed789a -- apps packages supabase`). The run-a2.log section that starts "== attempt 2 re-run on the final code" has these PASS lines:
- Today shows 79 kg;
- Goals shows 20 %;
- G-06 shows 1 of 1;
- I-05 shows the chosen size in KB;
- a date after tomorrow is refused, and on the server no such photo exists;
- the upload is listed, and on the server it is stored as a JPEG with no Exif or GPS;
- the delete;
- offline, then a reload;
- B-04 shows unread, Mark read, Mark unread, and opening a notice goes to Settings; on the server, read_at is set.

Two FAILs in that section were the driver's own misses: a picker tap that did not match the label, and a date fill typed over the system picker. Nothing was sent; the cause is written under each FAIL, and the same checks then passed. |
| No screen shows invented progress to a new user (an empty-state test per screen) | yes | Attempt 1's tests stand. New: I-05 "says photos are private and shows a new member an empty state, with no sample photos". B-04 "shows a new member an empty inbox, with no made-up messages". On the device, the new member's I-05 showed "No progress photos yet" and "0 of 2,000 photos". |
| The screens in both themes sit beside their Figma frames in `docs/evidence/SC-3/` | yes (the Light method is for the verifier to judge, as in attempt 1) | 30 Dark and Light pairs, with sheets in `sheets/`. Note that the I-05 captures (empty, two photos, compare, offline) and the B-04 capture come from the first attempt-2 APK (5af75f91). So I-05 empty shows "0 MB of 1 GB used" (now shown in KB), and I-05 offline shows the older body text "…online, not on this phone" (now "…stored privately online"). Everything else on them is current. These were added or re-captured in attempt 2: J-03, J-03a and J-03b (on-container ink on lime, in both themes: `sheets/J-03-goal-detail.png`), B-04 with inbox data, I-05 empty, with two photos, compare, and offline. `light-token-check.txt` was re-run with the same 6 findings as attempt 1, all explained there, and none on the new screens. The dark colours flagged in the I-05 Light capture are the test photo's own pixels. |

## Acceptance evidence
No ledger row is written: SC-3 is not the last prover of AC03, AC05, AC19, AC42 or AC44 (QA-3 and QA-4 follow).
| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|---|---|---|---|---|
| AC03 | APK 48d6342f, emulator-5600, replay, 12 Dec 2026 | pass, now including scheduled adherence | run-a2.log "AC03 scheduled-plan adherence…"; `journeys/a2-ac03-adherence.png` | no |
| AC05 (Today part) | same | pass, now including deletion of a source entry | run-a2.log "AC05 …delete…" lines | no |
| AC19 | attempt 1 run (APK 37b1b309) | pass | run.log J2 | no |
| AC42 | APK 48d6342f | pass: pre-baseline, after the deadline, and per-hand (a second load basis) | run-a2.log "AC42 …"; `journeys/a2-j03-deadline.png` | no |
| AC44 (storage messaging part) | APK 48d6342f and d6801fc0 | the usage line agrees with `image_usage_v1`; the cap copy is shown before upload | run-a2.log I-05 lines | no |

## Gates
| Gate | Command | Result |
|---|---|---|
| check | `pnpm check` at 3e691736 (the last commit with code or tests; only docs follow) | exit 0. 181 suites, 3,605 tests, "plan.json and board.html match GOALS.md", coverage ratchet verified. An earlier run at 59ed789a also passed (3,594 tests) |
| native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` at 59ed789a. `git diff --stat 59ed789a..3e691736 -- apps packages` changes only three test files, which are not bundled | "Exported: .expo/export-native", exit 0 |
| backend | `node --test scripts/backend/*.test.mjs` and `node scripts/backend/check-sql-sources.mjs` | 148 pass, 0 fail. "43 migrations (43 unchanged since main…, 0 new)". **The full `pnpm backend:test` was not run.** Its scripts are pinned to the shared 55321 stack (`scripts/backend/local-stack.mjs`) and write to it, and this task forbids writes there. SC-3 changes nothing under `supabase/`, `packages/` or `scripts/backend/`. Its new `src/data/` files are clients only, and they ran against the MB-6 and MB-7 server on the disposable replay (run-a2.log) |
| release APK 2 | `zsh docs/evidence/SC-3/tools/build-journey-apk.sh <out> <replay>` from 59ed789a | BUILD SUCCESSFUL; 53,205,517 bytes, sha256 d6801fc0f05754aae6e9aed58c32bb4718d208fb23bbb417900256d3680d4b6a ("building from 59ed789add77…") |
| journeys | `source docs/evidence/SC-3/tools/j2.sh` (check.mjs, drive.mjs, server.mjs) on emulator-5600 | run-a2.log: 53 PASS and 6 FAIL lines over both APKs PASS. Each FAIL has its cause written under it, and in every case the corrected check then passed |

## Inherited and used
| From | Claim | Held? |
|---|---|---|
| MB-6 | `upload_intent_v1`, `personal-image-url-v1` (upload, download 300 s, finalize, purge), `photo.save`/`photo.delete`, `image_usage_v1`, the server image check | yes, on the replay. A second PUT to a signed key is refused as `400 {"statusCode":"409","error":"Duplicate"}` (`storage-duplicate-put.txt`); the client now treats it as uploaded |
| MB-7 | `notifications_v1`, `notification_mark_v1`, `notifications_mark_all_read_v1`, domain `notificationSchema` | yes |
| MB-4 | scheduled occurrences and `adherence` | yes (1 of 1 on the device) |
| attempt 1 | screens, tests and run.log | re-checked where touched |

## Mutation checks
Recorded in `docs/evidence/SC-3/mutations-a2.txt`, with the failing test named for each. Each mutation was reverted with `git checkout`.
- **M1:** intent reuse.
- **M2:** the sheet closes only when the start succeeds.
- **M3:** Exif APP1 kept.
- **M4:** the PT409 mapping.
- **M5:** a rejected upload is saved.
- **M6:** the signed-path check.
- **M7:** opening a notice marks it read.
- **M8:** duplicate PUT detection.
- **M9:** the expired-reservation check.
- **M10:** the unread total.
- **M11:** the draft freeze and the field lock. Each of the two masks the other, so M11 and M11b alone survive as equivalents, and M11c breaks both, which a test catches.
- **M12:** skip unknown notice kinds.
- **M13:** the date-ahead check.
- **M14:** the expired retry.

Attempt 1's `mutations.md` stands.

Red runs (each new test was run against the code before its fix):
- `red-a2-goal-retry.txt`
- `red-a2-quick-actions.txt`
- `red-a2-image-strip.txt`
- `red-a2-photos.txt`
- `red-a2-photos-screen.txt` (the tdd-guide's reproduction at cf24d607: 23 failures)
- `red-a2-notifications.txt`
- `red-a2-storage-text.txt`
- `red-a2-review-photos.txt`
- `red-a2-review-photos-screen.txt`
- `red-a2-review-inbox.txt`

## Review findings left open
The reviewers ran on `main...HEAD` at 2f1bd490:
- `code-reviewer`;
- `security-reviewer`. Its brief began with the override text, because P3 and P3b, as written, were refused by the worktree isolation guard. Their equivalents in the worktree, and P1, P2, P4 and P5 for both paths, gave the corrected result;
- `tdd-guide`.

**Fixed:**
- **CR-H1:** a retry after the PUT landed.
- **CR-H2:** an expired reservation renews only the intent id, once.
- **CR-H3:** the first Save freezes the draft and locks the fields until a new pick.
- **CR-M1:** an unreachable Edge function counts as offline.
- **CR-M3:** the date must be a real day, no later than tomorrow.
- **CR-M5:** unread follows the server total.
- **CR-L1, part:** the delete is keyed by photo.
- **CR-L6:** unknown notice kinds are skipped.
- **SEC-M1:** an iOS `file://` pick is deleted after reading.
- **SEC-M2, part:** the copy no longer says photos are never on the phone.
- **TDD-H1:** Pause, then Complete.
- **TDD-H2:** the signed-path negatives.
- **TDD-H3:** inbox client tests.
- **TDD-M4, M5, M7 (PNG and every HEIC brand), M9 to M16 (M15: J-03 ink in the progress, not-measured and J-03b states, in both themes), L17 (the delete-retry assertion can now fail), and the picker's 32 MiB edge:** tests added. The new pinning tests passed against the existing code, which was already right, so they have no red run.
- **TDD-M6, part:** the client-level code and hint mapping is pinned, and so is `isDuplicate`. The `nativePhotoPort` transport (Edge `{code}` body, 413 PUT) has no unit test; the device run exercised it.
- **CR-M4 / SEC-M3, part:** re-sign on resume, and keep the last URL when a re-sign fails.

**Open:**
- **HIGH · `data/image-strip.ts` · Exif Orientation is dropped with APP1, so a portrait camera JPEG stored with Orientation 6 shows sideways (CR-H4).** It cannot be fixed inside this lane's files:
  - the MB-6 server allow-list refuses any APP1, so the tag cannot be kept;
  - rotating the pixels needs a re-encoder. That means a new native dependency such as `expo-image-manipulator`: a change to the shared `apps/mobile/package.json` and lockfile, a new native module and a rebuild.

  **Attempted:** `pnpm exec expo install expo-image-manipulator` was refused by this session's permission system, which classed it as an unwanted action. It was not worked around. The fix is planned and ready to resume:
  - an Orientation reader (APP1 `Exif`, II and MM byte order, tag 0x0112, with bounds checks);
  - a picker step that re-encodes upright when the orientation is not 1, before the strip;
  - a device check on a 64×32 Orientation-6 fixture: the stored SOF must be 32×64, with no Exif.

  The request is below. Until it is done, a camera photo saved in portrait may show rotated. Android's DocumentPicker test photos were upright, so this was not observed on the device.
- MEDIUM · `PhotosScreen.tsx` · decoded photos may sit in the platform image disk cache (Fresco on Android, NSURLCache on iOS). Nothing clears that cache on sign-out (SEC-M2). It needs `expo-image` with `cachePolicy="memory"`, which is a new dependency, or a cache clear in the sign-out path, which is the auth lane's.
- MEDIUM · `use-photos.ts` · every photo is re-signed every 240 s, all at once (up to 500), with no thumbnails or virtualisation (CR-M4, SEC-M3). The server's `thumbnail` variant is unused.
- MEDIUM · orphaned `active` or expired assets are not purged and keep holding quota (CR-M2). A server-side sweep in MB-6 would be the better fix.
- MEDIUM (tdd) · the APP2/APP0/APP14 strip cases are not pinned (the server check is the backstop). The `nativePhotoPort` and `nativeInboxPort` transports have no unit tests.
- LOW (security) · `isTemporary` treats any `file://` pick as the app's own copy. That holds for this picker setup, because Android returns `content://` and iOS always copies. The reviewer's narrower rule ("inside the app container") was not applied, because it would need a rebuild to check.
- LOW:
  - APP0 JFXX/JFIF thumbnails and the ICC payload pass on their identifier alone, on both the client and the server (SEC-4);
  - the signed path is checked for shape only, not owner or asset (SEC-5);
  - there is no read cap when the picker reports no size (SEC-6);
  - `baseUrl` falls back to '' (SEC-7);
  - the delete does not reload on `changed` (CR-L1);
  - the add sheet unmounts in compare (CR-L2);
  - two taps in one frame (CR-L3);
  - the default date goes stale after midnight (CR-L4);
  - the list is capped at 500 (CR-L5);
  - an open whose mark fails stays put (CR-L7; kept and pinned by a test);
  - the KB, MB and GB units are not translated (CR-L8);
  - `PhotosScreen`, `PhotoAddSheet` and `NotificationsScreen` have functions over 50 lines (CR-L9);
  - 22023 is shown as "try again" (CR-L10);
  - the compare view has no back control in its header (Done closes it).
- Attempt 1's open items stand, except the QuickActions MEDIUM and "Pause/Complete use a fresh operation id per tap", which are both fixed.

## Left undone, and why
- Exif orientation (above).
- The "Last updated" time on screens fed by the member store: it needs a last-load time in the data layer (request).
- The notice destinations open Settings: there are no export routes in the app yet (SC-6).

## Found for other goals
- MB-6:
  - a sweep for orphaned `active` or expired progress-photo assets;
  - optionally, refuse JFXX and non-empty JFIF thumbnails in `image-check.ts`;
  - a per-member rate limit on `download`.
- SC-6: export routes. B-04's `noticeRoute` (`features/today/notification-text.ts`) is the one line to change.
- Auth (sign-out): clear the image caches (photos), as well as attempt 1's preference keys.

## Requests for other lanes' files
- **Shared `apps/mobile/package.json` and lockfile, S4 or owner: add `expo-image-manipulator`** (SDK 57), so the picker can re-encode a photo with Orientation ≠ 1 upright before stripping. Add `expo-image` too, with `cachePolicy="memory"` for private photos.
- **Data lane (`member-store.ts`, `cache-rows.ts`):** record the time of the last successful remote load (a meta row, set in `mergeRemote`) and expose it on the member snapshot, so `CachedContent` can say "Last updated" on Today, Progress, Goals and Analytics.
- **S3 `apps/mobile/src/shell/routes.ts`:** the personal rules from attempt 1 (a declared cross-lane edit).
- **Declared cross-lane files in this attempt:** `apps/mobile/src/data/photos.ts`, `image-strip.ts` and `notifications.ts` are new client files in the data lane's folder. The task named them ("its own read client in apps/mobile/src/data/").

## Decisions forced (for the tracker decision log)
- HEIC is refused on the phone, with copy asking for JPEG.
- No thumbnails: the grid uses the original.
- Notice destinations open `/settings` until SC-6.
- The first Save freezes a photo draft. Its details unlock only on a new pick. An expired reservation renews only its intent id, once.
- A Storage "Duplicate" answer to a retried PUT counts as uploaded; finalize re-checks the bytes.
- Photo sizes under 1 MB show in KB.

## Traps hit
- `schedule_programme_v1` refuses a past effective date, so adherence was shown by doing today's planned session.
- MB-6 holds 5 MiB and one slot for a deleted image while its upload URL lives (7,500 s), so usage does not drop at once after a delete.
- A primary button at the bottom edge of a sheet does not take the tap. Scroll first.
- The worktree guard refuses `git -C <main checkout>`, so P3 and P3b were run as `git grep … main` from the worktree.
