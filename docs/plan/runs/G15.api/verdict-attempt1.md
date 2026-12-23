# Verdict: G15.api, attempt 1 (6ce1f1ab): PASS

_Relayed to the integrator by the coordinator on 24 December 2026. The verifier's full report was not supplied._

All 5 boxes met: AC12; AC27 against a stand-in store adapter; the AC40 races; contract 0.34.0 published with no 20-total quota; `purchase_verified` emitted once. Gates: check, backend (on disposable replays) and export pass. Mutations 39 of 39 caught. Rules ok. The acceptance ledger rows stay open; QA-4 proves them later.

## After the verdict

The branch was then rebased (contract 0.34.0 generated again over 0.33.0) and `[functions.billing-webhook-v1] verify_jwt = false` was added to `supabase/config.toml`, with PL-2's guard narrowed to allow that function. The verifier did not judge this delta. The integrator read it and re-ran the gates on `ee16cca8`:

- The webhook fails closed: with no store adapter it answers `STORE_NOT_CONFIGURED` (503) before reading the body; with one, a notification the adapter does not accept answers 401 before any store read or database call. The signature check itself belongs to the adapter, which does not exist yet (OW-23).
- The guard refuses any other function written as a normal `[functions.<name>]` block. Because it reads the file as text, it misses a block whose header is indented and placed after the webhook's block. The committed `config.toml` has no such block.
