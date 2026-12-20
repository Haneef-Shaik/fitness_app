# G18.api attempt 2 verdict: PASS

Verifier: goal-verifier, 21 Dec 2026, branch plan/g18-api at 6bfd2106. Own disposable replay fitlog_g18_verify2 on 645xx (a scratch copy of the repo scripts with only the port base and project id changed); the shared 55321 stack was never touched; replay containers, volumes and network removed by name.

All four boxes met. Attempt-1 box 4 failure (direct reads of staff-typed ledger text) is closed.

## Box 4 (H1), independent probe
Own script (not the implementer's suite): linked a member by a real claim, seeded a full ledger, then planted a unique sentinel in every text, text[] and jsonb column (every string leaf of snapshots, by path) of every gym* row of the gym. As the linked member through PostgREST I read every public table and view the role can select (48 relations, plus embeds through gyms, gym_plans, gym_roles) and called every public function executable by authenticated that takes no free command or token (30 called, including my_gym_card_v1, gym_account_v1, gym_workspaces_v1, gym_my_invites_v1 and the staff reads, which answered 403).
- Direct reads: every gym ledger table, gym_members, gym_requests, gym_commands, gym_audit, gym_roles etc. answer 0 rows. Only gyms and gym_plans (the gym's business facts) answer.
- Not seen by the member anywhere: notes, tags, external_id, payments.note, adjustments.reason, principal_events.reason, cancel_reason, freezes.reason and decision_reason, visits.reason, receipt snapshot reason and note.
- Seen by the member (all expected): own name, email and notice_version, gym_charges.label, payment, refund and receipt reference and method, plan snapshot fields, gym name, address and contact in the receipt snapshot, plan name and code.
- Positive control: the owner reads 53 sentinel fields including every staff-typed one; the card still holds rows in all nine lists (freezes included).
- Probe sanity: restoring the member branch on gym_payments made my probe report payments.note and reference; restored, back to clean.
- No views or materialized views in public; private is not an API schema; no gym table in a realtime publication.

## reference, method and label
PRD 13.4 lists method and reference among the receipt fields and says the receipt is private to the member and finance staff, so keeping them on the member's own transactions is consistent with the spec. They are free text, so a staff member could type internal text there; the handoff records this and asks G17/G18.app to label the field as visible to the member. Accepted, recorded as residual, not a box-4 failure. gym_charges.label is the plan name or the fixed string 'Opening balance (imported)' at every insert site (checked all six migrations).

## Mutations
Re-ran 21 mutations with the runner's expect logic (own port copy): 21 of 21 CAUGHT, fingerprint equal after each. Includes the member branch restored on payments, freezes, receipts, memberships, visits, a second policy on payments, the register branch, payment note and receipt snapshot strips removed, account read without strip, card without strip, freeze view showing reasons, card without freezes, link tables readable, non-adult accepted, purpose guard variants, claim-time guard, claim-time offboard, ambiguous requeue. The intended check (named in expect) was among the failing checks each time.

## Gates
- pnpm install --frozen-lockfile, pnpm check: exit 0.
- expo export ios and android: ok (output to scratch).
- Fresh replay, all 25 suites: 759 ok, 0 not ok; gym tenancy 354, roles 23, link 49, messages 22; db lint clean; private.contracts matches contract 0.15.0, sha256 d69a6556...be44 as the manifest records.
- Migrations 20261222090000..090300 apply cleanly and sort after main's newest 20261221090000.
- supabase gen types on the replay equals database.types.ts (after formatting normalisation).
- pnpm backend:test against the shared stack was not run (hard rule); the replay run is the substitute, the integrator runs it after applying the migrations.

## Notes
- mutation-checks.txt: the attempt-2 header states the attempt-1 messages results were partly caught through test pollution and Part B replaces them; the attempt-1 section itself carries no marker at its head (low).
- No ledger row changed (G18.api is not a last prover). No status file or GOALS.md edit. No skip, only or eslint-disable added.

## Additional routes checked after the probe
- Personal account export: every gym table is registered in `20261215090200_mb7_export.sql` lines 61-80 with mode `exclude` (gym_members line 61: "staff-only notes are never exported"), so the export builder touches no gym table.
- Notifications: `private.notify` (mb7_inbox_reminders.sql:43-46) is called only from the export jobs (mb7_export.sql:350, 364) with fixed kinds; no gym, freeze or request function calls it, so no staff text reaches `notifications.params`.
- Probe coverage note: receipt `snapshot.note` was null in the seeded row, so my probe did not plant it; that column is covered by the implementer's suite and by the snapshot-strip mutations I re-ran (h1-strip-keeps-receipt-snapshot-text CAUGHT).

## Box evidence (from my own fresh-replay run, 759 ok, 0 not ok)
- Box 1: ok lines for AC07 wrong phone, unverified phone, non-adult, exact 18th-birthday line; AC23 expired token, used token by another account (contact the gym), same-account replay, duplicate identity, row linked elsewhere, rate limit 429.
- Box 2: purpose guard fixture in SQL, "no marketing to a gym-supplied number through the adapter", guard re-run at claim, ambiguous accepted and ambiguous lost both reconcile.
- Box 3: "a link exposes no personal health data to staff", "the claim never writes a personal field into the gym's records", contract check line for 0.15.0.
- Backend gate: replay run substitutes for `pnpm backend:test`; plain `backend:test` on 55321 was not run under the hard rule.
