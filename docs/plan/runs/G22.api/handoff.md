# Handoff — G22.api · Optional challenges, independent streaks and referrals        attempt 1 · plan/g22-api · rebased onto main `b607f27a`, code at `617882e0`

**Outcome claimed.** Gym challenges are opt-in, the private weekly streak works without any challenge, referrals are attributed once and judged at the time they were made, and contract 0.19.0 publishes the routes.

**Order of work.** `ee3069b3` holds the four server suites, the domain test, three fixture files and the replay runner before any migration; on a replay of main all 42 server checks fail and the domain test fails (`docs/evidence/G22.api/red.txt`, `red-domain.txt`). Then the migrations (`471833d7`) and the domain module (`9cd090bd`). Later assertions came after or with the code: the SQL name-rule check (`9cd090bd`), `8cc3f2ce` (six untested refusals) and the review fixes (`b00b3468`, `a3c99bbe`). Their red run is `red-review-fixes.txt`: the current suites against the pre-review migrations of `bb194606`.

**Rebase (after the PASS verdict).** Hashes above are the rebased ones. The migrations are now `20261227100000` and `20261227100100` (the red-run and mutation files predate the rename; no SQL logic changed, only the registry reason text for `gym_member_commands`, so the mutation pass was not run again). `verify-account.mjs` expects 51 actor references. The 0.19.0 snapshot and `database.types.ts` were regenerated on top of 0.18.0.

**One assertion of the first red run was reversed.** It read "a day whose counting visit came before the opt-in earns nothing even with a later scan" (count 1). It now reads "a date counts once however many visits it has" (count 2), so `red.txt` names a title that no longer exists. PRD §17 defines a challenge-counted visit as participation-eligible, inside the period and after the opt-in, one per date; the later scan is such a visit. The old rule also let a later staff mark remove credit that had been earned.

## Done when

| Box | Met | Evidence |
|---|---|---|
| AC25 and AC39 pass: streaks without a challenge, opt-out and rejoin, a later expiry, a backdated freeze and the fixed tie rule (tests) | yes (server) | `verify-gym-streaks`: "AC39: three eligible visits without joining any challenge give an ordinary streak, and no leaderboard row", "AC39: a later expiry and a renewal keep the streak; a backdated freeze ...". `verify-gym-challenges`: "AC25: only opted-in members are listed ...", "AC25 tie rule ...", "AC25: opting out removes the standing at once, and a rejoin ...", "AC39 and AC25 with the PRD dates ...". Run: `docs/evidence/G22.api/fresh-replay-run.txt` |
| Minors, unverified visits and visits frozen at occurrence never rank, and no phone or health field is exposed (tests); the contract is published (SP3) | yes | `verify-gym-challenge-privacy`: "a minor never ranks ...", "an unknown age never ranks ...", "an unverified visit never ranks", "a visit frozen at occurrence never ranks", "every answer is pinned and holds no phone, email, health or staff-typed text ...". `packages/domain/contracts/0.19.0.json` and its manifest entry; `gymChallenges.test.ts` parses real answers of all eight routes (`fixtures/gym-challenge-samples.v1.json`) |

## Acceptance evidence

| Ledger row | Run | Result | Evidence | Row written here? |
|---|---|---|---|---|
| AC25 | `backend:test:replay-g22`, fresh local replay | server half passes | `fresh-replay-run.txt` | no (G23 is the last prover) |
| AC39 | `backend:test:replay-g22`, fresh local replay | server half passes | `fresh-replay-run.txt` | no (G23 is the last prover) |

## Gates

| Gate | Command | Result |
|---|---|---|
| Full check | `pnpm check` | exit 0: domain 342 tests, mobile 309 suites / 5543 tests (`docs/evidence/G22.api/gates.txt`) |
| Fresh replay, every G20 suite and the four G22 suites, lint and contract | `pnpm backend:test:replay-g22` | "all 35 suites passed on a fresh fitlog_g22_replay"; db lint clean; `private.contracts` matches 0.19.0; the replay was stopped (`fresh-replay-run.txt`) |
| Script tests | `node --test scripts/backend/*.test.mjs` | 311 pass, 0 fail (`gates.txt`) |
| `pnpm backend:test` | not run: it targets the shared 55321 stack, which this goal must not touch | integrator |
| Native export | `expo export` for iOS and Android | exit 0 |

