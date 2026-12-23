# AI-3 evidence

## NF-09: accepted status under 1 s server time

`nf09.json`, written by `verify-ai-jobs.mjs` (with `AI3_NF09_OUT` set) on the AI-3 replay on 23 December 2026. The same check
runs and must pass in every run of the suite.

- 40 text requests from one member, each `ai_submit_v1` timed from the Node client to the reply, then cancelled.
- p50 14.7 ms, p95 22.4 ms, maximum 24.6 ms. The check fails if any sample reaches 1,000 ms.
- Where: the disposable replay on the development Mac (Apple M5), over loopback. The time includes the HTTP gateway and
  the whole acceptance transaction (entitlement, consent, open-job limit, allowance seam, money reservation, job row).
- `verify-ai-jobs-replay.mjs` also asserts under 1 s for one text and one photo request with the worker wake switched on.
- Not measured here: ready within 60 s (p95) and terminal within five minutes on staging with a real provider (OW-20).
  The five-minute deadline itself is asserted by the job suite.

## On-device run (Done-when box 4)

23 December 2026, OnePlus CPH2381, Android 14. Release APK built by `scripts/journeys/build-apk.mjs` from `627fadda`
(clean, sha256 `2d147b82ec5c2b3bb3367452f54002460fd4426f831ed5fbc55cc54c7ff15aad`), talking over `adb reverse` to the
disposable AI-3 replay with `AI_PROVIDER=test`. The worker was woken by the database (Vault secrets). Maestro flows in
`flows/`, synthetic member from `tools/device-seed.mjs`.

| Flow | What passed | Captures |
|---|---|---|
| `ai3-1-locked` | No entitlement: locked state and the manual way, no form | `1-locked` |
| `ai3-2-describe` | Permission asked, meal described, review, ticked items confirmed, diary shows 266 kcal (156 + 110), the unsure row not added | `2`–`6` |
| `ai3-3-photo` | Camera permission, one photo taken, sent, reviewed, discarded | not kept (they show the owner's room) |
| `ai3-4-failure-history` | A malformed answer keeps the words and both ways on; history; delete; permission turned off | `9`–`11` |

`device-server-check.json` is what the server held afterwards: two confirmations and exactly two meal items, the failed
analyses as `OUTPUT_INVALID`, one deleted, consent `accepted` then `withdrawn`.

The flows were adjusted while running (screenshot paths, one assertion below the fold, a marker the keyboard
capitalised, the dialog's Delete button). `ai3-1-locked` and `ai3-2-describe` were then run again, unchanged and end to
end, against a fresh replay and a new member with the same APK: both passed, captures `1` to `6` come from that run, and
the server held two confirmations and exactly two meal items (156 and 110 kcal) from one ready analysis. The real-provider
run is OW-20.
