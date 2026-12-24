# MB-1.google · verdict, attempt 1 · pass · 24 December 2026

Verified on `main` at a70c4be7 against the card reworded by OD23-GOOGLE (four boxes). Recorded by the orchestrator from the
verifier's verdict.

| Box | Met | Evidence |
|---|---|---|
| OAuth for sign-in; native credential source for linking only | yes | 104 of 104 related tests; 13 mutations each failed a named test. One mutation survived (`offered.includes('google') &&` to `true &&`) without exposing a button |
| Dependency declared, `pnpm check`, no secrets | yes | `pnpm check` in a clean clone (412 suites, 7292 tests), Android and iOS export, secret scan of the added lines |
| Dev build signed from the environment's keystore | yes | 14 of 14 build-script tests, 329 journey script tests; no new Gradle build (the 20 December record predates OAuth) |
| `config.toml` Google section | yes | 22 config tests; a disposable replay passed the provider suite (17 checks) and all 6 MB-1 suites |

Not run: any device journey (OW-24) and `pnpm backend:test` on the shared stack.
