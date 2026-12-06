# SC-5 mutation checks

Each row: one guard was broken in the product code (the file restored afterwards), the named suite was run, and it failed. Produced by `mutate.py` in this folder (`python3 mutate.py [name ...]`, run from the repository root of the worktree with the paths as written). Failing test names are the first three Jest reported. `app-mounted-without-gate` in the script is an invalid mutation (it leaves unbalanced JSX, so the suite did not run); it was redone by hand and is row 1 of the second table.

## Batch 1 (before the reviews)

| Mutation | Result | Failing tests |
| --- | --- | --- |
| flag-gate-removed | Tests:       2 failed, 10 passed, 12 total | offers manual entry only while the flag is off, however complete the answers are; uses the flag constant when no flag is passed |
| estimate-constant-inferred | Tests:       1 failed, 11 passed, 12 total | never infers the equation constant: without the member choice it asks for it |
| adult-cutoff-17 | Tests:       3 failed, 15 passed, 18 total | computes the cutoff as the same calendar day eighteen years earlier; allows exactly eighteen today and refuses one day short; uses the member zone: the same instant is a different local day on each side of the date line |
| age-uses-utc-not-member-zone | Tests:       1 failed, 17 passed, 18 total | uses the member zone: the same instant is a different local day on each side of the date line |
| under18-local-refusal-removed | Tests:       2 failed, 11 passed, 13 total | refuses an under-18 date with a clear message, calls the server for nothing and forgets the draft; the refusal offers sign out and nothing that continues |
| draft-not-cleared-on-refusal | Tests:       2 failed, 11 passed, 13 total | refuses an under-18 date with a clear message, calls the server for nothing and forgets the draft; refuses when the server says under 18, even if the device clock thought otherwise |
| stale-notice-acceptance-counts | Tests:       1 failed, 12 passed, 13 total | does not count an acceptance of notice versions that are no longer current |
| gate-ignores-resume-step | Tests:       12 failed, 3 passed, 15 total | an account with no profile goes to the notices and date of birth; an activated account whose server step is units opens that step, not the app; an activated account whose server step is experience opens that step, not the app |
| offline-admission-always | Tests:       1 failed, 14 passed, 15 total | a device that has never admitted it shows an error with Try again, never the app |
| first-run-not-begun-after-body | Tests:       1 failed, 14 passed, 15 total | finishing the body step starts the first-run offers on this device, and then opens the app |
| raw-server-text-shown | Tests:       1 failed, 16 passed, 17 total | never shows a server message as it came: an unknown failure is the generic line |
| fake-issuer-url-unchecked | Tests:       1 failed, 8 passed, 9 total | the local fake source accepts only a plain local http URL |
| body-skip-sends-answers | Tests:       1 failed, 14 passed, 15 total | Skip saves no answers, so the server marks the step done |
| required-step-can-skip | Tests:       1 failed, 14 passed, 15 total | experience needs a choice, then saves it |
| estimate-saved-as-manual-method | Tests:       1 failed, 14 passed, 15 total | shows a labelled estimate once the member picks the constant and gives a weight, and saves it as an estimate |
| flag-ignored-in-screen | Tests:       1 failed, 14 passed, 15 total | shows manual entry only: no estimate, no equation choice, no weight field |
| recovery-event-ignored | Tests:       1 failed, 3 passed, 4 total | a reset link (PASSWORD_RECOVERY) shows A-05b first, and the new password then continues to the gate |
| app-mounted-without-gate (OnboardingGate wrapper replaced by a fragment, by hand) | Tests:       2 failed, 2 passed, 4 total | a session goes through the onboarding gate before anything else; a reset link (PASSWORD_RECOVERY) shows A-05b first, and the new password then continues to the gate |

## Batch 2 (guards added after the code, test and device findings)

| Mutation | Result | Failing tests |
| --- | --- | --- |
| network-gate-removed | Tests:       3 failed, 18 passed, 21 total | a refused read (42501) is a server answer: the error panel, never the cached app, even on an admitted device; a revoked session (401) is a server answer: the error panel, never the cached app, even on an admitted device; a reply the app cannot parse is a server answer: the error panel, never the cached app, even on an admitted device |
| admission-not-taken-back | Tests:       1 failed, 20 passed, 21 total | the device admission is written only at home, and any other server answer takes it back |
| admitted-written-at-any-step | Tests:       1 failed, 20 passed, 21 total | the device admission is written only at home, and any other server answer takes it back |
| cached-profile-not-admission | Tests:       1 failed, 3 passed, 4 total | admits an account set up before the gate existed: its member cache holds the profile |
| network-means-any-text | Tests:       1 failed, 19 passed, 20 total | a network failure is only a failure to reach the server, never an answer from it |
| stale-notices-not-mapped | Tests:       1 failed, 19 passed, 20 total | newer notices published while the form was open: says so, reloads them and asks for the acceptance again |
| unreadable-draft-blocks-form | Tests:       1 failed, 19 passed, 20 total | an unreadable draft is an empty draft: the form can still be filled and submitted |
| refusal-needs-draft-clear | Tests:       1 failed, 19 passed, 20 total | the under-18 refusal still shows when the draft cannot be forgotten |
| zone-hardcoded-utc | Tests:       1 failed, 19 passed, 20 total | sends the device time zone to the server, because the server judges the 18th birthday in it |
| keychain-backup-allowed | Tests:       1 failed, 1 total | keeps values in the keychain or keystore for this device only, so a backup never carries a date of birth |
| fake-url-lan-allowed | Tests:       1 failed, 8 passed, 9 total | the local fake source accepts only a plain local http URL |
| first-run-offers-not-wrapped | Tests:       1 failed, 3 passed, 4 total | a first-run marker puts the target offer in front of the app |
| raw-load-error-shown | Tests:       1 failed, 3 passed, 4 total | a profile that cannot be loaded shows fixed copy, never the server or database message |
| edit-keeps-target-id | Tests:       1 failed, 18 passed, 19 total | a changed form after a failed save is a new command with its own ids, not a replay of the old one |
| push-before-navigator | Tests:       1 failed, 18 passed, 19 total | holds the new-plan push until the root navigator is mounted, then sends it once |
| plan-route-wrong | Tests:       2 failed, 17 passed, 19 total | says plainly that ready-made starters are not in this version, and Build my own opens a new plan once; holds the new-plan push until the root navigator is mounted, then sends it once |
| done-label-template | Tests:       1 failed, 18 passed, 19 total | never exposes the unfilled {name} template to a screen reader (seen on the device) |
| recovery-has-no-exit | Tests:       1 failed, 3 passed, 4 total | can be left without a new password, and that signs out instead of opening the app |
| flag-truthy-string | Tests:       3 failed, 14 passed, 17 total | reads the build flag "0" as false: only the exact value 1 turns estimates on; reads the build flag "true" as false: only the exact value 1 turns estimates on; reads the build flag "yes" as false: only the exact value 1 turns estimates on |

One mutation survived its first suite: `cached-profile-not-admission` passed `onboarding-gate.test.tsx`, because that suite replaces `deviceAdmits` with a fake. A test of the real function (`session-actions.test.ts`) was added and the mutation then failed it (last row).
