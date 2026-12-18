# Handoff — G17.owner · Owner id on the gym command        attempt 1 · plan/g17-owner · HEAD is in the final block

**Outcome claimed.** `gym_command_v1` carries `ownerId` (the account that queued the command); the server refuses a command whose owner id is not the signed-in account (distinct error PT412, hint `owner_mismatch`), refuses a missing one (PT412 `owner_missing`) and a malformed one (PT422 `owner_invalid`), before it looks at anything else; the app stamps the account on every queued command and sends it; contract 0.11.0 is published. Both Done-when boxes are met on a fresh 615xx replay and in jest. There is no screen change.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| `gym_command_v1` carries an owner id, the app sends it on every queued command, and the server refuses a command whose owner id differs from the signed-in account with a distinct error (contract, fixtures and `pnpm backend:test` cover match, mismatch, missing and a replayed old command; the new version is published, SP3) | yes | **Contract:** `gymCommandSchema` and `GYM_COMMAND_KINDS` in `packages/domain/src/gym.ts`; `CONTRACT_VERSION` 0.11.0; `packages/domain/contracts/0.11.0.json` (sha256 `3c8b483a...f2278ca`), manifest entry added, 0.1.0 to 0.10.0 untouched; the snapshot differs from 0.10.0 only by the added schema `gymCommandSchema` (the persisted section is identical, so `private.contracts` needs no change); `verify-contracts` on the replay: "private.contracts matches the persisted section of contract 0.11.0". **Fixture:** `packages/domain/fixtures/gym-command-owner.v1.json` (16 owner-id vectors, 6 replay cases, 6 non-object commands) drives both `packages/domain/src/gym.test.ts` (15 pass) and `scripts/backend/verify-gym-owner.mjs`. **Server:** migration `supabase/migrations/20261219090000_g17_owner_command.sql`; suite `verify-gym-owner.mjs`, 31 checks, in `pnpm backend:test` (package.json) and in the replay: "gym owner id passed, 31 checks on http://127.0.0.1:61521". Named checks: `owner id vector: match: the owner id is the signed-in account` (applied once, payment and command recorded under the caller), `...mismatch: another real account's id` and `...an id no account has` (HTTP 412, nothing in `gym_payments`, `gym_receipts`, `gym_commands`, `gym_audit`), `...missing: the command has no owner id` (412 `owner_missing`), the nine malformed vectors (422 `owner_invalid`), `a payment queued by one staff member and sent as another who holds a role in the same gym is refused and never applied`, `replay: sent before this change, resent with the owner id: the stored result, no second payment` (the old command was run through the core with no owner id), `replay: resent as another account's owner id`, `...resent with no owner id: refused as missing`, `...another account's own session resends a command id the first account applied`, `a command that is not a JSON object is refused as missing`, `no signed-in account at all is refused as a mismatch`. **App:** `apps/mobile/src/data/gym-api.ts` (`gymCommand` takes `ownerId`, validates the envelope with `gymCommandSchema`), `gym-outbox.ts` stamps `ownerId: store.profile.id` at queue time and sends it; tests `gym-api.test.ts` (7), `gym-outbox-merge.test.ts` ("every operation is stamped with the account that queued it, and every send carries it": exact `[operation id, owner id]` per call), `gym-outbox-wire.test.ts` (the real `gymCommand` with only the network mocked: the envelope on the wire carries A). |
| A command queued by one account and sent after another account signed in is refused and never applied (app test with the outbox, mutation-checked); commands queued before the change still replay safely | yes | `gym-outbox-merge.test.ts`: "a payment queued as A whose request is made after B signed in is refused by the server and never applied; it goes out once as A afterwards (decision D16)" (replaces the old KNOWN WINDOW test; the fake server applies the real rule, the request leaves as B carrying A's id, `receipts.size` is 0, the operation stays `pending` with no error, and after A signs back in it is applied once); the same in `gym-outbox-wire.test.ts` through the real `gymCommand`. The earlier gate (nothing is sent while another account is signed in) is MB-3's and still held. **Old commands:** "an operation queued before this change (no owner id on disk) is still read, and goes out under the account whose store holds it" (relaunch from disk), "an old operation is not sent under B when B signed in; it goes out once as A"; server side `owner-key-kept-in-fingerprint` mutant (below) fails the old-command replay check. App mutations: 16 of 16 killed (below). |

## Acceptance evidence
| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| (AC35 and AC37 payment paths, G23 is the last prover) | fresh `fitlog_g17o_replay` (615xx) from main plus the new migration, and jest, 18 Dec 2026 | pass | `docs/evidence/G17.owner/fresh-replay-run.txt` | no |

## Gates
| Gate | Command | Result |
|------|---------|--------|
| Repo gate | `pnpm check` (at `918baf58`, clean tree) | exit 0: coverage ratchet verified (no threshold changed), "Formatting verified: the 23 touched JavaScript and TypeScript files match Prettier", typecheck, lint, domain tests, `Test Suites: 217 passed, 217 total`, `Tests: 4110 passed, 4110 total`, `plan.json and board.html match GOALS.md` |
| Backend suites on a fresh replay | `node scripts/backend/replay-g17owner.mjs verify <empty dir>` (script `pnpm backend:test:replay-g17owner`) | "G17.owner replay: all 23 suites passed on a fresh fitlog_g17o_replay (http://127.0.0.1:61521); the replay was stopped". Includes tenancy 354, roles 23, jobs 14, plans 36, food 39, finance 19, register 7, import 16, lifecycle 16, freeze projection 8, owner 31, identity 37, onboarding 29, auth email 10, and every suite that sends a gym command |
| SQL lint (`pnpm backend:lint`) | `backend-ci.mjs lint <replay dir> <replay url>`, run inside the replay verify | `supabase db lint found no warning or error in public, private` (`{"results":[],"message":"db lint"}`): zero. I did not run the default `pnpm backend:lint` because it targets the shared 55321 stack, which the new migration is not on and which I must not touch |
| Contract | inside the replay verify | "private.contracts matches the persisted section of contract 0.11.0 (...0.11.0.json, sha256 3c8b483a...)" |
| Backend node tests | `node --test scripts/backend/*.test.mjs` | 160 tests, 160 pass (includes the new `replay-g17owner.test.mjs`, 5) |
| SQL sources | `node scripts/backend/check-sql-sources.mjs` | "SQL sources verified: 47 migrations (46 unchanged since main@2070d06705cd, 1 new)" |
| Native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir <scratch>` | `Exported:` (exit 0) |
| Replay cleanup | `docker ps -a`, `docker volume ls` filtered on g17o | 0 containers, 0 volumes |

I did not run the plain `pnpm backend:test`: it defaults to the shared 55321 stack. Its suites ran on the replay as above; the new suite is in the `backend:test` list.

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| G17.app handoff | "`gym_command_v1` carries `{id, gymId, kind, payload}` and no owner; the window is the same size as on main"; option (1) is an owner id the server refuses unless it equals `auth.uid()` | yes, option (1) is what this goal builds; the KNOWN WINDOW test is replaced |
| MB-3 | `store.assertSignedIn()` before each gym send, the queue lives in the account's own store | yes; the new check is the second line behind it |
| G17.api | replay fingerprint is `md5(p_command::text)` and a reused id with other input is 22023 | yes, and it is the trap: adding a key changes the hash. The wrapper takes `ownerId` out before the core, so an old command replays; `owner-key-kept-in-fingerprint` proves it |

## Mutation checks
Server (`node scripts/backend/mutate-g17owner.mjs <replay dir>`, `docs/evidence/G17.owner/server-mutations.txt`): **12 of 12 mutations caught; every guard was restored** (function text compared byte for byte). `owner-mismatch-accepted`, `owner-missing-accepted`, `owner-malformed-not-refused`, `owner-key-kept-in-fingerprint` (fails the old-command replay), `owner-checked-only-for-gym-staff` (the check is not first), `owner-null-account-passes`, `owner-non-object-check-removed`, `owner-text-format-not-checked`, `owner-text-anchor-dropped`, `owner-mismatch-answers-as-conflict`, `owner-refusal-names-the-account`, `owner-compared-case-sensitively`.

App (scratch harness, edit one thing, run the four outbox suites plus `gym-api` and the wire test, restore; `docs/evidence/G17.owner/app-mutations.txt`): **16 of 16 killed.** One mutant ("a mismatch does not stop the pass") first survived because the sign-in check in front of the next send made it equivalent; I changed the test so A is back when the next operation is checked, and it is then killed. Others: owner id left out of the envelope, session overrides the given id, empty id replaced by the session, outbox does not pass the owner, queue does not stamp, mismatch not recognised, recognised without the hint, mismatch recorded against the operation, a foreign-owner operation sent or blocking the queue, stored field required, no fallback owner for old operations, envelope not validated, signed-out direct call sends anyway, owner-missing not final.

TDD order: the fixture and tests were run red before the schema and migration existed (`red-domain.txt`, `red-backend.txt`: 16 of 21 checks failed on the old server including "Command ID reused" for the old-command replay, `red-app.txt`: 18 tests). The tdd-guide could only see tests and code arriving in the same commits; the red files are the proof of order. The review fixes (pre-send foreign-owner refusal, `uid` null, order, regex, non-object commands, wire test) came after the reviews and have their own mutants; the one source change, the pre-send check, was red first ("refused on the phone, never sent").

## Review findings left open
Reviews ran on sonnet: `code-reviewer`, `security-reviewer` (launch checks: P1 exit 1 with no output, P2 exit 0, P3 exit 1, P3b exit 0, P4 `state Done`, P5 exit 0 for this worktree; the main checkout's own P1/P2/P5 could not be run from this isolated worktree, so the reviewer brief began with the privacy override anyway), `tdd-guide`. None critical or high from the code and security reviewers; the tdd-guide's two HIGH gaps (`uid` null and the order mutation) are fixed.
| Severity | Where | Finding | Why left |
|----------|-------|---------|----------|
| low | `gym-api.ts` | A screen's direct (not queued) call names the session at call time, so it is not protected between a button press and the send. | D16 and the card are about queued commands; screens unmount on sign-out. Said in the code comment and in `gym-api.test.ts` |
| low | `owner-guard`/`gym-outbox` | A stored operation naming another account is now refused on the phone before it is sent (fixed after the review). | fixed |
| low | `gym.test.ts` | the weak replay-token test was simplified | fixed |
| low | other surfaces | `gym_import_command_v1`, lifecycle, freeze, admin and job enqueue are not owner-bound. | not queued by the outbox (it holds only `payment.record` and `visit.record`); a later goal if D16 should cover them |
| low | `verify-gym-owner.mjs` | The strip is proved through `payment.record`; `finance.group` and `request.*` share the same `cmd` variable but have no replay check of their own. | same code path, one variable |
| low | `gym-outbox.ts` | One corrupt stored operation (for example a malformed `ownerId`) makes `schema.parse` throw for the whole gym outbox, as any malformed field already did. | pre-existing behaviour; only reachable by editing the file |
| info | `gymCommandSchema` | zod `z.uuid()` is stricter than the SQL pattern (it needs the version and variant digits); a legal-for-SQL but non-RFC id would pass the server and fail the app. Account ids are RFC 4122. | harmless |

## Left undone, and why
- Device journeys: none needed (no screen change). The window itself cannot be forced on a device; it is proved by the fake and the wire tests and by the server suite.
- The default `pnpm backend:test` on the shared stack (not mine to touch); the integrator runs it.

## Found for other goals
- Any new test or script that sends `gym_command_v1` must now include `ownerId` (a missing one is HTTP 412). The helper `gymCmd` in `scripts/backend/gym-fixtures.mjs` does it by default. G18.api, G19, G23 and QA-11 scripts need to follow.
- A parallel goal that also publishes contract 0.11.0 will conflict with the manifest at integration; the later one takes 0.12.0.
- Old app builds (no `ownerId`) are refused by the server with `owner_missing` and keep the operation queued in the old app's rules: the new migration and the new app build must ship together. Nothing real is on a device yet.

## Requests for other lanes' files
- I edited three evidence seed scripts of finished goals (`docs/evidence/G16.app/seed-users.mjs`, `docs/evidence/G17.app/seed-gym.mjs`, `docs/evidence/MS-2/seed-users.mjs`) by one line each (`ownerId: user.id`) and formatted them, because they send `gym_command_v1` and would otherwise be refused. Say if you would rather they stay frozen.
- `package.json` (shared): added `verify-gym-owner.mjs` to `backend:test` and a script `backend:test:replay-g17owner`.

## Decisions forced (for the tracker decision log)
- **Missing owner id is refused (fail closed)**, not accepted as a legacy path: a command must name its account. Old queued operations stay safe because the app fills the id from the store that holds them (a store belongs to the account that queued the work), and because the owner id is not part of the replay fingerprint.
- **Distinct error:** HTTP 412, code `PT412`, hint `owner_mismatch` (and `owner_missing`); malformed is 422 `owner_invalid`. The app reads the code and hint, never the words. A mismatch leaves the operation queued and is never recorded against it.
- **The owner check is the first statement** of `private.gym_command`, before the gym, the role and the stored answer.
- The envelope schema is `gymCommandSchema` (strict, kinds listed in `GYM_COMMAND_KINDS`, which a test ties to the permission table plus `gym.create`).

## Traps hit
- The replay fingerprint (`md5(p_command::text)`) includes every key: adding `ownerId` made an old command's replay answer "Command ID reused" (22023), which the outbox reads as a final refusal. The red run showed it; the wrapper now strips the key.
- `replay-g17.mjs` only allows port bases 57000 to 57990, so G17.owner has its own replay script (`replay-g17owner.mjs`, project `fitlog_g17o_replay`, ports 61520 to 61529).
- The worktree guard refuses `git -C <main checkout>`; P3 and P3b were run inside the worktree against the shared `main` ref.
- Under load average 15 to 28, three unrelated jest suites timed out once and passed on a re-run.
