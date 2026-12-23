// The model pin (AI-1; PRD 10.3, DEC-08). One model, by its full ID, with the price of its tokens in whole micro-USD per
// million. Checked against the provider's public model and pricing pages on `checkedOn` (docs/evidence/AI-1/model-check.md);
// the gateway also asks the provider's model list before it uses it. AI-2 measures and chooses the launch model: a change here
// is a reviewed code change, and nothing in the environment can override it.

export interface PinnedModel {
  readonly id: string;
  readonly inputMicrosPerMTok: number;
  readonly outputMicrosPerMTok: number;
  readonly checkedOn: string;
}

export const AI_MODEL: PinnedModel = Object.freeze({
  id: 'claude-opus-5-6',
  inputMicrosPerMTok: 4_000_000,
  outputMicrosPerMTok: 20_000_000,
  checkedOn: '2026-12-23',
});

/**
 * What one call may hold. The input bounds keep a call under `maxInputTokens` even at one token a character, so the amount
 * reserved for it is the most it can cost. `maxImageChars` is the
 * provider's 10 MB of base64 for one picture; a member photo is resized well under it before it is sent (PRD 10.1).
 */
export const AI_LIMITS = Object.freeze({
  maxInputTokens: 20_000,
  maxOutputTokens: 4_000,
  maxTextChars: 2_000,
  maxInstructionChars: 4_000,
  maxSchemaChars: 8_000,
  maxImageChars: 10_000_000,
});

export interface TokenUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
}

/** What a call cost, in whole micro-USD, rounded up. */
export function costMicros(
  price: Pick<PinnedModel, 'inputMicrosPerMTok' | 'outputMicrosPerMTok'>,
  usage: TokenUsage,
): number {
  return Math.ceil(
    (usage.inputTokens * price.inputMicrosPerMTok +
      usage.outputTokens * price.outputMicrosPerMTok) /
      1_000_000,
  );
}

/** The most one call can cost: what is reserved before it is made. */
export const maxCostMicros = (price: PinnedModel): number =>
  costMicros(price, {
    inputTokens: AI_LIMITS.maxInputTokens,
    outputTokens: AI_LIMITS.maxOutputTokens,
  });
