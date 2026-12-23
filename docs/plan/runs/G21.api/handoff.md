# Handoff — G21.api · Owner/manager programme offers and member-owned copies attempt 2 · plan/g21-api · HEAD is in the final block

**Outcome claimed.** Owners and managers keep versioned programme templates and send an offer of one exact version to a linked adult; the member accepts (one private, member-owned programme copy) or declines; staff see only the offer state; the copy survives unlink, offboarding and template archive; and the contract (0.18.0) is published and parsed against real server answers.

**Order of work (test-first, honestly).**

- Commit `911d59e4` holds both server suites, fixtures and the replay runner BEFORE any migration. On a replay of main both suites fail (`docs/evidence/G21.api/red.txt`). They fail at SETUP on the first call (`gym_programme_command_v1` does not exist), so the red run shows a missing route, not each check failing for its own reason. Migrations came in `314f44f8`.
- Three checks were added after the migrations existed, driven by the mutation pass: the state-machine table check, the "closed gym or archived row even if no sweep ran" check, and the "database guards" check.
- The domain module `gymOffers.ts` was written BEFORE its test (`gymOffers.test.ts`); the domain side was not red-first. The test file now has 8 tests, including one that reads the routes migration and requires every raised `hint` to be in `OFFER_HINTS`.
- Review fixes are in the commits after the contract commit.

Commit hashes here are those on the rebased branch (the rebases onto G20.api and G20.app rewrote them; `red.txt` predates both).

**Attempt 2 (verdict `verdict-attempt1.md`: box 2 failed because the direct-write checks could not catch a leaked grant).**

- RED first: four grant-and-staff-policy mutations (`body_entries`, `goals`, `progress_photos`, `workout_sessions`) run against the unchanged suite of attempt 1 at 19:56 UTC: **0 of 4 caught** (`docs/evidence/G21.api/red-direct-write.txt`). Then the suite was fixed: **4 of 4 caught**, same file.
- One check per table now. The row is complete and dated in its own time zone, the service role inserts it (positive control, then removed), and every staff role, a stranger and another gym's owner must get status 403, code `42501` and "permission denied for table X". A trigger or not-null refusal, a policy refusal or a success all fail the check.
- The no-session loop sends each member route its own arguments and requires 401 (also in `verify-gym-offers.mjs`).
- The tenancy exemption is pinned by full signature (`private.gym_template_rx(jsonb)`, `private.gym_offer_accept(uuid)`).
- One more check asserts that `anon` and `authenticated` hold no insert, update, delete or truncate privilege on the four tables (an update or delete that matches nothing looks like a refusal over the API), with four bare-grant mutations. This came from the `tdd-guide` audit of the attempt-2 diff.
- The mutation fingerprint now also covers the grants and policies of the four personal tables.
- Rebased onto main with G20.api merged (`17c5593b`); contract 0.18.0 regenerated over 0.17.0; the replay runs G20's retention suites too.
- Rebased again onto `683e1e46` (G20.app merged; no conflicts). That range changes nothing under `supabase/`, `packages/domain/`, `scripts/backend/`, `database.types.ts` or `package.json`, so the replay, mutation and repeat evidence above was not re-run; `pnpm check` (mobile 5529 tests), `node --test scripts/backend/*.test.mjs` (281) and `check-sql-sources` were re-run after it and pass.

## Done when

