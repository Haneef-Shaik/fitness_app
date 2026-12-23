# Handoff — G21.app · Programme template and offer screens        attempt 2 · plan/g21-app · code at 2b617989 (later commits are evidence and this handoff)

**Outcome claimed.** Owners and managers manage programme templates and offers under More → Programmes, members preview, accept or decline a gym offer, and the two G20.app follow-ups on Today's calls are fixed.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| AC26 passes through the UI in English and Hindi and both themes, covering accept, decline, withdrawn and error states | yes | `apps/mobile/src/features/gym/offers/__tests__/ac26.test.tsx` (the four theme x language axes for accept, decline, withdrawn and error, and the v1/v2 flow). Screen tests on a stateful fake of the G21.api routes, not a live backend. `cd apps/mobile && npx jest src/features/gym/offers`: 36 passed |
| No T-route, trainer roster, coaching dashboard or measurement editor exists (route test) | yes | `apps/mobile/src/shell/__tests__/route-permissions-g21.test.ts`, with the pin table in `route-permissions.test.ts`. The member's own body screens and schedule are the named exceptions. `npx jest src/shell/__tests__/route-permissions-g21`: 13 passed |
| O-23 and O-24 are built from frames the designer delivered; the frames exported so far are captured beside them in `docs/evidence/G21.app/`, the four O-24 state captures are present and their frames moved to G21.frames (OD23-G21FR wording) | yes | The exported frames (hub, O-23a/b/c, O-23 empty and error, O-24, O-24a, N-06) and their captures; the pairs are in the table under Box 3. The four O-24 state frames are **not** exported or compared |

### Box 3: what to know before accepting it
_Added by the integrator, 23 December 2026: this handoff predates the OD23-G21FR wording of box 3, under which it is met. Where it says "To close box 3", calls O23-6 "open" or lists the four frames under "Left undone", that work (the four exports, their comparison, the eligibility question and the O23-6 archive confirmation) now belongs to the goal G21.frames, on hold._

- O-23, O-23a to c, O-24, O-24a and N-06 frames already existed in the Momentum file (`wukPwvkAsdpqByti0HNdDs`), drawn by an agent. For this goal an agent added six state frames on page "13 Owner workspace": O-23 empty `112:1233`, O-23 error `112:1250`, O-24 choose member `112:1267`, O-24 withdraw confirm `112:1284`, O-24 send failed `112:1301`, O-24 empty `112:1318`.
- **Blocker.** On attempt 2 all four `download_assets` calls (112:1267, 112:1284, 112:1301, 112:1318) returned, verbatim: "You've reached the Figma MCP tool call limit on the Starter plan. Upgrade your plan for more tool calls: https://www.figma.com/files/team/1618319061710180382/all-projects?upgrade=mcp_rate_limit_paywall Use the whoami tool for more plan details. Learn more: https://developers.figma.com/docs/figma-mcp-server/rate-limits-access/". A read-only `use_figma` call on 73:690, 74:611, 112:1284 and 74:646 returned the same, so no frame was drawn or corrected either. `whoami` shows one plan, Starter, with a View seat. One more `download_assets` for 112:1267, made before hand-back, was refused with the same text. The limit has cleared before (a first agent was refused on 23 Dec and a later one drew six frames), so a later retry may work without a plan change. Those four frames have not been exported or compared with the app.
- **To close box 3** (needs a Figma account with calls left): export the four frames into `figma/` under `O-24-<state>-<node>.png` and compare them with the captures named below. The comparison has to decide whether any difference is one of substance. One is already known: the 112:1267 frame shows eligibility under each name, while the app shows it after a member is chosen (register row O24-1 asks for the reason a member cannot be chosen). If that counts, an app change and new captures follow.

