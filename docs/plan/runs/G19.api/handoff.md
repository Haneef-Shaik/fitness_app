# Handoff — G19.api · Visits, historical eligibility and offline reconciliation        attempt 1 · plan/g19-api · HEAD is in the final block

**Outcome claimed.** A linked adult can check in with a signed poster and a location band (never a coordinate); staff can mark, review, rebuild, reconcile and import visits; every visit keeps numbered eligibility versions judged on the evidence at occurrence (a later expiry changes nothing); one counting visit per member and day; and the contract (0.16.0) is published and parsed against real server answers.

**Order of work (test-first, honestly).** Commit `6ead7e03` holds the three server suites (46 checks), the domain test, the decision fixture and the replay runner BEFORE any migration or `gymVisits.ts`; on a replay of main all 46 server checks fail and the domain test fails (`docs/evidence/G19.api/red.txt`, `red-domain.txt`). The migrations, the domain module and contract 0.16.0 came next (`c250d26d`), then the mutation runner, samples and sharper checks (`1993d30f`), then fixes from the three reviews (`16e575a1`). Suite changes after the red commit only added checks or fixed a test bug (a time string recomputed between a call and its replay); no assertion was removed or loosened (tdd-guide compared them).

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| AC24 (tampered poster, duplicate import, backdated correction, revoked staff) and AC39 (historical eligibility survives a later expiry) pass (tests) | yes | `verify-gym-visits.mjs` "tampered poster: another MAC, another version, another gym, ... a payload with a member in it" (14 forms, each exactly 422 `poster_invalid`, nothing stored) and "revoked poster"; `verify-gym-visit-history.mjs` "import commit", "import dedupe" (same file again, partial overlap, other device, other gym), "import: the dedupe is a unique database index" (a second writer is refused by the index), "revoked staff" (404 with hint `role_revoked`, no visit, command, audit or receipt), the three reconciliation checks; `verify-gym-visit-eligibility.mjs` "a backdated freeze invalidates only the visit it covers" (versions, cause, audit), "a backdated cancellation and a mistaken age correction", and AC39: "historical eligibility survives a later expiry, a renewal, a future freeze, an archive and an unlink: three eligible visits keep version 1" (the term is proven expired; `visit.rebuild` reports `changed: 0`). Fresh replay: `docs/evidence/G19.api/fresh-replay-run.txt`, 28 suites, 830 ok, 0 not ok. |
| No raw user coordinates reach requests, storage or logs (test), and an attendance failure never blocks a personal workout | yes | "raw coordinates are refused wherever they hide (also nested), and a refused request leaves no trace in any table or container log": 8 shapes on 3 routes (check-in, staff visit, import) are each exactly 422 `raw_location_refused`, no row stored, a catalog sweep of every public and private table and the database, API, gateway and auth container logs hold neither sentinel, and a positive control proves the log sweep can see a request; "import: a coordinate in a device file ..." (preview and commit); "no coordinate-like column". Only a band (`inside`/`outside`/`unknown`) is accepted and stored. "an attendance failure never blocks a personal workout": after refused, rejected and revoked-link check-ins the account still starts a workout, and a workout starts at once while another session holds the gym lock every visit write waits for; "no function or trigger on a personal logging table reaches the visit tables". |
| Import idempotency and eligibility state versions are tested, and the contract is published (SP3) | yes | Idempotency: the import checks above plus "a replay answers the same", command-id replays for every command. Versions: append-only (update, delete and truncate refused), numbered, one cause each, an automatic correction never raises, an explicit one may ("a renewal never makes a lapsed visit eligible; only an explicit correction over a backdated term does", "an automatic correction (an age change) re-reads a lapsed visit but never raises it"). Contract: `CONTRACT_VERSION` 0.16.0, `packages/domain/contracts/0.16.0.json` and `manifest.json` (sha256 `79f166f4...150a4f`), schemas in `packages/domain/src/gymVisits.ts`, 40 real server answers parsed under them (`packages/domain/fixtures/gym-visit-samples.v1.json`, test "every real server answer captured from the replay parses under the published schema", every route and the empty states sampled); `private.contracts` check on the fresh replay: "matches the persisted section of contract 0.16.0". |

