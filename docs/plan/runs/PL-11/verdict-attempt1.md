# PL-11 attempt 1 verdict: FAIL (boxes 1 and 3)

Recorded by the attempt 2 implementer from the orchestrator's summary of the verifier's findings. Attempt 1 was handed
back at e214dc8e on plan/pl-11. Box 2 passed.

## Box 1 not met: rate limit

The per-address bucket hashed the full address, so 20 IPv6 addresses in one /64 got 600 answers and an unrelated address
then got 429.

## Box 3 not met: an erased member could go untold

- `forgetRefused` deleted the unsent sets and the pending entry even when the member had left the notice before `erased`
  arrived, so they were never told.
- The same happened on the gate's `unavailable` path after Sign out: the late `onRefused(userId, true)` was dropped.
- Two tests in `erasure-notice.test.tsx` asserted only that the phone was cleared, not that the member was told.

## Retry guidance

1. Key IPv6 callers by their /64, keep IPv4 (including IPv4-mapped) as the full address, put an unreadable header in a
   shared bucket, add a check and a mutation, and state what remains in architecture 003 §4.12.
2. Keep a to-be-told entry until the notice has been shown, and show it when signed out, on both paths.
3. Make the two tests assert the member is told, and add the mutation to `mutate-app.py`.
4. Rerun the replay, `pnpm check`, export and the script tests, and correct the handoff.
