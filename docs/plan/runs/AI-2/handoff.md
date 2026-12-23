# Handoff — AI-2 · Food-AI accuracy harness        attempt 1 · plan/ai-2 · code at the commit before this file

**Outcome claimed.** One command scores two or more models against weighed meals, per nutrient and per dish class, under a
spend cap; it is proven with stand-in providers and a fake provider API. No real model has been called.

The box below is the one the coordinator gave for the split card (OD23-AI2). The card on `main` still showed the two old
boxes when this was written, so the split must land before verification reads the card. `main` had moved on since this
branch was cut (PL-10, AP-12); among the paths the harness uses, only `package.json` differs.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| A re-runnable script and a weighed-meal protocol produce the error per macro and per dish class for two or more models, proven on a fixture set with stand-in providers, in docs/evidence/AI-2/; the measured table from real models is OW-22 | yes | `node scripts/food/ai-eval.mjs` writes `docs/evidence/AI-2/fixture/report.md` (test "the committed fixture report is what the script produces now"); `docs/evidence/AI-2/weighed-meal-protocol.md`; `node --test scripts/food/ai-eval.test.mjs` passes 40 of 40; `mutations.txt` and `red.txt` beside them |

The fixture numbers are invented and measure no model. The report says so at the top.

**OW-22 is one command** once a key exists (protocol step 5):
`node scripts/food/ai-eval.mjs --real --meals ~/fitlog-meals/meals.json --cap-usd 5`, with `AI_PROVIDER_API_KEY` in the
environment. It compares `claude-opus-5-6`, `claude-sonnet-5-6` and `claude-haiku-5-5` at the prices in
`docs/evidence/AI-1/model-check.md`.

How it works: each call goes through the AI-1 gateway with the AI-3 prompt, schema and parser. The one change to deployed
code is an optional `model` argument on `createAiGateway`; `createAiGatewayFromEnv`, which the functions use, does not
take it, so the pin is unchanged. The one source mutation in `scripts/backend/mutate-ai1.mjs` that matched the old line
was updated to match the new one. All 17 of its source search strings were checked against the files; the mutator itself
was not run, because it needs its replay database.

## Acceptance evidence
| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| DEC-08 | fixtures, 24 Dec 2026 | open: no measured quality, vendor DPA or chosen cap | `docs/evidence/AI-2/` | No. OW-22 has what is left |

## Gates
| Gate | Command | Result |
|------|---------|--------|
| Standard | `pnpm check` (at 4c10730d) | exit 0: 6701 mobile tests passed; domain, plan and content suites 0 failed (content includes the harness tests); formatting verified on 10 touched files; plan.json matches |
| Backend unit tests | `node --test` on the 31 `scripts/backend/*.test.mjs` files that never mention a database or stack, plus `ai-gateway.test.mjs` | 249 passed, 0 failed |
| Backend, the rest | `pnpm backend:test` | **not run**: its verify scripts use the shared 55321 stack, which this task must not touch, and the other unit-test files mention a database. No SQL or database code changed |
| Mobile export | not applicable | no file under `apps/mobile/` changed |

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| AI-1 | the gateway reserves the dearest cost before a call and settles the real one | yes, reused with an in-process ledger |
| AI-1 | the key is sent only to the fixed address, with SDK logging and tracing off | yes; the SDK sends it as a bearer token |
| AI-3 | the parser's shape is the `@fitlog/domain` contract | used through `parseProposal`; `ai-worker.test.mjs` passes |
| MB-6 | `image-check.ts` refuses any metadata | yes, used as the last check on every photo sent |

## Mutation checks
19 guards broken one at a time, each caught by a test: see `docs/evidence/AI-2/mutations.txt`. They include the spend cap,
unknown-is-not-zero on both sides, model failures, real mode without a key, stale answers, photo metadata, rotation, the
Git-folder refusal, the run lock and the production model pin.

## Review findings left open
Three Sonnet reviews ran (code, security, tests). All high findings are fixed, and all medium ones except one part:

- medium, partly fixed · `report.mjs` · the nutrient errors are now compared per dish class over shared meals, but portion
  error is still per model over its own comparable answers. Which answers have a comparable unit differs by model, so a
  shared set would often be empty. n is shown beside it.

Low:

- `report.mjs` · the median and p95 times include each model's first model-list check.
- `report.mjs` · the under-50-meals warning counts meals, not photographed meals.
- `report.mjs` · for a class with one meal, the mean error and the ratio together reveal that meal's weighed value. The
  report holds no meal text, photo or food name.
- `run.mjs` · the saved-answer hash leaves out the adapter's effort setting and photo prompt (`anthropic.ts`).
- `photo.mjs` · a JFIF thumbnail or ICC description would pass, as it does in the server's own upload check.
- `ai-eval.test.mjs` · no test sits exactly on the cap or on 2048 pixels. The answer date is in UTC.

## Left undone, and why
- No real provider call: no key, by decision. The first OW-22 run is also the first time the real API sees these requests,
  including whether the two cheaper models accept the gateway's effort and schema settings. A refused call costs nothing
  and the script says to check the request.
- The photo conversion commands were checked on macOS 27.2 with test pictures, not with a real iPhone photo.
- Neither the IFCT 2017 tables nor any packet label was checked here. The protocol therefore tells the owner what to look
  for (kJ, carbohydrate without fibre) and does not state what a source contains.
- The human correction rate (PRD 10.3) needs a person. The script writes `review.txt` for it; protocol step 7.
- The harness compares whole meals, so a dish class's error comes from the meals given that class. The protocol asks for
  at least 5 single-dish meals per class.

## Found for other goals
- OW-22: the DEC-08 row's last prover is now OW-22, not AI-2.

## Requests for other lanes' files
None. `scripts/food/ai-eval/photo.mjs` imports `apps/mobile/src/data/jpeg-orientation.ts` (read only, unchanged).

## Decisions forced (for the tracker decision log)
- The comparison is over whole meals, not dish by dish, so no dish name has to be matched.
- A meal file inside any Git folder is refused for a real run.
- A real run stops after six failed calls in a row.

## Traps hit
- `sips` keeps a photo's EXIF, and on a rotated photo keeps the orientation note without turning the pixels. Quick Look
  (`qlmanage -t`) turns them.
- The pinned SDK sends the API key as `Authorization: Bearer`, not `x-api-key`.
- The tests sit in `scripts/food/`, so `content:test` runs them in `pnpm check` with no `package.json` change.