| Box                                                                                                                                                      | Met | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| -------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC26: a v1 offer stays v1 after a v2 edit, accepting twice yields one owned copy, and the copy survives unlink, offboarding and template archive (tests) | yes | `verify-gym-offers.mjs` (25 checks): "AC26: a v1 offer stays v1 after a v2 edit, and acceptance copies exactly version 1 into a private programme that is not current"; "AC26: accepting twice yields one owned copy"; "AC26: six concurrent accepts of one offer make exactly one copy and one first answer"; "AC26: the database itself refuses a second copy for one offer"; "accept and withdraw race"; "AC26: the copy survives member edits, unlink and template archive; edits never change the template"; "AC26: the copy survives gym offboarding, and offboarding withdraws only the pending offers". Fresh replay: `docs/evidence/G21.api/fresh-replay-run.txt` (39 suites, 1037 ok, 0 not ok).                                                                                                                                                                            |
| Staff cannot read the member's edits or performance on the copy, or record measurements, and trainer role values are invalid (tests)                     | yes | `verify-gym-offer-privacy.mjs` (18 checks): "the gym sees status only"; "staff, strangers and the other gym's owner read none of the member's rows" with positive controls; "no staff route, audit row or command row carries sentinels or the copy id"; "AC09: staff cannot record or change measurements, goals, photos or sessions" (operations route: the member's own `body.save` and `goal.save` with the same payloads succeed first, staff get 403); four checks "AC09: staff cannot write `<table>` for a member by a direct table insert" (permission refusal of a row the service role can insert); "AC09: no signed-in or anonymous caller holds a direct write privilege" (insert, update, delete and truncate on the same four tables, column grants included); "AC09: the trainer role is invalid everywhere"; H1 sweeps, the persona matrix and the dual-role person. |
| The contract and permissions are published (SP3)                                                                                                         | yes | `CONTRACT_VERSION` 0.18.0; `packages/domain/contracts/0.18.0.json` and `manifest.json` (sha256 `1421c5a4...19828`, after 0.17.0); module `packages/domain/src/gymOffers.ts`; permissions in `packages/domain/fixtures/gym-offer-permissions.v1.json` and `gymOfferPermissions`; state table `offer-transitions.v1.json`; 32 real server answers parsed under the schemas (`gym-offer-samples.v1.json`). `private.contracts` on the fresh replay matches the persisted section of contract 0.18.0.                                                                                                                                                                                                                                                                                                                                                                                     |

## Acceptance evidence

G21.api is not the last prover of AC09 or AC26 (G21.app follows). No row of `docs/plan/ACCEPTANCE.md` was written.

