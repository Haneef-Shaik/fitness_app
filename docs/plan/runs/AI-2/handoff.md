# Handoff — AI-2 · Food-AI accuracy harness        attempt 2 · plan/ai-2 · code at 9a7533f9 + the fix after it

## What attempt 2 changes
Verifier, attempt 1: portion error was averaged over each model's own comparable answers, so a worse model whose hard
answers used "katori" showed a lower portion error. Fixed:

- "Models side by side" now has a portion-error table per input kind and dish class, over only the meals where every
  model's answer can be compared, with that meal count (`-` when 0).
- The per-model column is headed "portion error, own answers (n): not comparable across models", and the report says the
  figures from there down do not rank the models.
- Protocol steps 6 and 8 tell the owner to compare models from the side-by-side tables only.
- Tests: the inversion case (own answers 20.7% over 3 meals against 2.0% over 1; side by side 1.0% against 2.0% over the
  one shared meal), the zero-meal case and the protocol steps. The fixture report's own inversion (8.0% against 0.0%)
  now reads 0.0% against 0.0% over 1 shared meal.

**Outcome claimed.** One command scores two or more models against weighed meals, per nutrient and per dish class, under a
spend cap; it is proven with stand-in providers and a fake provider API. No real model has been called.

The card split (OD23-AI2) is on `main` (d591c1b0); its one box is below. `main` has moved on since this branch was cut;
it changes nothing under `supabase/functions/`, `scripts/food/` or `scripts/backend/mutate-ai1.mjs`.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| A re-runnable script and a weighed-meal protocol produce the error per macro and per dish class for two or more models, proven on a fixture set with stand-in providers, in docs/evidence/AI-2/; the measured table from real models is OW-22 | yes | `node scripts/food/ai-eval.mjs` writes `docs/evidence/AI-2/fixture/report.md` (test "the committed fixture report is what the script produces now"); `docs/evidence/AI-2/weighed-meal-protocol.md`; `node --test scripts/food/ai-eval.test.mjs` passes 43 of 43; `mutations.txt` and `red.txt` beside them |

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
| Standard | `pnpm check` (at 896bb4d8) | exit 0: 6701 mobile tests passed; domain, plan and content suites 0 failed (content includes the harness tests); formatting verified on 10 touched files; plan.json matches |
| Backend unit tests | `node --test` on the 31 `scripts/backend/*.test.mjs` files that never mention a database or stack, plus `ai-gateway.test.mjs` | 249 passed, 0 failed (at 4c10730d; attempt 2 changes nothing they cover) |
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
20 guards broken one at a time, each caught by a test: see `docs/evidence/AI-2/mutations.txt`. They include the spend cap,
unknown-is-not-zero on both sides, model failures, real mode without a key, stale answers, photo metadata, rotation, the
Git-folder refusal, the run lock and the production model pin.

## Review findings left open
Three Sonnet reviews ran (code, security, tests). All high and medium findings are fixed; the portion-error part that
attempt 1 left open is fixed in attempt 2. The attempt 2 change is small and was not given a fresh sub-agent review.
Left, all low:

- the side-by-side portion table is often empty when models answer in household units; it then says so with 0 meals.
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
