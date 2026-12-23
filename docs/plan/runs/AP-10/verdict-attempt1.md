# Verdict: AP-10, attempt 1 (cd00a379): PASS

_Relayed to the integrator by the coordinator on 24 December 2026. The verifier's full report was not supplied._

Both boxes met. Gates: check, backend (the verifier's own replay) and export pass. All rules ok.

Non-blocking notes:

- A session check that errors or takes over 2 s lets a run continue as the original member.
- A second account that turns Read on can import other apps' weights already on the phone.
- A sync running during account deletion can re-create that account's empty settings key.
- An account erased from another device leaves its choice and record ids on the phone.
- The K-09 Figma frame was not judged (connector limit).
- The offline and cold-start session check is proven by tests only.
