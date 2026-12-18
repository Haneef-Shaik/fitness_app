# Handoff — SC-5.staff · Gym staff skip member onboarding        attempt 1 · plan/sc-5-staff · see `git log -1`

**Outcome claimed.** A gym owner, manager or front-desk account that is linked to no register row skips the member's own setup (units, experience, schedule, goal, body) and starts in its gym workspace, from a normal start and from a cold-start link; the notices, date of birth and under-18 refusal, the resume point, and the setup of new members and of accounts that are also members are unchanged. App-only: no SQL, no migration, no server write.

**Read this first: what "no member profile" means.** On the database a staff role cannot exist for an account with no profile row (`gym_roles.user_id` references `profiles(id)`; `private.gym_role_of` needs `profiles.status = 'active'`; `gym_staff_claim` needs `member_active()`). `docs/evidence/SC-5.staff/premise-no-role-without-profile.txt` shows the replay refusing the insert (foreign key `gym_roles_user_id_fkey`) and the seeded staff sitting at `setup_step = 'units'`. So the account the card describes has always passed `eligibility` (notices, date of birth, age); what it has not done is the personal setup after activation, which is what G17.app's `onboard.sh` walked ("six steps, Open Today"). I implemented that reading: eligibility is never skipped, only the setup steps. Because no migration is needed, there is no SQL, no `backend:lint` or replay mutation-check run, and the privacy override was not needed (nothing here reads or writes member health data; the security review confirms it).

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| A signed-in account whose only role is gym staff, with no member profile, lands on the gym workspace from a normal start and from a deep link, with no member onboarding step shown (screen and route tests, mutation-checked) | yes | Gate: `staff-skip-gate.test.tsx` ("a staff-only account at the units/experience/schedule/goal/body step opens the app, with no setup step shown", no server write). Rule: `staff-skip.test.ts`. Normal start: `staff-start.test.tsx` (real `src/app/index` inside the real shell gate: one gym opens its Today, several open the switcher, an ordinary account opens Today) and `start-target.test.ts`. Link, in jest: `staff-start.test.tsx` "opens the linked gym screen for staff that skipped the member setup" (the in-app route only; it is not device proof of a nested cold link, see the next sentence). Link, on the phone: a cold-start link lands on the gym workspace with no setup step (J2); the same link to the running app opens the named screen (J2, J4). Mutation checks M1 to M16 in `docs/evidence/SC-5.staff/mutation-checks*.txt`. Phone: `journey-run.txt` J1, J2 (14 PASS). |
| A new member, and an account that is both staff and member without a profile, still get member onboarding; the under-18 refusal and the resume-after-kill behaviour are unchanged (tests) | yes | `staff-skip-gate.test.tsx`: "a new member", "an account that is both staff and member (linked to a register row) still gets setup", "a linked member with no staff role gets setup", "staff with no profile yet ... still see [the notices and date of birth]" (eligibility, no roles read), "resume after a kill is the server step", disabled and deletion_pending still refused. The existing `onboarding-gate.test.tsx`, `offline-cold-start.test.tsx`, `eligibility-screen.test.tsx` and `setup-steps.test.tsx` pass unchanged (full auth folder 23+ suites green). Phone control: J5, a new member is shown "Units and time, Step 2 of 6". The under-18 refusal itself is in `eligibility-screen.test.tsx`; this diff does not touch `EligibilityScreen`, and a gym staff account cannot be at that step. |
| The staff journey passes on an Android release build in English and Hindi, evidence in `docs/evidence/SC-5.staff/` | yes | `journey-run.txt`: 14 PASS 0 FAIL, owner's phone OnePlus CPH2381, Android 14, release APK sha256 `252c05086ff2c7dbd008092a57c733b0aa7ea42179421b758e32ac49270002b0`, built from `bd4ee080` (app code unchanged after it), one run, sample size 1 run of 5 journeys (2 accounts, English and Hindi). Captures in `captures/`, each opened and checked (gym Today with staff tabs, Hindi gym Today, new member setup). |