## Inherited and used

| From | Claim | Held? |
|---|---|---|
| G19.api | one eligibility history per visit, rebuilt by a backdated freeze with cause `backdated_freeze` | yes (PRD-date check) |
| G19.api | `gym_visit_days` holds one counting visit per member and date | yes, but not used for challenges or the private streak (decision 3) |
| G20.api | `gym_eligible_days` counts eligible dates | holds for its purpose (counting visit only); G22 uses its own `participation_days` |

## Mutation checks

`node scripts/backend/mutate-g22.mjs <replay>` on a fresh replay: **131 of 131 mutations caught; every guard was restored (fingerprint equal)**. Each names the check that must fail, and the output lines are in `docs/evidence/G22.api/mutation-checks.txt`.

| Guard group | How it was broken | Failing suite |
|---|---|---|
| Counting: opt-in time, early close, start and end dates, eligibility, latest version, any visit of a date | the condition removed or widened | challenges, privacy, streaks |
| Who ranks: adult by register and by date of birth, opt-out, gym-zone age | rule removed or changed | privacy, challenges |
| Tie rule and board names | order reversed, character rules skipped | challenges |
| Roles, cross-gym ids, command replay and actor binding, offboarded gym | role line or gym filter removed | challenges, referrals, privacy |
| Streak week, freeze window, monthly token, hidden display | threshold or window changed, constraint dropped | streaks |
| Referral code states, self-referral, earliest code, corrections, row guards | refusal removed, index or trigger dropped | referrals |
| Unlink and archive, the waiting request, alias storage | trigger branch or recheck removed | privacy, referrals |
| Table, route and function grants, row security, registry | grant added, RLS off, registry row moved | privacy |

## Review findings left open

Privacy checks P1, P2, P3, P3b, P4, P5 gave the corrected result (1 with no output, 0, 1 with no output, 0, Done, 0), so no override text was added. Reviewers: code-reviewer, security-reviewer, tdd-guide (sonnet).

Fixed after review (commit `b00b3468`): a later same-day staff mark could remove challenge credit; a join or referral code could be written after an unlink (a waiting request); one account's unreadable time zone broke standings for the whole gym; the alias stayed in the member replay store; another gym's referral id answered `referral_exists`; an old member entered later counted as a referral; a non-ASCII space or other-script digits could show on a board; a close and an opt-in could be ordered against their times. Tests and mutations were added for replay and actor binding, cross-gym ids, totals after an opt-out and the referral row guards. The contract snapshot was missing and the alias refinement had no vector.

Not changed:

| Severity | Where | Finding | Why left |
|---|---|---|---|
| Medium | `..._g22_challenge_state.sql` `gym_challenge_events` | Opt-in consent history is kept after account erasure, keyed to the register row | R-4 / DEC-04 decides; G18's `gym_link_events` is kept the same way |
| Low | `..._commands.sql` `referral_target_refusal` | A desk user can learn whether a guessed email or phone is the referrer's account address (`self_referral` answer) | refusing self-referral by account is required; the probe needs a code and a register row |
| Low | `..._commands.sql` `challenge_board` | In a very small challenge the totals reveal when a participant visited | totals are the specified aggregate view |
| Low | `..._commands.sql` `challenge.join` | `noticeVersion` accepts any 1 to 40 characters; opt-out records none | same rule as G18 invites |
| Low | `..._commands.sql` member commands | No daily cap on join/leave or code/revoke | rows are small and account-bound |
| Low | `..._commands.sql` `visit_adjustments` | A challenge can list an adjusted date from before the member's opt-in | informational only |
| Low | `..._g22_challenge_state.sql` unlink trigger | Erasure or unlink (member row, then a gym key share) can deadlock with a staff command (gym row, then member) | the pattern exists since G18; Postgres aborts one side; no automatic retry was checked for a member's own unlink |
| Low | `..._g22_challenge_state.sql` guards | No direct test of the truncate triggers, or of deleting and reopening a challenge | no mutation proves them |
| Low | `..._commands.sql` `referral_target_refusal` | Self-referral by the referrer's register email and by the account phone is untested | the register-phone and account-email paths are tested |
| Low | `..._commands.sql` `challenge_adult` | The exact 18th-birthday boundary is untested (16 years and unknown age are) | date arithmetic only |
| Low | `gymChallenges.test.ts`, `gymChallenges.ts` | The standings schema test rejects only an extra `phone`; the row union accepts `memberId` (the staff shape), and `hidden: true` with a streak | the server answers are pinned key by key in the privacy suite |

