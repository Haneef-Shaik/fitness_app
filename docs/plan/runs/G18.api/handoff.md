# Handoff — G18.api · Adult gym linking and purpose-aware utility messages        attempt 1 · plan/g18-api · HEAD is in the final block

**Outcome claimed.** An adult can be invited by phone from the gym register, verify the addressed number with a sign-in code, claim the invite once and open a member card that holds no staff-only text (H1). The messaging adapter (templates, purpose guard that fails closed, dispatch committed before any provider call, reconciliation of ambiguous results, deduplicated status events) is built against a capturing TEST provider only: no real provider, account, send or cost exists. Contract 0.14.0 is published. All four boxes are met on a disposable replay of main plus the three new migrations (synthetic data, local only). Nothing was applied to the shared 55321 stack: the integrator applies the migrations.

Honest note on order: the SQL was written first and the suites after (as G17.api did). The evidence that the suites can fail is `docs/evidence/G18.api/mutation-checks.txt` (105 guard mutations in the runner). Exact record: the full pass of 102 ended "101 of 102 caught"; the one miss, `link-events-editable`, was a bad mutation (a test helper re-enabled the trigger it disabled), so it was redefined and re-run (caught, appended to the same file). A second pass of 10 (every H1 mutation, the payment-note one and three new box-3 mutations) ran against the final suites, all caught. Each mutation is restored and fingerprint-checked. An earlier first pass had found 14 guards no test noticed; checks were written for those (see "Traps hit").

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| AC07 and AC23: a wrong phone, a non-adult, a replayed or expired token, a duplicate identity and an already-linked claim are each rejected or routed idempotently (tests) | yes | `scripts/backend/verify-gym-link.mjs`, 46 checks. Wrong phone (`phone_mismatch`, register phone and invite recipient compared separately), unverified phone, non-adult (and the exact 18th-birthday line, both sides), expired token (marked expired, replacement works), revoked/used token, same account replay (`already_linked`, one event, also two parallel claims), another account on a used code (`contact_gym`, nothing disclosed), duplicate identity, row linked elsewhere, archived row, offboarded gym, padded code, rate limit (11th refusal answers 429, per account, 15-minute window, counts real-code refusals and guesses). |
| The messaging purpose guard fails closed (no marketing to gym-supplied numbers), and ambiguous provider results reconcile (tests) | yes | `verify-gym-messages.mjs`, 22 checks; the 20-row fixture `packages/domain/fixtures/message-purpose.v1.json` is run through the SQL guard and the TypeScript reference `messagePurposeDecision` (`gymLink.test.ts`). The guard runs at enqueue, with the template class, and again at claim. Ambiguous answer accepted: held, never claimed, reconciled by key to `sent` with one capture. Ambiguous and lost: held until the minimum age, requeued under the same key, sent once. Lost worker: held after five minutes (and not before). Attempt bound holds across requeue. |
| A link exposes no personal health data to staff (test), and the contract is published (SP3) | yes | "a link exposes no personal health data to staff: after a real claim every staff role reads none of the member's records or profile" and "the claim never writes a personal field into the gym's records" (verify-gym-link); the AC09 tripwire in `verify-gym-tenancy.mjs` (354 checks) still passes. Contract: `packages/domain/src/gymLink.ts`, version 0.14.0, snapshot `packages/domain/contracts/0.14.0.json`, `private.contracts` matches (`fresh-replay-run.txt`). Real server answers (22 samples: every claim reason, lookup, preview, send and revoke results, list, messages, card, unlink, opt-out) are captured by `scripts/backend/capture-g18-samples.mjs` into `packages/domain/fixtures/gym-link-samples.v1.json` and parsed against the schemas in `gymLink.test.ts`. |
| H1: a linked member cannot read staff-only notes, tags or `external_id` on their own gym record through `register_read` or any other member-callable route (test, mutation-checked) | yes | `register_read` is staff-only; `gym_read` and `plans_read` moved to the definer helper `private.gym_linked_member`. verify-gym-link H1 checks: direct read by any column list, a sweep of every readable table (with a seeded ledger, and asserting real rows in memberships, charges, payments, receipts, visits and freezes) and every member-callable read RPC for the planted text, the card, `gym_account_v1`, a person who is both staff and the linked member, and positive controls (staff do see the fields). Mutations `h1-*` (policy restored, extra policy, card strips removed, account strip removed) are all caught. |