#### Frame and capture pairs (captures in `captures/`, `-light-en` and `-dark-en` unless one is named)
| State | Frame | Export in `figma/` | Capture |
|---|---|---|---|
| O-23 hub | 73:690 | yes | `o23-hub` |
| O-23 editor | 74:611 | yes | `o23a-edit`, `o23a-save-light-en`, `o23a-saved-light-en` |
| O-23 day editor, superset | 88:1052 | yes | `o23b-day`, `o23b-superset-light-en` |
| O-23 prescription | 88:1179 | yes | `o23c-prescription` |
| O-23 empty | 112:1233 | yes | `o23-empty` |
| O-23 error | 112:1250 | yes | `o23-error` |
| O-24 offers | 73:724 | yes | `o24-offers`, `o24-offers-bottom-light-en` |
| O-24 review | 74:646 | yes | `o24a-review`, `o24a-send-light-en` |
| O-24 choose member | 112:1267 | **no** | `o24-choose-member`, `o24-choose-template` |
| O-24 withdraw confirm | 112:1284 | **no** | `o24-withdraw` |
| O-24 send failed | 112:1301 | **no** | `o24-send-failed-light-en` |
| O-24 empty | 112:1318 | **no** | `o24-empty` |
| O23-4 create template | decision: 74:611 | yes | `o23-create` |
| O23-6 archive confirm | **open**: 74:611 for the button; the sheet rests on 112:1284 | 112:1284 **no** | `o23-archive-confirm-light-en` |
| O23-7 reorder | decision: 73:690, controls as below | yes | `o23-actions` |
| O24-4 sent | decision: 74:646 | yes | `o24-sent-light-en` |

The O-23 empty and error frames match the app in content and actions. The differences: the app centres the state panel with an icon where the frames use a card; the error sentence is the app's per-cause message ("Something went wrong on our side", or the offline one) where the frame says "Check your connection"; the error's "Try again" sits under the message, not at the foot.

#### Decisions for states with no frame of their own (OW-1 `figma-gaps.md` rows)
These record which existing frame covers each; all were decided after the screens were built.
- **O23-4 create:** the create screen is the 74:611 editor with no version line, empty fields, one untitled day and "Save template" instead of "Save version N".
- **O23-6 archive confirm (open until 112:1284 is exported):** 74:611 draws "Archive template"; the step after it is the same bottom-sheet confirmation used for withdraw. The sheet says accepted copies stay and waiting offers can still be accepted.
- **O23-7 reorder:** 73:690 is the list; reordering is "Move up" and "Move down" in a row's sheet, the same buttons the personal programme editor uses in place of dragging.
- **O24-4 sent:** 74:646 after sending: the preview gives way to "Offer sent to <member>." with the frame's "Back to offers" button.

#### Where 88:1179 and 88:1052 show more than the app
- **88:1179 shows steppers, RPE and progression.** The app has numeric fields and neither RPE nor progression. PRD 16.2 asks for the same prescription fields as personal plans; `prescriptionSchema` (packages/domain `models.ts`), used by both, holds no RPE and no progression, so the template payload cannot carry them. The sheet is the personal editor's, reused. The frame should be corrected; that was not possible (the Figma limit).
- **88:1052 shows superset grouping and drag handles.** Grouping is in the app: "Superset with next" appears when a day has a following exercise (`o23b-superset-light-en.png`). Drag handles are not: order is changed with "Move up" and "Move down", as in personal programmes.
- The frames were not matched pixel for pixel. Known differences: a template's edit, offer, move and archive actions open in a sheet from its row (no frame draws them, or restore); an archived template is a card with a restore button; the editor's title reads "Programme templates" where `74:611` shows the template name; the new-offer screen's title reads "Offer a programme" with "Offer {name}" under it where `74:646` titles it "Offer {name}"; the version picker is a radio list, not a drop-down; the editor lists the days with a description and staff note instead of one day drop-down; the choose-member frame shows eligibility under each name (the app shows it after selection); the captures show no bottom tab bar; the withdraw and error frames place their buttons differently; O-24's "Review pending offer" button is not there (each pending card has Withdraw instead); the hub's second button is "Programme offers" where the frame has "Offer Strength block"; hub rows show day and exercise counts, not weeks and day names; "New offer" sits under the whole offer list, so it is off screen until scrolled. Sample data differs.

