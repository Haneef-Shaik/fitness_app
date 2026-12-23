# Handoff — G22.app · Challenge, leaderboard and referral screens        attempt 1 · plan/g22-app · code at `c95f2843` (from main `9be48a9f`)

**Outcome claimed.** A linked member sees the gym's challenge, their standing and their private weekly streak, shares a card with or without the gym's name, and refers a friend; staff set up challenges and record and correct referrals. No contract or migration change.

**Screens.** `/gym/[gymId]/challenge` (N-07), `/refer` (N-08), `/challenges` (O-18, owner and manager), `/referrals` (all staff record; owner and manager also list and correct). Reached from two rows on the gym card and two entries in More.

## Done when

All test paths are under `apps/mobile/src/`. `<T>` is `features/gym/challenges/__tests__`.

| Box | Met | Evidence |
|---|---|---|
| Standings and referral screens work in English and Hindi and both themes, with masked names (tests) | yes (component tests; no device) | `<T>/member-challenge.test.tsx` "N-07 in en/hi ... dark/light theme ... shows my standing, the podium and the board with masked names only" (also asserts the account's full name is nowhere), "N-07 podium draws only You in the accent", "an owner who is also a member sees no ids or visit times". `<T>/staff-challenges.test.tsx` "O-18 in en/hi ... lists challenges and shows standings with masked names". `<T>/referrals.test.tsx` "N-08 in en/hi ... shows my code and counts, and no other person", "staff referrals in en/hi draws the record form, the list and the correction sheet (dark/light)". `npx jest src/features/gym src/shell src/lib/i18n`: 90 suites, 1965 tests pass |
| Share cards show the gym name, and no name when the member opts out (test) | yes (component tests; no device) | `<T>/share-card.test.tsx`: "carries the gym name by default (en, hi)", "leaves the gym name out when the member opts out (dark, light)", "drops the gym's colour with its name", "carries no member name unless the member chooses it, and only the masked one", "leaves the gym name off a streak card too", "is gone once the member has left the challenge". The assertions decode what was written for sharing, not the switch state |

"No name when the member opts out" can be read three ways; all three are covered: the gym-name switch (on by default), the member-name switch (off by default) and leaving the challenge.

## Acceptance evidence

| Ledger row | Run | Result | Evidence | Row written here? |
|---|---|---|---|---|
| AC25 | jest, 23 December 2026 | app half passes: only opted-in members see rows; names are the server's masked ones | tests above | no (G23 is the last prover) |

## Gates

| Gate | Command | Result |
|---|---|---|
| Full check | `pnpm check` | exit 0: 329 suites, 5958 tests; mobile coverage statements 90.51, branches 86.91, functions 85.26, lines 91.93; plan files match |
| Native export | `expo export` for iOS and Android | exit 0 |
| CI scripts | `node --test scripts/ci/*.test.mjs` | 131 pass, 0 fail |
| `pnpm backend:test` | not run | It targets the shared 55321 stack. `apps/mobile/src/data/` gained one client file and no server code changed. For the integrator |

## Inherited and used

| From | Claim | Held? |
|---|---|---|
| G22.api | Eight routes in contract 0.19.0; answers carry masked names and no phone or health field | yes; answers are parsed with the domain schemas, which are strict. Checked against the SQL, not against a running server |
| G22.api | Front desk may record a referral but not read or correct referrals or set up challenges | yes, in the SQL; the routes follow it |
| G17.app | `useLoad`, `commandErrorKey`, `listMembers` | yes |

## Test order

`8c2cdb0b` holds the tests before any screen: 8 suites fail (`docs/evidence/G22.app/red-01-screens.txt`). The four screen suites failed only with "Cannot find module", so individual assertions rest on the mutation checks. Cases added for review findings arrived with their fixes (`1c11e61d`, `c95f2843`).

## Mutation checks

32 of 32 caught: `docs/evidence/G22.app/mutation-checks.txt` (`python3 docs/evidence/G22.app/mutate.py`, which restores each file). Each entry names the failing test. Guards: both share-card switches and their defaults, picture clean-up and timing, leave and opt-in gating, leave confirmation, command-id reuse, stale-screen reload, referral-id reuse, void confirmation, alias and code validation, end-exclusive dates both ways, gym timezone, target bound, front-desk list gate, four route scopes, card rows offline, large-text layout, podium accent, gym colour, Devanagari cut, singular wording, closed-challenge reload.

## Review findings left open

Reviewers: code-reviewer, security-reviewer, tdd-guide (sonnet). No critical or high. The mediums are fixed in `1c11e61d` and `c95f2843`, except the first row, which is partly fixed.

| Severity | Where (`apps/mobile/src/features/gym/`) | Finding | Why left |
|---|---|---|---|
| Medium, partly fixed | `challenges/use-command.ts` | After a lost answer with no retry, the screen keeps the old state. Concretely: after a leave whose answer is lost, the board and Share stay until the member retries or reopens the screen | A retry sends the same id, and a refusal that shows the screen is behind (already in, not in, closed, frozen, voided, exists) reads it again. Reading again on every connection failure would fail too while offline |
| Low | `challenges/StreakCard.tsx` | The streak card offers the account's first name and initial, not the challenge nickname | Off by default and the switch says which name will show; the streak has no nickname of its own |
| Low | `challenges/share-card.ts` | The picture is deleted when `shareAsync` returns; on Android some apps may read it later (the account export does the same) | Needs a phone and a chat app to prove either way |
| Low | `challenges/share-card.ts` | If the app is killed while sharing, the picture stays in the app cache until the next share | Holds only what the member chose to put on it |
| Low | `challenges/Podium.tsx` | A screen reader meets second place before first | Each step is labelled with its rank |
| Low | `challenges/JoinSheet.tsx` | The notice version is the placeholder `development-notice:v1` | Same as gym join until counsel approves wording |

## Left undone, and why

- No phone or emulator run, as instructed. Not proven on a device: the PNG export (the tests stand in for `toDataURL`), custom and Devanagari fonts inside the SVG, the share sheet, and layout at large text.
- No Figma frame was read for N-07, N-08 or O-18 (no Figma tool in this session). Built from `docs/22-UI-MOMENTUM.md` §3.2: podium with only You in the accent, "to finish".
- The gym card shows entry rows, not the streak or rank figures of docs/22 N-01: the card reads nothing extra (NF-04).
- Hindi is unreviewed (OW-13).

## Beyond the two boxes

The private weekly streak (PRD §17, AC39: freeze, hide, share) is a card on N-07. The card's PRD line includes it, no other goal names a streak screen, and the G22.api routes would otherwise be unused.

## Found for other goals

- G23 or QA: share a card to WhatsApp on a release build of Android and iOS, in English and Hindi.

## Requests for other lanes' files

None.

## Shared files edited, and the G21.app merge

`GymCardScreen.tsx` (one component), `shell/routes.ts` (four rules), `more-entries.ts` (two entries), `lib/i18n/en.ts` and `hi.ts` (one import each), and four existing tests.

A trial merge with `plan/g21-app` (`2488484c`) conflicts only in `more-entries.test.ts` and `route-permissions.test.ts`. Keep both sides: the More order is `plans, programmes, ..., reconcile, challenges, referrals`.

## Decisions forced (for the tracker decision log)

1. Recording a referral uses the route action `member.edit` (all staff roles); the list and corrections show only with `challenge.setup` (owner and manager). No new staff action.
2. Share cards: gym name on by default, member name off by default, both switchable in the preview.
3. The private streak lives on the member challenge screen.
4. The join notice now says the gym can tell whose nickname it is.

## Traps hit

- The scratchpad is shared between concurrent agents: another run overwrote a `check.log` there. Use a goal-named subfolder.
- In zsh a shell variable named `path` replaces `PATH`.

Also fixed after the reviews (found in a last pass, not by the reviewers): at a count of one the share card and the streak card said "visit days" and "weeks"; `challenge_closed` left Join on screen.