## Acceptance evidence
`status.mjs show SC-5.staff` lists no ledger rows for this goal, so none was written. Evidence for the verifier and G23: the phone run above and the tests.

## Gates
| Gate | Command | Result |
|------|---------|--------|
| Everything | `pnpm check` (coverage ratchet, touched-format, typecheck, lint, tests, plan build) | exit 0: 237 suites, 4478 tests passed; formatting verified (14 touched files); coverage ratchet verified, no threshold changed; `plan.json and board.html match GOALS.md` |
| Auth and shell tests | `npx jest src/features/auth src/shell` in apps/mobile | 42 suites, 858 tests passed |
| Native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | `Exported: .expo/export-native`, exit 0 |
| Backend | not run: nothing under `supabase/`, `packages/domain/`, `scripts/backend/` or `src/data/` changed (git diff names none) | n/a |
| Device | `docs/evidence/SC-5.staff/tools/run-on-phone.sh` | 14 PASS 0 FAIL (above) |

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| G17.app handoff | "a staff account has no member profile, and a deep link does not skip it"; onboarding is six steps then "Open Today" | Held, with the correction above: the profile exists, the setup after activation is what it lacks. Reproduced on the replay (seeded staff at `units`). |
| G16.app / MS-2 | A cold-start link names a nested route; on a device the router first reports the bare `/gym/<id>` path, which `gym-entry.ts` sends to the gym's Today | Held and seen on the phone: a cold link to `/gym/<id>/reconcile` lands on the gym Today; the same link to the running app opens Needs attention (`en-3`). That a cold link to a deeper gym screen lands on the gym's Today on a device is already recorded as a medium finding left open in `docs/plan/runs/G16.app/handoff.md` (line 44, `gym-entry.ts`), so it is not new here. I did not run a control (a staff account with finished setup) on the phone, so the claim that the behaviour is the same for every staff account rests on that earlier finding and on the code, not on a control run of mine. |
| SC-5 / SC-5-fix1 | The gate decides from the server; a network failure opens the app only on a device that admitted the account | Held; the new staff start is read only after a network failure on an admitted device (tests "never skips setup for a device that never admitted the account"). |