### How the captures were made
The owner's attached phone (OnePlus CPH2381, `f24d6dbc`, 1080 x 2412), under `/private/tmp/fitlog-phone.lock`, app id `com.fitlog.app.journeys` only. No phone setting was changed: dark and light were chosen in the app's Appearance screen, Hindi in the test account's profile, and 200% text is a separate build (`--font-scale 2`, sha256 `d552c95415513971d777316a6d3718f2d6678efa59dc1a9f8865c09723f0e554`; hub, offers and the action sheet, in Hindi). 58 captures, named by frame, theme and language (12 added on attempt 2, same APK: the empty states from a gym seeded with `EMPTY=1`, the O-23 error by revoking the template list on my replay, the failed send by stopping my replay's API gateway, then sent again once it was back). APK: `node scripts/journeys/build-apk.mjs` at `2b617989` (release, sha256 `e576ce2081cc6c183d47a566732e3c6c7c75ad7ef4880f7e1ab969c82bd5904d`), pointed by `adb reverse` at my own disposable replay on 644xx, seeded by `seed.mjs` with made-up people, driven by `drive.sh` and `ui.mjs`. The status bar is cropped from every capture. The error state was produced by revoking the offer read on that replay only, then granting it back. In a last pass, on a fresh seed, the owner saved Strength block as v3, moved it down, archived and restored it, sent an offer to Meera and withdrew Kabir's, all from the app against the real server; each succeeded (`o23a-saved-light-en.png`, `o24-offers-bottom-light-en.png` show two of the states; the others were read from the screen text, not captured).

**An emulator was used at first and is not counted.** I captured on a read-only `fitlog-test` emulator while the phone was locked by G19.app; the owner's standing rule is the attached phone only, so the emulator was stopped and every capture from it was deleted. Two defects seen there were fixed and are pinned by tests: stacked 96 dp buttons that pushed "Create template" off the hub (`7bcd06d3`), and white text on lime on the offer screens in dark (`d31fef98`, pinned by AC26). `2b617989` removes "keep current programme" wording when there is no current programme.

## Acceptance evidence
| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| AC26 | jest screen tests; release build on the phone, 23 Dec 2026 | pass for the UI slice | `ac26.test.tsx`, `captures/n06*` | no: the row's last prover is G23 |
| AC13 | jest and phone, 23 Dec 2026 | programme flows only | `programme-screens.test.tsx`, captures | no: the row's last prover is a later goal |

## Gates
| Gate | Command | Result |
|------|---------|--------|
| Full check | `pnpm check` at `2b617989` | exit 0: mobile 313 suites, 5636 tests passed (statements 90.1, branches 86.52, functions 84.73, lines 91.44); domain 334 passed |
| Format of the evidence commits | `node scripts/quality/touched-format.mjs` after the last commit | exit 0: 46 touched files match Prettier |
| Native export | `expo export --platform ios --platform android` at `2b617989` | exit 0 |
| Backend tests | `pnpm backend:test` | **not run, though the run-goal skill triggers it** (`src/data/gym-offers-api.ts` is new): it targets the shared 55321 stack, which this run may not touch. The integrator or CI must run it. No SQL or function changed |
| Security pre-checks | P1, P2, P3, P3b, P4, P5 | as the corrected procedure expects (P1 and P3 find nothing) |

**Order of work.** Red output was recorded for the calls follow-ups (`red-01-followups.txt`), the review fixes (`red-02-review.txt`, 25 failing) and the card ink (4 of 4 AC26 accept axes failing before `d31fef98`). The API, draft, route and list tests were run red while working but their output was not kept. The main screen tests and screens landed in one commit (`9af79096`), so git history does not show test-first order for them.

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| G21.api | staff command envelope with command-id replay; staff read status and times only; member accept gives one owned copy and never replaces the current programme | used as documented. On the phone against a real replay: the staff reads, member accept and decline, and the save, move, archive, restore, send and withdraw commands. Status-only staff reads and replay were not re-proved against the database |
| G18.app | member gym card reads only `my_gym_card_v1` | yes; the new "Programme offers" row is static and its one-call test still passes |

Existing tests changed, all additive: screen harness (`dismissTo`, navigation, member data), `more-entries.test.ts` (the new More entry), `route-permissions.test.ts` (four pin rows), `calls-screen.test.tsx` and `my-gym-card.test.tsx` (new cases).

