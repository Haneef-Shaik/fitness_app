import { z } from 'zod';
import { hasAnyNutrient, scaleNutrients } from './food.ts';
import { finite, id, localDate, name, nutrientsSchema, timestamp, timezone } from './models.ts';

// AI-3 food AI contract (PRD 10.1-10.3). The server is the authority
// (supabase/migrations/20270102090000_ai3_food_analysis.sql); the worker's parser
// (supabase/functions/_shared/ai/proposal.ts) is held to the same model-output shape by a test. A proposal is not food:
// only a confirmation creates meal items.

export const AI_TEXT_MAX = 2_000;
export const AI_MAX_ITEMS = 30;
export const AI_MAX_CONFIRM = 40;
export const AI_HIGH_CONFIDENCE = 0.8;
export const AI_REVIEW_CONFIDENCE = 0.5;

export const AI_ANALYSIS_STATUSES = [
  'queued',
  'processing',
  'ready',
  'failed',
  'cancelled',
  'permission_blocked',
] as const;
export const aiAnalysisStatusSchema = z.enum(AI_ANALYSIS_STATUSES);
export type AiAnalysisStatus = z.infer<typeof aiAnalysisStatusSchema>;
export const isOpenAnalysis = (status: AiAnalysisStatus) =>
  status === 'queued' || status === 'processing';

const amount = finite.positive().max(100_000);
/** Exported, like the two rules below, so the contract names each rule that JSON Schema cannot express. */
export const aiUnitSchema = z.string().trim().min(1).max(20);
export const aiSubmitTextSchema = z.string().trim().min(1).max(AI_TEXT_MAX);
const confidence = finite.min(0).max(1);
const assumptions = z.array(z.string().max(200)).max(5);

/** One food as the model may answer it. Data only: nothing here is ever run or logged without the member. */
export const aiModelItemSchema = z.strictObject({
  name,
  quantity: amount.nullable(),
  unit: aiUnitSchema.nullable(),
  nutrients: nutrientsSchema.strict(),
  confidence: confidence.nullable(),
  assumptions,
});
export const aiModelOutputSchema = z.strictObject({
  /** False when the input does not describe food; the app then says so instead of inventing a meal. */
  isFood: z.boolean(),
  items: z.array(aiModelItemSchema).max(AI_MAX_ITEMS),
});
export type AiModelOutput = z.infer<typeof aiModelOutputSchema>;

export const aiResolutionSchema = z.enum(['catalog', 'model', 'member']);
export const aiCandidateSchema = z.strictObject({
  id,
  name,
  quantity: amount.nullable(),
  unit: aiUnitSchema.nullable(),
  foodId: id.nullable(),
  foodVersion: z.number().int().positive().nullable(),
  nutrients: nutrientsSchema,
  detectionConfidence: confidence.nullable(),
  /** 'catalog': values from a food the member can open; 'model': the model's estimate; 'member': a row they added. */
  resolution: aiResolutionSchema,
  assumptions,
  userCorrected: z.boolean(),
});
export type AiCandidate = z.infer<typeof aiCandidateSchema>;

export const aiConfirmedSchema = z.strictObject({
  candidateId: id,
  mealItemId: id,
  corrected: z.boolean(),
});
export const aiAnalysisSchema = z.strictObject({
  id,
  kind: z.enum(['text', 'photo']),
  status: aiAnalysisStatusSchema,
  text: z.string().max(AI_TEXT_MAX).nullable(),
  /** Null once the photo is deleted or expired. */
  assetId: id.nullable(),
  date: localDate,
  category: name,
  timezone,
  acceptedAt: timestamp,
  finishedAt: timestamp.nullable(),
  deadline: timestamp,
  model: z.string().max(80).nullable(),
  promptVersion: z.string().max(40).nullable(),
  failureCode: z
    .string()
    .regex(/^[A-Z_]{3,40}$/)
    .nullable(),
  cancelRequested: z.boolean(),
  retryOf: id.nullable(),
  dismissed: z.boolean(),
  deleted: z.boolean(),
  proposalVersion: z.number().int().min(0),
  candidates: z.array(aiCandidateSchema),
  confirmed: z.array(aiConfirmedSchema),
});
export type AiAnalysis = z.infer<typeof aiAnalysisSchema>;
export const aiAnalysisListSchema = z.array(aiAnalysisSchema);

