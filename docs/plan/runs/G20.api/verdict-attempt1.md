# Verdict: G20.api, attempt 1 (plan/g20-api @ dd4f654e)

```json
{
  "goal": "G20.api",
  "attempt": 1,
  "verdict": "pass",
  "boxes": [
    {
      "box": "AC10: one logical dispatch per due key, within 09:00–20:00 gym time; replays send nothing twice; invalidated reminders are suppressed (tests)",
      "met": true,
      "evidence": "verify-gym-renewals.mjs 31 ok, 0 not ok, on a fresh replay and twice more on a second one; window, dedupe and suppression mutations caught by named checks. Own probes: 16 concurrent fleet and per-gym sweeps plus 10 claimers gave 24 keys and 24 provider messages, failedGyms 0; sweeps racing claimers gave one dispatch and one message per key; Asia/Kathmandu sweep at 09:59:59/10:00/19:59:59/20:00 queued 0/1/1/0 and the gate gave DEFER/send/send/DEFER; real clock at local hour 8/9/19/20 sent 0/1/1/0; queued then offboarded, closed, opted out or renewed sent nothing; transient and ambiguous retries never sent twice. 36 of 36 selected mutations (incl. both contactAllowed sources and anon grants) caught, fingerprint restored."
    },
    {
      "box": "The Jan 31 → Feb 28 inclusive example and its reminder dates match finance, and the 4 verified / 2 false alarm / 4 unknown example gives 4/6 precision (tests)",
      "met": true,
      "evidence": "verify-gym-renewals.mjs: a real term sold 2027-01-31 stores ends_on 2027-03-01 with reminders 21 Feb, 25 Feb, 28 Feb, 3 Mar; 8 fixture cases run through private.membership_end. verify-gym-retention.mjs 27 ok: the AC41 check gives 4/6 = 66.7%, coverage 6/10 through gym_alert_precision_v1. Mutations renewal-due-from-exclusive-end and precision-counts-unknown caught."
    },
    {
      "box": "Owner alerts expose no training, nutrition or body detail (test), and the contract is published (SP3)",
      "met": true,
      "evidence": "verify-gym-retention-privacy.mjs 8 ok; the sentinel check is proven able to fail (alert-json-carries-name). Its 'operational tables only' check is vacuous (line 223 uses Postgres \\m \\M in a JS RegExp), so that claim was verified by grep: no health table is named in either G20 migration. Own probe: of anon/stranger/member/desk/revoked/manager/owner only owner and manager got 200 on the 5 user routes, none on the 2 sweeps; no planted sentinel in any route answer (owner positive control covered name, notes, tag); member card and visits held no notes, tag or external id; the 4 new tables are closed. Contract 0.17.0: never on main or origin/main; one added manifest entry vs main; sha256 a4c069ee...f11a7 matches the file; private.contracts matches on the fresh replay; database.types.ts identical to a fresh generation. Gates: pnpm check exit 0, backend unit 272/272, check-sql-sources ok, expo export ios+android exit 0, merge into main 501d4717 clean (typecheck, 326 domain tests). Backend gate substitution: pnpm backend:test targets the shared 55321 stack and was not run; instead a disposable replay (ports 6524x, removed) ran all 31 replay suites, db lint, logging, set-merge, history, body, inbox. Not run: verify.mjs (hardwired to 55321), verify-fixtures, verify-body-fixtures; verify-photos fails there with 503 because storage is excluded."
    }
  ],
  "ledger": [
    {
      "row": "AC10@MS-6",
      "ok": true,
      "note": "not the last prover (G23 follows); ACCEPTANCE.md not in the diff"
    },
    {
      "row": "AC11@MS-6",
      "ok": true,
      "note": "not the last prover; row unchanged"
    },
    {
      "row": "AC36@MS-6",
      "ok": true,
      "note": "not the last prover; row unchanged"
    },
    {
      "row": "AC41@MS-7",
      "ok": true,
      "note": "not the last prover; row unchanged"
    }
  ],
  "gates": {
    "check": "pass",
    "backend": "pass",
    "export": "pass",
    "journeys": "n/a"
  },
  "rules": {
    "scope": "ok",
    "quality_bars": "ok",
    "secrets": "ok",
    "strings": "ok",
    "invariants": "ok",
    "status_files": "ok"
  },
  "problems": [],
  "retry_guidance": "Pass; follow-ups, none blocking: (1) Medium: verify-gym-retention-privacy.mjs:223 never matches; use \\b, add a positive control with the same regex, and filter gym tables that have an owner column if needed. (2) Medium: a freeze approved after a reminder was queued is order-dependent; if the claim runs before the next sweep, renewal_gate returns FROZEN before its stale-date DEFER and D-7 stays suppressed although the end date moved (observed; sweep-first reschedules). PRD 14.2 reschedules unsent offsets. 20261224090100 lines 72 and 146-150: DEFER on a stale end date before judging FROZEN. (3) Medium: a renewal sold by mistake, swept, then cancelled leaves the original term's four reminders void RENEWED for ever (observed; lines 64-66). Under-sends only. (4) Medium, the open fleet-lock item, breaks no box: a sweep blocked past the 8s statement timeout returned 57014, which 'when others' does not catch, so a long fleet call rolls back whole and queues nothing; G23 must call once per gym. (5) Low: the WORKER_LOST update in message_claim has no skip locked, so the gate's now() can age by a lock wait (4s observed). (6) Integrator: apply the two migrations to the shared stack and run pnpm backend:test. Verified-phone dependencies: opt-out (gym_utility_set_v1) needs a linked member and linking needs a verified phone, so an unlinked member cannot opt out and reminders go to the register number; praise and streak alerts need a linked member; in a partial-coverage gym absence alerts cover linked members only; message_enqueue uses phone_confirmed_at only to label recipient_source; NO_PHONE and PHONE_CHANGED use the register phone; the suites make linked members with test phone accounts."
}
```

G20.api attempt 1 passes all three Done-when boxes, with one vacuous test check, two reminder-rescheduling gaps and a fleet-sweep time limit left as non-blocking follow-ups.
