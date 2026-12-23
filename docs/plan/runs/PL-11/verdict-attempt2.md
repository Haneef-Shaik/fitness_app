# PL-11 attempt 2 verdict: FAIL (box 3)

Recorded by the attempt 3 implementer from the orchestrator's summary of the verifier's findings. Attempt 2 was handed
back at 57778622 on plan/pl-11. Boxes 1 and 2 passed; the backend needs no change.

## Box 3 not met: the erased notice could be shown to the wrong person

Account A is refused and unconfirmed. B signs in. A is confirmed erased at the next start. B signs out and the app is
reopened: the signed-out screen says "Your account was erased ... create a new account" to someone whose own account is
live.

## Retry guidance

1. Keep the owed record. Give the late notice its own title and body, true for whoever holds the phone, in English and
   Hindi. Keep "Your account was erased" only for the notice that directly follows the refusal.
2. Add a screen test for the sequence above, update the "does not interrupt another member" test, add a matching
   mutation, and check every other path that can show a late notice.
3. Remove a record marked erased when the gate admits that account (`clear` could run on an open account), with a test,
   and update architecture 003 §3.3.
4. Rerun `pnpm check`, the app mutations, export and the CI script tests, correct the handoff, and have one review pass
   look at the last diff.
