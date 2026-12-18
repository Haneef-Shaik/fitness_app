# G13.test attempt 2: verifier verdict (fail), 18 Dec 2026

Branch plan/g13-test-signin, HEAD 0a9f245d. Boxes 1, 2 and 4 met; box 3 not met.

- Box 4 (bundle scan, pnpm check, backend chain): met. pnpm check 0 (216 suites, 4145 tests), export and bundle scan clean with a positive control, replay chain 33 passed, 0 failed, 3 skipped (verify, verify-photos, verify-inbox are left for the integrator on the shared stack). The 55321 incident (an early run of the new runner ran verify.mjs there) is fixed: the runner refuses any directory but the G13 replay, mutation-checked; the shared stack still has 46 migrations.
- Box 1: met (M8, a production-guard negative control with no test, survives; not blocking).
- Box 3: not met. (1) phone_provider_disabled has no journey in en or hi, though it is reachable on a replay with `[auth.sms.twilio] enabled = false`; Jest only is not enough for a reachable state. sms_send_failed as Jest only is accepted (a real Twilio call). (2) Committed captures show typed test numbers (J2-rate-limited, J7-hi-rate-limited, likely every capture with the number field filled), against the README's own claim that none do; the leak scan skips .png. (3) The journeys ran as two runs (J7 fixed in a script-only change); the next run should be one pass.

Attempt 3 guidance: add the phone_provider_disabled journey in en and hi on a disposable replay copy; retake every capture that shows a typed number or code (capture before typing, or mask), delete the old PNGs, fix the README claim, add a check or state plainly that images are not scanned; re-run the whole journey set once, in one pass, below load 8; add a test for M8. The full backend:test on 55321 is the integrator's step.
