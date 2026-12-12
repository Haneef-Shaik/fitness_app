# SC-6 verdict, attempt 1: FAIL (goal-verifier, Sonnet)

Branch plan/sc-6-settings-privacy-account, HEAD 00fb9f43.

Boxes 2, 3, 4 met (own emulator run 81 PASS / 0 FAIL, `pnpm check` 3,553 tests, native export, 36/36 guard mutations, licences test).
Box 1 not met: PRD §19.3 says errors include a support reference. Action failures (K-02 password change and session revoke, K-03/K-04/K-06/edit-profile save, export request, K-07b delete) show fixed copy with no reference; only load errors carry one. A denied load shows the generic error, not an unauthorized state.

Retry guidance:
1. Give every action-failure message a support reference (same mechanism as ErrorState/RemoteView), no stack trace or secrets; tests per screen; guard mutations. Add an unauthorized state for a denied load, or justify in the handoff.
2. Tighten J8 (TalkBack): require clickable on each hub row; walk K-02, K-06, K-07/K-07b under TalkBack.
3. J6 at 200%: reach one primary action per screen (e.g. Save preferences, Request export).
4. J9 near-miss check must actually tap Delete, or drop the PASS.
5. Make the K-01 "Account and security" description match what is built.
6. Re-run pnpm check, export, mutations, device journeys; record the new APK sha.

Open and not blocking: zip manifest checksums (S8), store.clear / SQLCipher file (S8), K-08 read-only (no AI-consent write RPC).