Not applicable: the tdd-guide asked for a test of a register row marked `minor`. `gym_members.age_status` allows only `adult` and `unknown`; unknown age and a 16-year-old account are tested.

## Left undone, and why

- G22.app (screens, share card composition, notices text). Not this goal.
- No snapshot table of closed standings (decision 2).

## Found for other goals

- `verify-account.mjs` is in none of the G18 to G22 replay suite lists, so its actor-reference count drifts unseen.
- G20's praise streak (`gym_streak_weeks`) counts counting visits only and ignores the G22 freeze token.
- `profiles.timezone` can be written directly with any text (own-row update grant). G22 no longer reads it; other readers should be checked, or the column validated.
- A member's opt-ins and alias are not in their own account export (registry `exclude`, as for G19 and G20 gym records).

## Requests for other lanes' files

None.

## Shared files edited

- `packages/domain/src/contract.ts` (import, list entry, version 0.19.0), `packages/domain/src/index.ts` (one export)
- `packages/domain/src/contract.test.ts` (one import, two refinement vectors, one list entry)
- `packages/domain/contracts/manifest.json` and new `contracts/0.19.0.json`
- `scripts/backend/gym-fixtures.mjs` (eight route arguments), `scripts/backend/verify-gym-tenancy.mjs` (eight names in two lists)
- `apps/mobile/src/data/database.types.ts` (eight generated functions)
- `package.json` (`backend:test:replay-g22`)

**For the integrator.** Already rebased past G21.api and PL-6; the contract snapshot and database types are regenerated. `verify-account.mjs` is also edited (the count and its message).

## Decisions forced (for the tracker decision log)

1. A challenge has a title code from a fixed list, not a typed name, so a linked member never reads staff-typed text.
2. Standings are computed when read. A closed challenge's totals are those opted in at the close; a later opt-out removes only the row and name; corrections apply at once.
3. A date counts for a challenge and for the private streak when any visit of that date is participation-eligible (for a challenge: after the opt-in and before an early close). A later scan or staff mark of the same date changes nothing.
4. Only opt-out, unlink and being found not adult remove a standing on today's state. Expiry, a later freeze and archiving do not. Age is judged by the gym's date.
5. Ties: count descending, time reached ascending, register id. A member never gets another member's id or visit time, and sees rows only when opted in.
6. The board name is the member's alias, else first name and last initial of their own account name, letters only (Latin and Devanagari); anything else shows "Member".
7. Front desk may record a referral but not read or correct referrals, set up challenges or read standings.
8. A referral stores no phone and no name; it points at a register row. Stages lead, joined and linked are read live. Somebody with a membership recorded before the code, or starting before its day, is `already_member`.
9. A streak freeze applies only to the week that just closed; its month is that of the closing Sunday. A membership freeze takes no token.
10. No challenge edit command; 1 to 92 days; at most five open per gym.
11. The referrer sees counts only; with one referral that count shows the person's stage.

## Traps hit

- A safety check in Claude Code denied one combined command that included `supabase db reset` on the disposable replay ("can't rule out a dangerous removal"). It was not resent. The changed function was applied with `create or replace`, and later verification used fresh replays made by the committed runner.
- `purgeGyms` without `options` targets the shared stack. Every G22 suite passes it; a suite must never be run without its two arguments.
- After the first red run one check was found failing for the wrong reason (a check-in payload without `visitId`); it was fixed and that suite's red run recorded again.
- The run was interrupted twice by the usage limit. Mutation runs that were stopped part way were thrown away with their replay; the recorded run is complete and on a fresh replay.
- The challenge suites close earlier challenges between checks (`closeOpen`) because a gym holds at most five open ones.
- A visit is `gym_visit_days` material even when unverified; only its eligibility keeps it from ranking.