## Mutation checks
Full output: `docs/evidence/SC-5.staff/mutation-checks.txt`, `-2.txt`, `-3.txt` (the first file's M5 line says "pattern missing" because Prettier had reflowed the line; `-2` redoes it and it fails as it should). Each guard, how it was broken, the test that failed:
- linked-row condition dropped (M1) → "an account that is both staff and member ... still gets setup", `staffSkipsSetup` linked cases (3 failed).
- eligibility counted as a setup step (M2) → "does not skip the eligibility step", "staff with no profile yet ... still see them" (5).
- failed roles read skips (M3, M4) → "a failed read cannot tell", "a read that throws before it returns a promise", "roles that could not be read" (3, 2).
- gate ignores the skip (M5) → the five "staff-only account at the %s step" tests (6).
- offline start not remembered (M6), skip not admitted (M7), marker survives clear (M11), roles read failure takes admission back (M12), marker read unguarded (M14): one named test each.
- start ignores staff (M8), first gym guessed with several (M9), start does not wait (M10), gym id not lower-cased (M16): named tests in `start-target.test.ts` and `staff-start.test.tsx`.
- retired role counts as staff (M15) → "a retired or unknown role value never counts as staff".
- roles wait 3,000,000 ms (M13) → "then the member setup if they never arrive" (after the reviewer showed the first test followed the constant; now a literal 3.5 s).

## Review findings left open
- medium · `OnboardingGate.tsx` · every account at a personal setup step pays a gym-roles read (two small queries, up to 3 s, repeated after each saved step) before the step renders; a slow phone could show "Checking your account" a little longer. Left: running it beside the snapshot read changes the gate's failure handling; the cost is bounded and answers "member setup" on a miss. Candidate for a later tidy.
- low · a role in a closed gym still counts as staff (`gym.close` does not revoke roles): the account skips setup and starts in a gym the route gate then refuses, ending on personal Today. Left: the shell has the same view of roles; not a privilege path.
- low · a skipped account is written as device-admitted while its server `setup_step` is still `units`; if the role is revoked while the phone is offline, a cold start opens from the cache until the next online start corrects it (the staff marker and admission are removed then). Accepted, documented.
- low · a role revoked while the app is open does not re-run the gate until the next start. The gym routes fail closed meanwhile.
- low (fixed) · two evidence-tool findings: `drive.mjs` mail commands removed; `replay.mjs` usage text. Left: `build-apk.sh` ends with `git checkout -- apps/mobile/package.json` (the same line the SC-5 script has).
- Reviews: code-reviewer (no critical or high; one medium fixed, the unreadable-roles-read tri-state), security-reviewer (no critical, high or medium; privacy override not needed, no SQL), tdd-guide (no high; two mediums fixed with new tests, lows fixed). It also noted the first commit carried code and tests together; the order of red then green is not in the history, so the mutation record stands in for it.

## Left undone, and why
- Offline cold start of a skipped account lands on personal Today when the gym roles cannot be read (the shell has no cached roles): jest only. Not asked for by the card.
- No way for a skipped staff account to finish the member setup later (for example "set up my own training"): not in the card. It still reaches personal Today and Settings through the workspace switcher.
- Staff invitation claim: the app has no claim screen yet (`gym_staff_claim_v1` is unused in the app), so an invitee still does the setup before holding a role.
- The "both staff and member" account was not run on the phone (jest only); the phone control is a new member.

## Found for other goals
- G23 (needs this goal): a skipped staff account's personal workspace is reachable through Workspaces; if G23 wants a "set up my own training" entry it should call the existing setup steps, not write `setup_step`.
- A cold-start link to a gym screen on a phone always lands on the gym Today (G16.app entry rule). If a link to a specific screen should survive a cold start, that is a shell-lane change in `gym-entry.ts`.
- `docs/evidence/G17.app/onboard.sh` and the G17.app handoff row "a staff account has no member profile" describe the old behaviour.

## Requests for other lanes' files
None. `src/app/index.tsx` (one line) and `src/features/auth/` are the card's own files; `src/shell/` got two new files and no edit of an existing one. `member-store.ts` (840 lines) and `MemberProvider.tsx` are untouched.

## Decisions forced (for the tracker decision log)
- D19 applied as "skip the personal setup, never the eligibility step", because a staff role cannot exist without an activated profile. An owner who meant "also skip the notices" would need a different server design (a staff account with no profile is refused by the database).
- A staff-only account is: an active staff role in at least one gym and no linked register row in any gym. Linked anywhere counts as a member.
- A roles read that cannot be answered shows the member setup and changes nothing the device remembers.

## Traps hit
- The shared phone refuses `pm clear` to the shell: each account starts from an uninstall and install of the own-id build. The password manager's "Save password?" overlay and another agent's app can take the focus; the journey dismisses it with its "Not now" button, never BACK (BACK on the first screen leaves the app).
- Another agent's driver writes `/sdcard/ui.xml`; mine uses `ui-sc5s.xml`.
- The replay stack disappeared once between runs (containers gone); I recreated and reseeded it. The baked publishable key is the CLI's fixed local one, so the APK still worked.
- `journey.sh` retypes a login form up to three times when the server answers "do not match" (a lost typed character). The counted run `journey-run.txt` has no `retry:` line, so it needed none.
- A killed run leaked the phone lock once (mine, owner file present); I released it by hand after checking the owner file.
- The phone's host load rule: runs started at load 2.4 to 7.9; the emulator I first started crashed under load and was gone before the owner said to use the phone only.
