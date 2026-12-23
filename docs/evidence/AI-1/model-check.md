# AI-1 · the pinned model against the provider's current list

- **Date:** 23 December 2026. **Method:** the provider's public documentation pages, read without an account or key.
  No model was called and nothing was spent.
- **Pinned** (`supabase/functions/_shared/ai/models.ts`): `claude-opus-5-6`, US$4 per million input tokens and US$20 per
  million output tokens.

| Checked | Page | What it says |
|---|---|---|
| The ID is on the current list | https://platform.claude.com/docs/en/about-claude/models/overview | "Latest models" lists Claude API ID and alias `claude-opus-5-6` (with `claude-fable-5-2`, `claude-sonnet-5-6`, `claude-haiku-5-5`) |
| Price | https://platform.claude.com/docs/en/about-claude/pricing | Claude Opus 5.6: $4 / MTok input, $20 / MTok output; no long-prompt tier |
| Image input | https://platform.claude.com/docs/en/models/opus-5-6/overview | "Text and images → text"; 1M context; released 21 December 2026 |
| Structured output | https://platform.claude.com/docs/en/build-with-claude/structured-outputs | Supported, through `output_config.format` |
| Data retention | https://platform.claude.com/docs/en/manage-claude/api-and-data-retention | "Covered Model": requires 30-day retention unless the organisation qualifies for zero data retention |

Cheaper current models on the same pages, for AI-2's comparison: `claude-sonnet-5-6` $2 / $10, and `claude-haiku-5-5`
$0.10 / $0.50 (prompts up to 100,000 tokens). Neither lists a retention requirement. A change of model is an edit of
`models.ts` with its prices.

**In code:** the gateway asks `GET /v1/models/{id}` before it first uses the model and refuses with `MODEL_NOT_LISTED` or
`PROVIDER_UNAVAILABLE` otherwise (`scripts/backend/ai-gateway.test.mjs`, with a fake fetch). The authenticated request
against the real list has not run: there is no key yet. OW-18 runs it with the first real sample.