## Acceptance evidence
G18.api is not the last prover of AC07, AC10 or AC23 (G18.app, G20 and G23 follow). No row of `docs/plan/ACCEPTANCE.md` was written.

| Ledger row | Run | Result | Evidence | Row written here? |
|------------|-----|--------|----------|-------------------|
| AC07 (API level: verified-phone claim, wrong phone, non-adult) | fresh 644xx replay of main plus G18.api migrations, 2026-12-21 | pass | verify-gym-link | no |
| AC23 (API level: replay, expiry, duplicate, linked) | same | pass | verify-gym-link | no |
| AC10 (dispatch adapter only; the D-7, D-3, D0, D+3 schedule is G20's) | same | pass for the adapter | verify-gym-messages | no |

## Gates
- `pnpm check` exit 0 (coverage ratchet, touched-format, typecheck, lint, tests, plan build check). Domain coverage: lines 97.5, branches 94.3, functions 97.7 (floors 95, 92, 95); `gymLink.ts` is at 99.6 / 100 / 100.
- `node --test scripts/backend/*.test.mjs`: all pass (includes `replay-g18.test.mjs`, 7 tests).
- `node scripts/backend/check-sql-sources.mjs`: 3 new migrations, 49 unchanged.
- Fresh replay, `pnpm backend:test:replay-g18` (`docs/evidence/G18.api/fresh-replay-run.txt`): 25 suites plus lint plus contract check on the final HEAD; the result line is the last but one line of that file.
- `supabase db lint` on the replay: clean (plpgsql_check found three warnings in my first drafts; fixed).
- `expo export` (iOS and Android) after the `database.types.ts` change: exit 0.
- Not run: plain `pnpm backend:test` (it targets 55321, which must not be touched; the integrator runs it after applying the migrations). `verify-gym-link` and `verify-gym-messages` are NOT in that chain on purpose: they need the replay's extra fixed test numbers (see decisions).

## Inherited and used
G17.api (register, finance, G17 offboarding guards, MB-7 registry), G13.test (fixed test OTP flow, adapted: see decisions), AP-2/main contract 0.13.0, `gym_commands` replay table, `private.actors`, `gym_audit`.

## Mutation checks
`node scripts/backend/mutate-g18.mjs <replay dir>`, output in `docs/evidence/G18.api/mutation-checks.txt`. Every mutation edits one guard on the replay (function text, policy, grant, constraint or trigger), runs the suite that must notice and needs a `not ok`. After each one a fingerprint of every G18 function (text and grants), policy, trigger, constraint and private-table grant must equal the starting one. Result line is at the end of that file. Weakness I know of: "caught" means any `not ok`, not the intended test by name (the output prints the failing names so a reader can check; an `expect` field per mutation is a follow-up).

## Review findings
Three sub-agent reviews (code, security, test audit) ran on the diff. Fixed in this attempt: unlink from an offboarded gym (the g17 guard allowed only a link-only change; revision bump removed), payment `note` on the member-callable `gym_account_v1`, attempt bound across an ambiguous requeue (`RETRIES_EXHAUSTED` at claim), lock order dispatch-then-invite in the invite command (worker and sync trigger take the same order), padded token length bound and per-account serialisation of the claim gate, non-numeric `expectedRevision` is 422, invite body dropped in every final state (trigger), MB-7 registry rows for the message tables and an accurate `gym_invites` reason, plpgsql lint, and 12 new checks plus 14 mutations for the test audit's gaps.

### Left open (not fixed)
| Severity | Finding | Why left |
|----------|---------|----------|
| high, left on purpose | A linked member can still read staff-typed text in payments (`note`), adjustments, principal events, memberships (`cancel_reason`), visits and freezes by reading those tables directly (`gym_record_read` policy, table-wide select grant). The card and `gym_account_v1` drop the payment note; the other fields and the direct table reads remain. | Outside the literal H1 wording (register notes, tags, external ID) and the same as G17.api finding F9. This code predates this diff (the G17.api F9 finding, policy `gym_record_read`) and is outside box 4's wording (register notes, tags, external ID); I did not widen the goal. I fixed what the card and `gym_account_v1` return. Closing the rest needs a per-field decision and moving members to the card only (column grants would break the per-role matrix that reads these tables). Owner: G18.app with the app move below, or a small S2 follow-up. |
| medium | Consent evidence: `gym_link_events` is registered `keep` through erasure, and `noticeVersion` is only length-checked (1 to 40). R-4 and DEC-04 are open. | A product and counsel decision; the registry text names the table as kept. |
| medium | Phone numbers live in `message_dispatches.recipient`, `gym_invites.recipient_phone` and `test_provider_messages` with no retention clock (registered now, kept with the gym record). Non-invite bodies keep amounts and dates. | Retention periods are a counsel decision (DEC-04). |
| medium | No send cap per gym, actor or recipient, and `gyms.name` is free text in the invite template. Latent: only the test provider exists. | Add caps and a name filter before G23 wires a real provider (OW-11). |
| low | `webhook_events` records an event before the dispatch state is known, so a provider retry of an ignored early event is deduplicated; unknown dispatch ids insert rows without bound. | Event processor has no caller yet (signed webhook function is G23). |
| high (test audit #2), left on purpose | The mutation runner counts a mutation as caught on any `not ok`, not on the intended check by name. | Adding an `expect` field to each of 105 mutations is mechanical but large; I read the failing names for the H1, box-3, guard and reconcile mutations (they are printed in the evidence file) and they are the intended checks. |
| low | A late provider "failed" for a message already `sent` marks the invite `failed` (not claimable until staff resend). | Judgement call, documented; staff can resend at once. |
| low | Opt-out is honoured at enqueue only while the member is linked, but at claim always. | Behaviour choice for G20 (receipts and renewals). |
| low | Token hash is unsalted sha256 of a 60-bit code; rate limit is per account only. | The verified-phone binding limits what a leaked hash gives. HMAC with a server secret needs a secret store. |
| low | `message_render` replaces placeholders in sequence; `gym_invite_command` answers 22023 for a command id of another gym; `my_gym_card` does not check `archived`; staff read `linked_user_id` in the register. | Hardening, no privacy path reaches health data. |

## Left undone (not this goal)
- AC10 renewal scheduling (D-7, D-3, D0, D+3 in gym hours) is G20's. Only the dispatch adapter and the `renewal`, `receipt`, `exit_followup` templates exist.
- The signed `messaging-webhook-v1` Edge Function and any real provider wait for G23 / OW-11. The SQL event processor (`message_status_event_v1`) is built and tested.
- Spend and budget caps are not built (the test provider costs 0 and no other provider is accepted by a table check).
- Hindi templates are skipped (the owner said Hindi comes after the whole app).
- The scheduler for `gym_retention_sweep_v1` is still open from G17.
- Invites and messages are not part of the gym export (they hold a number and a token hash, not the gym's records).

## Found for other goals
- G18.app / S5: the member app must move off direct `gym_members` reads, now answered empty. `apps/mobile/src/shell/access.ts` `loadGymAccess` (reads `gym_members` by `linked_user_id`), `apps/mobile/src/data/gym-api.ts:38` (`select('*')`) and `WorkspaceScreen.tsx:22` must use `gym_workspaces_v1` and `my_gym_card_v1`. Invite entry uses `gym_invite_lookup_v1` and `gym_invite_claim_v1`; permissions use `gym_utility_set_v1` and `gym_unlink_v1`. Staff use `gym_invite_preview_staff_v1`, `gym_invite_command_v1`, `gym_invites_v1` and `gym_messages_v1`.
- G20: call `message_enqueue_v1` (service role) with a stable `p_logical_key` per gym, member, membership, purpose and offset; the worker is `message_claim_v1`, the provider call, then `message_report_v1`.
- G23 / OW-11: real provider adapter, signed webhook, reconcile job calling `message_reconcile_v1`, and the send caps above.
- Integrator: after applying the three migrations to 55321, run `pnpm backend:test`; the tenancy and roles suites were edited (below) and need the new RPCs present.

## Requests for other lanes' files
- S5: the three app files above (listed, not edited).
- None for S7 or S4 files.

## Decisions forced
1. Invite lookup and claim need an authenticated active account; there is no anon surface. Refusals are returned values (not errors) so they commit and are counted; the 11th refusal in 15 minutes answers 429 `claim_rate_limited`.
2. A claim reply for a used code is the single answer `contact_gym`; it says nothing about whom. The claim's audit row uses the system actor `00000000-0000-4000-8000-00000000a001`, so the owner's audit shows that a link happened, not which account.
3. Token: 12 characters from a 32-letter alphabet without look-alikes (60 bits), shown `XXXX-XXXX-XXXX`, stored as sha256 only, 7-day life, one live invite per member, 24-hour resend cooldown.
4. Test numbers: G13.test's fixed numbers (`9155501000xx`) fail the register phone rule `^\+91[6-9][0-9]{9}$`. The disposable replay's own copy of `config.toml` adds `916000000101` to `106` with the same fixed code. The committed config, `check-auth-config` and 55321 are untouched.
5. H1 shape (003 §6): the linked-member branch of `register_read` is removed. The member reads their own card with `my_gym_card_v1`, which is `gym_account` minus notes, tags, external ID, the payment `note`, `requests` and `creditLabel`, plus the gym and the member's own permissions.
6. Existing tests were tightened, not weakened: `gym-permissions.v1.json` member access to `gym_members` is now `none`; `verify-gym-roles` now asserts the register is empty for a linked member (a stricter check) and that the card route is live then dead after session revocation; the AC09 profiles allow-list gained `gym_invite_claim` (it reads only the caller's own birth date and time zone); the new RPCs joined the permission fixture and `rpcArgs`.
7. Utility opt-out (`gym_utility_set_v1`) and unlink (`gym_unlink_v1`) were added for N-05; there is no health switch.
8. A claim never copies a profile field into the register; the register row differs after a claim only in the link, revision and time.

## Traps hit
- SQL `authorization` is a reserved word (column renamed `basis`); `text[] || 'literal'` is a malformed array (use `array_append`); a plpgsql variable named like a column is ambiguous in `on conflict`/returning (`did`).
- The replay config's test-number block must be inserted after the line-anchored `[auth.sms.test_otp]` header; a comment contained the same text and broke the TOML.
- The g17 `guard_gym_writable` trigger lets a `gym_members` update through on an offboarded gym only when nothing but the link (and time) changes: a revision bump in unlink blocked a member from withdrawing.
- `profiles.date_of_birth` is not null, so the claim's "no birth date" branch is unreachable defence in depth (the suite asserts the constraint instead of a mutation). A claim by anon is refused twice (no grant, and the active-account gate), so the anon grant mutation is caught by the grants check, not by a call.
- The first mutation pass left 14 guards unnoticed (card strips, invite recipient compare, archived and offboarded claim gates, audit actor, already-linked send guard, list role, enqueue and claim grants, table grants, append-only events). Each got a real check, then re-ran caught.
- The RTK hook rewrote `grep -c` into a listing; `awk` was used for counts.
- The harness refused the literal P3 and P3b commands (they run git in the shared checkout from an isolated worktree). I ran the in-worktree equivalent `git grep ... main -- ...` (P3: exit 1, P3b: exit 0). P1 exit 1, P2 exit 0, P4 `state Done`, P5 exit 0. The override text was supplied to the security reviewer regardless.
