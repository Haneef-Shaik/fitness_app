# G13.test attempt 1: verifier verdict (fail), 18 Dec 2026

Branch plan/g13-test-signin, HEAD a146dd68. Boxes 1 and 2 met; boxes 3 and 4 not met.

- Box 1 (config, guards): met. check-auth-config passes, `--production` refuses test numbers, 5 of 6 mutants caught (M6, a widened allow-list, survived and is weak).
- Box 2 (integration tests): met. 26 sign-in checks on a fresh replay. The attempt cap and 5-minute code life cannot be enforced by local GoTrue, so the app enforces them; accepted as documented. Email codes live 1 h locally.
- Box 3 (journeys, every error state): not met. Hindi lacks expired, rate-limited and wrong phone password. Neither language runs sms-failed, phone-off, phone-not-verified or code-format on a device. The Hindi Jest test only checks that strings differ from English.
- Box 4 (bundle scan, pnpm check, pnpm backend:test): not met as evidenced. Scan and check pass (positive control refused). The full backend:test was not run (Docker went down for the implementer; the verifier may not run it on 55321).

Retry guidance: add the missing error states to the device journeys in both languages (or, where a state is unreachable on the replay, say why in the evidence README and render each state in Jest in en and hi); re-record with run commit, APK sha and device; run as much of the backend chain as possible on a disposable replay (including backend-ci lint); the integrator runs the full backend:test on 55321 after the owner restarts that stack; add the decision-log note (app-only attempt cap and code life locally; carry provider cap, hosted otp_expiry 300 s and max_frequency 60 s into G13).