## Mutation checks
24 of 24 guard mutations caught at `9f9dde6a`; each line names the guard broken and the test that failed: `docs/evidence/G21.app/mutation-checks.txt`. The first run of the extended list missed one (stale command ids after a success), which had no test that could fail; `9f9dde6a` adds it. The later `2b617989` wording guard was seen failing before its fix (`ac26.test.tsx`, "no current programme").

## Review findings left open
security-reviewer, code-reviewer and tdd-guide (sonnet) ran at `cdf821a4`. A second code-reviewer pass over `cdf821a4..9f9dde6a` (apps only) found nothing critical, high or medium; security-reviewer and tdd-guide did not see the later commits (ink colour, hub layout, wording, tests), and `2b617989` had no review. All three found the same critical defect (the template list asked for `p_archived: 'all'`, which the server refuses), fixed in `10f55cb7` with their other high and medium findings. 
- low · `features/gym/offers/OfferPreview.tsx` · the `not_linked` and `gym_offboarded` refusals and a decline that loses to an accept have no screen test of their own · same reload branch as the tested `offer_withdrawn`.

- low · `features/gym/programmes/TemplateForm.tsx` · "Save version N+1" stays enabled right after a save with nothing changed · what the server does with an unchanged save was not checked.

## Left undone, and why
- No captures of the exercise picker (O23-8), loading and offline (O23-9), front desk (O23-10, O24-9) or "no eligible members" (O24-8); the verdict did not name them. The front desk refusals are covered by screen and route tests.
- Box 3: the four O-24 state frames are not exported or compared (Figma plan limit, above).
- TalkBack: not run (owner decision). Reduce Motion was not switched on the phone (no setting changes); the screens use the kit's sheets and buttons, which honour it.
- Hindi strings for these screens are written by an agent and unreviewed.

## Found for other goals
- G18.app screens (`GymCardScreen.tsx`, `GymPermissionsScreen.tsx`, `join/JoinGymFlow.tsx`) put default-ink text on `Card tone="accent"`, the same pattern that was unreadable in dark on the offer screens.
- G21.api: `gym_programme_command_v1` has no owner binding; only the client's `assertSignedIn` stops a command sent after an account switch.
- G21.api: no cooldown on re-sending an offer after a decline, and no cap on pending offers.
- The member's programme detail screen (lane S4) does not show that a programme came from a gym offer.
- Figma: the connected account is on the Starter plan with a View seat, though it is noted as Professional. This will block any later goal that needs frames.

## Requests for other lanes' files
Overlap with `main` at `9be48a9f` (G19.app merged after this branch was cut; not rebased): `features/gym/GymCardScreen.tsx`, `features/gym/__tests__/my-gym-card.test.tsx`, `shell/routes.ts`, `shell/__tests__/route-permissions.test.ts`. The integrator should expect to resolve them.

These are in the diff because the screens cannot work without them; the lanes should know:
- `apps/mobile/src/lib/i18n/gym-programme-copy.ts` (new) and one import in `gym-owner-copy.ts` (S4).
- `apps/mobile/src/shell/routes.ts` (four staff routes, one member route) and the shell route tests.
- `DayEditor`, `PrescriptionSheet`, `programme-model`, `prescription-line` and `use-leave-guard` from S4 are imported, not changed.

## Decisions forced (for the tracker decision log)
- Offer dates are shown in the viewer's zone for members (`profile.timezone`) and the gym's zone for staff.
- Reordering aims at the shown neighbour's server position, since the server counts archived templates.
- A member reaches offers from their gym card ("Programme offers").

## Traps hit
- Sibling agents share one scratchpad: another worktree's `pnpm check` overwrote my `check.log`. The counts above come from a log whose every path is this worktree.
- OnePlus refuses `pm clear` over adb: switch accounts by uninstalling the journeys app.
- `sips` did not crop on this Mac; `drive.sh` crops with Pillow.
- Stopping the replay's REST container leaves the screen loading; revoking one function gives a real error state.
- `GID` is a special zsh variable: assigning a UUID to it fails with "bad math expression".
- The release build tries to upload Sentry source maps; `SENTRY_DISABLE_AUTO_UPLOAD=true` stops it.
- `expo prebuild` rewrites `apps/mobile/package.json`; restore it after a local build.
- A fake that ignores an argument hid a route the server refuses; the fake now validates `p_archived`.