## Acceptance evidence
G19.api is not the last prover of AC08, AC24, AC32, AC37 or AC39 (G19.app, G20.api and G22.api follow). No row of `docs/plan/ACCEPTANCE.md` was written.

| Ledger row | Run | Result | Evidence | Row written here? |
|------------|-----|--------|----------|-------------------|
| AC24 (API level: tampered poster, denied location saved unverified, import dedupe, off-clock held) | fresh 644xx replay, 2026-12-21 | pass at API level | verify-gym-visits, verify-gym-visit-history | no |
| AC37 (API level: stale roster, revoked role, backdated member, authorised reconciliation) | same | pass at API level | verify-gym-visit-history, verify-gym-visit-eligibility | no |
| AC39 (API level: history stable under a later expiry; counting visits) | same | pass at API level | verify-gym-visit-eligibility | no |
| AC08, AC32 | not run | the app-side QR flow and offline timing are G19.app's | none | no |

## Gates
- `pnpm check`: exit 0 (coverage ratchet, touched-format, typecheck, lint, tests, plan build check). Domain: 312 tests; lines 97.7, branches 94.5, functions 97.7 (floors 95, 92, 95); `gymVisits.ts` is at 100 / 100 / 100.
- `node --test scripts/backend/*.test.mjs`: pass (includes `replay-g19.test.mjs`, 9 tests: config and ports, suite list, every mutation has `expect`, every function mutation's text exists in the migrations).
- `node scripts/backend/check-sql-sources.mjs`: 2 new migrations, 53 unchanged.
- Fresh replay, `pnpm backend:test:replay-g19` (`docs/evidence/G19.api/fresh-replay-run.txt`): all 28 suites passed (830 ok lines, no `not ok`), `supabase db lint` found no warning or error, `private.contracts` matches contract 0.16.0.
- Repeatability: the three G19 suites were run twice in a row on one replay and once more after a full mutation run (`mutation-checks.txt`).
- Legacy backfill: `docs/evidence/G19.api/backfill-check.txt` (the decisions of pre-existing visits are kept, `gym_visits` rows untouched).
- `database.types.ts` regenerated from the replay (+19 lines: the six new public functions); the mobile typecheck passes.
- Not run: plain `pnpm backend:test` (it targets the shared 55321 stack, which I must not touch; the integrator runs it after applying the two migrations). No phone, no `expo export` (no app file changed).
- Privacy checks before the security review: P1 exit 1, P2 exit 0, P3 exit 1, P3b exit 0 (in-worktree `git grep ... main --`), P4 `state Done`, P5 exit 0. The override text was in the brief anyway.

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| G18.api | Member card lists `to_jsonb(gym_visits)` minus `reason`/`actor_id`; `private.gym_link_events` (append-only) records claims and unlinks; system actor `…a001` | yes. `gym_visits` columns are unchanged on purpose; all new data is in private tables; link history is what "linked at occurrence" reads |
| G17.owner | `private.gym_command` checks `ownerId`, scope, health tripwire, foreign ids, offboarding, then routes | yes. The wrapper was replaced by its exact body plus `visit.*` routing and the `role_revoked` hint (diffed line by line against `20261219090000`; only comments were dropped) |
| G17.api | gym advisory lock `hashtextextended(gid::text,1)`, `gym_commands` replay table, MB-7 registry, `guard_gym_writable` | yes |
| G16.api | `gym_scope`, `assert_no_health_scope`, `assert_gym_ids_not_foreign` | yes |

## Mutation checks
`node scripts/backend/mutate-g19.mjs <replay dir>`, output in `docs/evidence/G19.api/mutation-checks.txt`. Every mutation edits one guard on the replay (function text, trigger, index, grant), runs the suite that must notice, and is CAUGHT only if a failing check's name contains the mutation's mandatory `expect` text (an unrelated `not ok` never counts; the runner and `replay-g19.test.mjs` refuse a mutation without `expect`). A fingerprint of every G19 function (text and grants), trigger, constraint, index and private-table grant must be equal after each mutation.
**Result: 70 of 70 mutations caught, fingerprint equal after every one**, run on a fresh replay on which no suite had run, with the final migrations and suites (`mutation-checks.txt`). Afterwards the three suites were run twice more on the same replay and passed (24, 19 and 12 checks each time), so the suites do not depend on earlier runs. An earlier full run found 8 missed mutations; each was resolved by a sharper check (equal-evidence tie, gym-lock wait, empty/privilege sweeps, an import coordinate check, an automatic-correction check) or, for one guard whose widening cannot change any answer, a documented exemption.

Examples (guard, break, check that failed): poster MAC compare removed, "tampered poster: another MAC ..."; revoked poster accepted, "revoked poster: a cached poster is accepted only if it is not revoked at sync"; coordinate scan removed from check-in, staff command, import preview, "raw coordinates are refused wherever they hide"; settle ignores evidence rank, "dedupe: the highest evidence wins"; earliest-occurrence tie-break reversed, "dedupe: among equal evidence the earliest occurrence"; gym lock removed, "handled one at a time" (a second session holds the lock and the request must wait); import event index dropped, "import: the dedupe is a unique database index"; `role_revoked` hint removed, "revoked staff"; membership judged at today's date, "historical eligibility survives a later expiry"; automatic rebuild allowed to raise, "an automatic correction (an age change) ..."; versions editable, "eligibility versions are append-only"; member list adds `deviceId`, "a member reads their visits through pinned keys only"; poster secret table granted, "the secret lives in a private table"; a trigger on `workout_sessions` reaching visit tables, "no function or trigger on a personal logging table ...".
Not mutated, and why: widening the date window of the backdated-freeze trigger (an automatic rebuild can only lower a visit, so a wider window cannot change any answer).

## Review findings left open
Fixed from the three reviews (all critical and high, and most mediums): `visit.review` / `visit.reconcile` / `visit.rebuild` with a missing or null field were stored as a rejection or failed raw (NULL in an `or` chain) — now 422 `invalid_input`, tested and mutation-checked; an import row with a missing key was "new" — now `invalid_row`; `visit.record` and `locationBand: null` strictness; `externalEventId` restricted to `[A-Za-z0-9._:-]{1,100}`; the legacy backfill no longer re-derives decisions (an eligible old visit stays eligible); a check-in already applied is answered from the stored result after an unlink or offboarding; a per-member cap of 20 self events per gym-local day (`too_many_checkins`); truncate guards on the state and poster tables; poster key update must set `revoked_at`; the poster gym-name check has its own test case; the AC39 core, trigger windows and merge rules now have mutations; the log sweep has a positive control; "never blocks a workout" now includes a lock test; empty states are sampled; tenancy inside an owner's own gym is tested.
Left open:
- medium · `20261223090100...sql` gym_checkin · `self_verified` rests on a phone-asserted band and a poster that is the same text for every member until revoked: a member who keeps a photo of the poster can send `inside` for a day up to 72 hours back (inside the offline window the PRD allows). Not fixed: it is a product rule. Mitigation in place: one counting visit per day, the 20-per-day cap, owner revocation and rotation, `unverified`/`needs_review` for everything else. Suggest G19.app or G22 decide whether self events older than a short window go to review.
- low · gym_checkin · the member's account id is the actor on the audit and command rows for self visits (owners can read the audit). `gym_visits_v1` already hides it for self visits. G18 used the system actor for claims; accepted here because the audit needs a reliable actor for replays.
- low · the `exception when invalid_text_representation ...` handlers wrap whole functions, so an internal cast error would surface as a 422 (low risk: all external casts are guarded or strict-regex'd first).
- low · existence oracle: a visit or command id that exists in another gym answers 404 / `already_applied` for a guessed uuid (random ids, guess only).
- low · the new tables are registered `exclude`/`keep` in the MB-7 registry, so a member's own band and poster version are not in their export (see "found for other goals").
- low (tdd) · 500-row boundary, 100/101-character ids and the exact IST-midnight instant are tested only at the domain or neighbouring values; `poster-version-ignored` is caught by the revoked-poster check rather than a direct "older unrevoked poster accepted" check; the runner does not cap how many other checks fail alongside the expected one; a few ties checks fall back to a 1-2 minute window that can straddle IST midnight.

## Left undone, and why
Nothing in the three boxes. The app side (QR scan, band from the phone, offline queue, Needs attention) is G19.app. The 72-hour review is not applied to device imports (decision below).

## Found for other goals
- **G19.app.** The poster's MAC can only be checked on the server (the app stores the text and sends it at sync; a revoked or tampered poster is refused then with hints `poster_revoked` / `poster_invalid`, nothing stored). The phone computes the band (use `classifyLocationBand`, radius 150 m, accuracy at most 100 m, reading at most 60 s old), sends `clientNow`, and never sends a coordinate (`raw_location_refused` otherwise). A queued staff `visit.record` needs `ownerId`, may carry `rosterSyncedAt`; `role_revoked` (404), `link_revoked` (403), `roster_stale` (422), `future_time` (422) and `too_many_checkins` (422) are the hints to route to Needs attention.
- **G22.api.** Read `gym_visits_v1` (`counted` is the one counting visit per member and day; `versions` is the history) and `private.gym_visit_days`; eligibility versions are append-only with causes `occurrence`, `backdated_freeze`, `backdated_cancellation`, `age_correction`, `membership_correction`, `link_correction`, `review_accepted`, `review_rejected`.
- **G20.api.** Contract is now 0.16.0; G21.api bumps to 0.17.0.
- **MB-7 / G23 (export and erasure).** The six new private tables are `exclude`/`keep`; a member's own check-in evidence (band, poster version, review state) is not in their export. If PRD §22 needs it, expose it through the pinned keys of `gym_my_visits_v1`.

## Requests for other lanes' files
None. `scripts/backend/gym-fixtures.mjs`, `verify-gym-tenancy.mjs`, `packages/domain/src/gym.ts`, `gym-permissions.v1.json` and `database.types.ts` were edited only to add the new kinds, stubs and RPC names (strictness only).

## Decisions forced (for the tracker decision log)
1. `gym_visits` keeps its columns; all new evidence is in private tables (the G18 member card lists that table's columns and its key pin would break).
2. Imports (`source = device`) are `staff_verified` and exempt from the 72-hour review; staff marks and self check-ins are not.
3. A revoked staff role gets 404 with hint `role_revoked` (not 403) for `visit.*` kinds, because `verify-gym.mjs` pins 404 for a revoked desk; a stranger gets 404 with no hint.
4. `visit.import`, `visit.review`, `visit.rebuild`, `visit.reconcile` are owner and manager only; `visit.record` stays front desk too.
5. Archived and unlinked register rows now keep their visit (reasons `archived`, `not_linked`; they cannot rank) instead of the old refusal.
6. Legacy visits: the old decision is kept as version 1 (no re-derivation).
7. No staff command removes a link, so there is no "mistaken link" producer of `link_correction` other than an explicit rebuild.
8. The poster MAC compare is not constant time (128-bit MAC, reachable only by a linked member as an online oracle).
9. Self check-ins are capped at 20 events per member per gym-local day.
10. The raw-coordinate guard is a key blacklist plus a text pattern (the check-in and import rows also whitelist their keys, and `visit.record`/`review`/`rebuild`/`reconcile` reject unknown keys), because a pure blacklist cannot recognise every spelling.
11. No ACCEPTANCE.md rows written (not the last prover).

## Traps hit
- `String.replace` treats `$'` in a replacement as "the text after the match": a mutation whose replacement ended a regex with `$'` corrupted its own SQL. Avoid `$'` in `to` strings.
- Child deletes cascading from a gym purge run after the gym row is gone, so an append-only guard that asks "is the gym closed?" must also allow "the gym no longer exists".
- `NULL` in an `or` chain skips a plpgsql `raise` (`x not in (...)` is NULL for a missing key); wrap with `coalesce(..., true)`.
- A suite that creates an append-only row in one suite and edits it in another passes only when the earlier suite's leftovers survive; each check now creates what it edits.
- Timeouts: a foreground command longer than 120 s is moved to the background; mutation and replay runs were started in the background.
