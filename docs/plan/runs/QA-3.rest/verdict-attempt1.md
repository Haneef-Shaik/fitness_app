# QA-3.rest verdict, attempt 1: fail (20 Dec 2026)

Verifier re-ran every gate, six replay suites on its own project (634xx) and the mutants; all held.
Phone re-runs on a clean build of c33229e8: journey SN (AC15) and RM (Reduce Motion) passed, settings restored.

Box 1 met. Box 4 met (with the caveats below). Boxes 2 and 3 not met:

1. **Box 3, method wrong.** README "Cold start" and the handoff say the probe is the view-tree test
   (`actionable()` = Train). `scripts/journeys/run.mjs` actually uses a screenshot-size test
   (>= `DRAWN_MIN_BYTES`, 100000 bytes). The DS-6 splash screenshot is about 103 KB, so the probe fires on
   the splash on build 676194c9 (f8/f9 invalid); the old build's blank spinner frames were 28 to 47 KB. The
   figures on 3a472a9e (n=30, p50 4.54 s / p95 4.69 s reference; p50 3.91 s / p95 4.26 s direct) are real.
   Fix the README, handoff and the stale header comment in `cold-start.mjs`.
2. **Box 2, TalkBack.** Sign-in, logging a set, the rest timer and focus order not driven, no names/roles
   or event log, yet the row says Pass. TalkBack is allowed (OD19-TB), so the card's fallback does not apply.
3. **Box 2, contrast.** The logger is not measured and control borders and non-text pairs (3:1) are not
   measured; `contrast.mjs` is text only. Not recorded as a finding with a reason.
4. **Box 2, keyboard.** Card says a `generate_link` recovery link; the run used the PKCE mail link. The
   reason is only in a code comment and a Limit column under a Pass label.
5. **Scope.** App source under `data/`, `shell/`, `features/auth` changed in an S7 goal and is not listed
   under "Requests for other lanes' files" in the handoff.
6. Notes: `pnpm backend:test` is the integrator's gate; the live-lease second-worker guard has no mutant.

Retry guidance: fix 1 first; drive TalkBack through the listed screens with names, roles, focus order
(event log if the phone gives one; otherwise an accepted finding with the real reason and a QA-4
owner, never labelled Pass); measure the logger and control borders or record them as accepted findings
with reasons; generate the recovery link by `generate_link` and open it by adb view intent, or record the
PKCE-only reason as a finding; list the app changes under other lanes; add a mutant for the lease guard.