const submitCommon = {
  /** The analysis id and the operation id are made once per draft and reused on every retry of the same submit. */
  id,
  operationId: id,
  date: localDate,
  category: name,
  timezone,
};
export const aiSubmitRequestSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    ...submitCommon,
    kind: z.literal('text'),
    text: aiSubmitTextSchema,
  }),
  z.strictObject({ ...submitCommon, kind: z.literal('photo'), assetId: id }),
]);
export type AiSubmitRequest = z.infer<typeof aiSubmitRequestSchema>;

export const aiConfirmItemSchema = z.strictObject({
  candidateId: id,
  mealItemId: id,
  name,
  quantity: amount,
  unit: aiUnitSchema,
  foodId: id.nullable(),
  foodVersion: z.number().int().positive().nullable(),
  nutrients: nutrientsSchema,
});
export type AiConfirmItem = z.infer<typeof aiConfirmItemSchema>;
export const aiConfirmItemsSchema = z
  .array(aiConfirmItemSchema)
  .min(1)
  .max(AI_MAX_CONFIRM)
  .refine((rows) => new Set(rows.map((r) => r.candidateId)).size === rows.length, {
    message: 'Each item is confirmed once',
  });
export const aiConfirmCommandSchema = z.strictObject({
  operationId: id,
  analysisId: id,
  items: aiConfirmItemsSchema,
});
export type AiConfirmCommand = z.infer<typeof aiConfirmCommandSchema>;

export const aiConsentDecisionSchema = z.enum(['accepted', 'withdrawn']);
export const aiFoodStatusSchema = z.strictObject({
  entitled: z.boolean(),
  consented: z.boolean(),
  openJobs: z.number().int().min(0),
  maxOpenJobs: z.number().int().positive(),
});
export type AiFoodStatus = z.infer<typeof aiFoodStatusSchema>;

export type ConfidenceBand = 'high' | 'review' | 'unsure';
export function confidenceBand(value: number | null): ConfidenceBand {
  if (value === null || value < AI_REVIEW_CONFIDENCE) return 'unsure';
  return value >= AI_HIGH_CONFIDENCE ? 'high' : 'review';
}

type Reviewable = Pick<AiCandidate, 'quantity' | 'unit' | 'nutrients' | 'detectionConfidence'>;
const incomplete = (c: Reviewable) =>
  c.quantity === null || c.unit === null || !hasAnyNutrient(c.nutrients);

/** A missing portion or food value needs review whatever the score (PRD 10.2). */
export const needsReview = (c: Reviewable) =>
  incomplete(c) || confidenceBand(c.detectionConfidence) !== 'high';

/** Unsure and incomplete rows start unticked: the member chooses them one by one. */
export const initiallySelected = (c: Reviewable) =>
  !incomplete(c) && confidenceBand(c.detectionConfidence) !== 'unsure';

/** The row at another quantity of the same unit, scaled here: never another model request. */
export function rescaleCandidate(candidate: AiCandidate, quantity: number): AiCandidate {
  const next = amount.parse(quantity);
  return {
    ...candidate,
    quantity: next,
    nutrients:
      candidate.quantity === null
        ? candidate.nutrients
        : scaleNutrients(candidate.nutrients, next / candidate.quantity),
  };
}

/** A reviewed row as the confirmation sends it. It throws while the row has no quantity or unit. */
export function confirmItem(candidate: AiCandidate, mealItemId: string): AiConfirmItem {
  return aiConfirmItemSchema.parse({
    candidateId: candidate.id,
    mealItemId,
    name: candidate.name,
    quantity: candidate.quantity,
    unit: candidate.unit,
    foodId: candidate.foodId,
    foodVersion: candidate.foodVersion,
    nutrients: candidate.nutrients,
  });
}