| Ledger row                                                                                       | Run                            | Result            | Evidence                                     | Row written here? |
| ------------------------------------------------------------------------------------------------ | ------------------------------ | ----------------- | -------------------------------------------- | ----------------- |
| AC09 (API level: staff read nothing of the member's data, no measurement write, trainer invalid) | fresh 650xx replay, 2026-12-23 | pass at API level | verify-gym-offer-privacy, verify-gym-tenancy | no                |
| AC26 (API level: v1 stays v1, one copy per offer, copy survives unlink, offboarding and archive) | same                           | pass at API level | verify-gym-offers                            | no                |

## Gates

| Gate                         | Command                                                                                                                                                                          | Result                                                                                                                                                                                                                    |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Quality                      | `pnpm check`                                                                                                                                                                     | exit 0 (coverage ratchet, touched-format, typecheck, lint, tests, plan build check)                                                                                                                                       |
| Fresh replay                 | `pnpm backend:test:replay-g21` (`docs/evidence/G21.api/fresh-replay-run.txt`)                                                                                                    | "all 39 suites passed on a fresh fitlog_g21_replay"; 1037 `ok`, 0 `not ok`; `supabase db lint` found no warning or error; `private.contracts` matches contract 0.18.0. The replay was stopped and its containers removed. |
| Repeatability                | offers and privacy suites after the full mutation pass on the same replay (`repeat-runs.txt`)                                                                                    | 25 + 18 checks pass each time (two rounds)                                                                                                                                                                                |
| Mutation checks              | `node scripts/backend/mutate-g21.mjs <fresh replay of the rebased branch>` (`mutation-checks.txt`)                                                                               | "77 of 77 mutations caught; every guard was restored (fingerprint equal)", exit 0, on a fresh replay of the final code                                                                                                    |
| Backend unit tests           | `node --test scripts/backend/*.test.mjs`                                                                                                                                         | 281 pass, 0 fail                                                                                                                                                                                                          |
| SQL sources                  | `node scripts/backend/check-sql-sources.mjs`                                                                                                                                     | 59 migrations (57 unchanged since main@683e1e46, 2 new)                                                                                                                                                                   |
| Not run                      | `pnpm backend:test`                                                                                                                                                              | it targets the shared 55321 stack, which this goal must not touch. The replay runs the same suites on a disposable project.                                                                                               |
| Security-reviewer pre-checks | P1 exit 1 (empty), P2 exit 0, P3 and P3b run in the worktree as `git grep ... main -- .claude/agents/security-reviewer.md` (exit 1, exit 0), P4 `QA-2 ... state Done`, P5 exit 0 | all as required; the privacy override was supplied at the top of the brief anyway                                                                                                                                         |

## Inherited and used

| From    | Claim                                                                                                                               | Held?                                                                                                      |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| G18.api | `private.gym_scope`, the gym command pattern (lock, replay, audit), `assert_no_health_scope`, the unlink hook and offboarding state | yes; I did NOT replace `private.gym_command`, offers have their own entry point `gym_programme_command_v1` |
| MB-2    | `public.programmes` with its `validate_member_record` trigger and `assert_contract('days')`                                         | yes; a copy is a normal programme row (`current=false`, no schedule)                                       |
| MB-7    | `private.personal_entities` registry and `personal_entity_gaps()`                                                                   | yes; five rows, the copy provenance is exported and purged at order 75                                     |
| G19.api | contract 0.16.0, gym fixtures                                                                                                       | yes                                                                                                        |
| G20.api | contract 0.17.0, `private.message_claim` renewal gate                                                                               | yes; G21 does not replace `message_claim`; its retention suites pass on the combined schema                |

## Mutation checks

77 mutations in `scripts/backend/mutate-g21.mjs`, each with a mandatory `expect` naming the intended failing check (a mutation counts as CAUGHT only if a check whose name contains `expect` fails) and a fingerprint of every G21 function (text and grants), trigger, constraint, index, relation ACL and RLS, policy (including those of the four personal tables) and registry row, compared after each restore. Examples (full list in `mutation-checks.txt`):

- `accept-copies-latest-version` fails "AC26: a v1 offer stays v1 after a v2 edit".
- `accept-not-bound-to-recipient` fails "the member reads offers addressed to them" and the privacy checks.
- `accept-unlocked` fails "AC26: six concurrent accepts".
- `staff-peek-policy-on-programmes` and `-on-sessions` fail the staff-read check.
- `staff-insert-policy-on-body-entries`, `-goals`, `-progress-photos`, `-workout-sessions` each fail their own table's "AC09: staff cannot write" check.
- `trainer-role-allowed` fails the trainer check.
- `offer-version-reference-loses-gym` fails "database guards".
- `versions-append-only-dropped`, `events-append-only-dropped`, `unlink-sweep-dropped`, `offboard-sweep-dropped`, `template-note-leaks-into-version` and others each fail their named check.

Exempt, stated plainly:

- `template-sets-range-unchecked` was removed: it is redundant with `assert_contract('days')`, which refuses the same input, so no test can tell it apart.
- The `apply_operation_v1` owner check is pre-existing code and is not mutated here (the attempt-1 verifier mutated it and saw it caught).
- Several mutations share one broad `expect` (sends, closed-gym, guards, member reads); each is caught because that large check fails somewhere, which does not prove later assertions inside it can fail.

## Review findings left open

Reviews were run with `code-reviewer`, `security-reviewer` and `tdd-guide` (model sonnet) in attempt 1. Attempt 2 changed tests only (no SQL or product code), so only `tdd-guide` was re-run on the attempt-2 diff: its medium (update/delete grants unproven) is fixed; its two lows are listed here. No critical finding. Fixed: the HIGH `contract.test.ts` failure (dropped refines now named and covered by vectors), the HIGH vacuous measurement test (controls added, REST write fixed), the cross-gym offer reference (composite foreign key plus mutation), `OFFER_HINTS` missing four hints (plus a test against the SQL), the tenancy exemption (now per table), `service_role` in the closed-table sweep, the stale actor-reference count in `verify-account.mjs`. Left open:

- MEDIUM · `gym_offer_blockers` / `offer.send` · a gym can re-send after a decline with no cooldown, hold up to 100 pending offers per member, and `my_gym_offers` has no limit. In-app only, no message is sent. Left for G21.app / a product decision (a `recently_declined` blocker or a pending cap).
- MEDIUM · accept · day, prescription and superset ids are copied verbatim from the version, so every acceptor of one version shares the ids. No collision found (keys are per programme), staff have no read route to them. Decision: not re-keyed (see Decisions).
- MEDIUM · routes · a pending offer stays acceptable after the template is archived (deliberate, the offered version is immutable and tested) and stays pending after the register row is archived (a member then sees `available:false`; staff see `pending`, with no flag).
- LOW · `template.save` base 0 and `offer.send` · two gyms racing the same new id both pass the "used elsewhere" check and the second gets a raw unique violation.
- LOW · `offerTransition('pending','accept')` ignores availability (archived row, closed gym); the server refuses with a blocker hint.
- LOW · not tested in the suites: unlink-vs-accept and offboard-vs-accept races and gym purge (the attempt-1 verifier exercised all three by hand with no inconsistency), `copy_missing`, exact boundary values accepted, re-offering after an accepted copy (allowed), a member who becomes a non-adult after the send.
- LOW · the permissions fixture drives the domain test only; the privacy suite hardcodes its route lists.
- LOW · `template.move` rewrites `updated_at` of the other templates; `private.gym_programme_command` is about 117 lines; `verify-gym-offers.mjs`, `verify-gym-offer-privacy.mjs` and `mutate-g21.mjs` are over 800 lines.
- LOW · a declined offer's content stays readable to the member after an unlink (it was already shown to them).
- LOW · `recipient` stays on an offer after the member's erasure (a pseudonymous actor key, consistent with MB-7).

- LOW · an `anon`-only policy, or a column-level insert grant omitting a column of the test row, would not be exercised by the direct-insert checks; the privilege check covers both grants.
- LOW · `verify-gym-tenancy.mjs` (pre-existing) still accepts `ok === false` or an empty list for direct writes; the new privacy checks cover the four tables.

## Left undone, and why

- Domain mutation check for `offerTransition` / `offerBlockers` (optional; the domain tests give 100 percent of lines, branches and functions of the module).
- `pnpm backend:test` on the shared stack (forbidden here).

## Found for other goals

- G21.app: member routes `my_gym_offers_v1`, `my_gym_offer_v1`, `gym_offer_accept_v1`, `gym_offer_decline_v1`, `my_programme_sources_v1`; staff routes `gym_programme_command_v1` (kinds `template.save|archive|restore|move`, `offer.send|withdraw`), `gym_programme_templates_v1`, `gym_programme_template_v1`, `gym_offers_v1`, `gym_offer_preview_staff_v1`. "Select as current programme" is the existing separate member action (a copy arrives with `current=false`).
- There is no cap on pending offers per member (see open findings).

## Requests for other lanes' files

Shared files I edited, all additive unless noted:

- `packages/domain/contracts/manifest.json` (one entry, 0.18.0, after 0.17.0) and `packages/domain/contracts/0.18.0.json`, regenerated on the rebased branch with `FITLOG_CONTRACT_BASELINE=$(git merge-base HEAD main)`.
- `packages/domain/src/contract.ts` (version, import, one list entry), `packages/domain/src/index.ts` (one export), `packages/domain/src/contract.test.ts` (two vectors, two expected dropped-rule names, test-local fixtures).
- `apps/mobile/src/data/database.types.ts`: regenerated from a replay of the rebased branch; identical to the merged file.
- `package.json`: script `backend:test:replay-g21`.
- `scripts/backend/gym-fixtures.mjs`: four `rpcArgs` entries. `scripts/backend/verify-gym-tenancy.mjs`: the four reads in the read list and the anon-refusal list, three entries in the function allow-list, and the personal-table tripwire now exempts `private.gym_template_rx` (reads catalogue exercises) and `private.gym_offer_accept` (the member's own copy into `programmes`), each limited to its one table by a second query. This is the one place a guard was loosened, with a narrower replacement check; review it.
- `scripts/backend/verify-account.mjs`: the actor-reference count was 27 on main, which is stale (G18.api and G19.api added 11, G20.api added 2; on main this suite runs only in the replay-only account runner); it is now 45 (40 on main plus my 5). A new `private.gym_programme_copies` provenance row is seeded for each member and listed in the PRD export list, and the table is on the excluded-from-profile-reference list.
- `scripts/backend/replay-g21.mjs` now builds its suite list from G20's.
- I did NOT edit `gym-permissions.v1.json` or `GYM_COMMAND_KINDS`; offers have their own fixture and entry point.
- Migrations: `20261225090000_g21_offer_tables.sql` and `20261225090100_g21_offer_routes.sql`.

## Decisions forced (for the tracker decision log)

- Offers use their own entry point `gym_programme_command_v1`; `private.gym_command` is untouched.
- Template name, description and day notes are staff-typed text that the addressed member is MEANT to read: they are the offer's content, served only through pinned-key definer routes for that member's own offers. `staff_note` is the only staff-only field and it never leaves the template head (tested for every member route).
- Templates, versions, offers, copies and events live in `private`, closed to every role; all reads and writes go through definer routes with pinned keys.
- Template exercises are catalogue-only (`owner_id is null`, not archived), so a staff member's private exercise can never reach a member.
- Accept copies exactly the offered version into `public.programmes` (`current=false`, no schedule); provenance is in `private.gym_programme_copies` (primary key `offer_id`, no foreign key to the offer, template or gym). Day and prescription ids are not re-keyed.
- A pending offer on an archived template stays acceptable. Unlink and offboarding withdraw pending offers only (reasons `unlinked`, `gym_offboarded`, system actor), never a copy.
- Eligibility: linked, adult, non-archived register row, template not archived, gym open; a membership state is not required. No offer message field; the staff-only `staff_note` lives on the template head only.
- Member answers (accept, decline) are not written to `gym_commands` or `gym_audit` (owners read those); the staff offer list has no copy id.
- Front desk gets 403 on every offer route; an offboarded gym answers 423 on commands.
- The offboarding test uses SQL `update gyms set offboarded_at`, as the G18.api suites do.
- Contract 0.18.0 follows G20.api's 0.17.0; migrations `20261225...` follow G20's `20261224...`.

## Traps hit

- The shared scratchpad root is written by sibling agents (G20 overwrote my output file); use unique file names.
- `tablesHolding` returns unprefixed names for public tables and `private.x` for private ones.
- A REST insert without `Prefer: return=minimal` fails when only a write policy exists, because the row cannot be read back; a "staff cannot write" test must send it.
- `ok === false` is not a refusal test: a not-null column, a trigger's date check (the UTC date is not the `Asia/Kolkata` date from 18:30 UTC) or a missing function all satisfy it. Assert the permission code and message, and prove the row valid with a role that may write it.
- A direct insert test for a foreign key needs rows that satisfy every other key, or another constraint refuses it first.
- The contract snapshot guard refuses a changed 0.18.0 against the branch's own HEAD; set `FITLOG_CONTRACT_BASELINE=main` while the version is still unpublished.
- The replay must keep Storage and the Edge runtime on for the account and erasure suites (copied from the MB-7 replay).
