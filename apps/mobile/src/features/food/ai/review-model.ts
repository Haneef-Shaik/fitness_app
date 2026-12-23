import {
  aiConfirmItemSchema,
  initiallySelected,
  NUTRIENT_KEYS,
  scaleNutrients,
  type AiAnalysis,
  type AiConfirmItem,
  type Food,
  type NutrientKey,
  type Nutrients,
} from '@fitlog/domain';
import { z } from 'zod';

// H-08: the member's review of a proposal, kept as the draft of one analysis. Nothing here is a diary row; only the
// confirmation the server accepts is. Values are kept as typed text, with the quantity they belong to (`basis`), so
// changing the quantity back and forth never drifts and never asks the model again.

const values = z.object({
  kcal: z.string(),
  protein: z.string(),
  carbs: z.string(),
  fat: z.string(),
  fibre: z.string(),
});
export type RowValues = z.infer<typeof values>;

export const reviewRowSchema = z.object({
  candidateId: z.uuid(),
  mealItemId: z.uuid(),
  name: z.string(),
  quantity: z.string(),
  unit: z.string(),
  foodId: z.uuid().nullable(),
  foodVersion: z.number().int().positive().nullable(),
  basis: z.object({ quantity: z.number().positive().nullable(), values }),
  detectionConfidence: z.number().nullable(),
  resolution: z.enum(['catalog', 'model', 'member']),
  selected: z.boolean(),
  confirmed: z.boolean(),
});
export type ReviewRow = z.infer<typeof reviewRowSchema>;

const DECIMAL = /^\d+([.,]\d+)?$/;
/** A typed amount: blank is unknown (null), anything that is not a plain decimal is undefined. */
export function readAmount(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (!trimmed) return null;
  return DECIMAL.test(trimmed) ? Number(trimmed.replace(',', '.')) : undefined;
}

const toValues = (nutrients: Nutrients): RowValues =>
  Object.fromEntries(
    NUTRIENT_KEYS.map((key) => [key, nutrients[key] === null ? '' : String(nutrients[key])]),
  ) as RowValues;
const EMPTY_VALUES: RowValues = { kcal: '', protein: '', carbs: '', fat: '', fibre: '' };

export function reviewRows(
  analysis: Pick<AiAnalysis, 'candidates' | 'confirmed'>,
  newId: () => string,
): ReviewRow[] {
  return analysis.candidates.map((candidate) => {
    const done = analysis.confirmed.find((c) => c.candidateId === candidate.id);
    return {
      candidateId: candidate.id,
      mealItemId: done?.mealItemId ?? newId(),
      name: candidate.name,
      quantity: candidate.quantity === null ? '' : String(candidate.quantity),
      unit: candidate.unit ?? '',
      foodId: candidate.foodId,
      foodVersion: candidate.foodVersion,
      basis: { quantity: candidate.quantity, values: toValues(candidate.nutrients) },
      detectionConfidence: candidate.detectionConfidence,
      resolution: candidate.resolution,
      selected: !done && initiallySelected(candidate),
      confirmed: !!done,
    };
  });
}

/** A row the member adds themselves. It is ticked: they are adding it to log it. */
export function manualRow(newId: () => string): ReviewRow {
  return {
    candidateId: newId(),
    mealItemId: newId(),
    name: '',
    quantity: '',
    unit: '',
    foodId: null,
    foodVersion: null,
    basis: { quantity: null, values: EMPTY_VALUES },
    detectionConfidence: null,
    resolution: 'member',
    selected: true,
    confirmed: false,
  };
}

/** The values at the row's quantity. While the quantity is blank or not a number they stay as at the basis. */
export function rowNutrients(row: ReviewRow): RowValues {
  const quantity = readAmount(row.quantity);
  const from = row.basis.quantity;
  if (!quantity || from === null || quantity === from) return row.basis.values;
  return Object.fromEntries(
    NUTRIENT_KEYS.map((key) => {
      const value = readAmount(row.basis.values[key]);
      if (value === null || value === undefined) return [key, row.basis.values[key]];
      const scaled = scaleNutrients({ ...NONE, [key]: value }, quantity / from)[key];
      return [key, String(scaled)];
    }),
  ) as RowValues;
}
const NONE: Nutrients = { kcal: null, protein: null, carbs: null, fat: null, fibre: null };

/** The row is no longer the catalogue food it matched: its values are now the member's to keep or change. */
const detached = (row: ReviewRow) => ({ ...row, foodId: null, foodVersion: null });

export const setName = (row: ReviewRow, name: string): ReviewRow => ({ ...detached(row), name });
export const setUnit = (row: ReviewRow, unit: string): ReviewRow => ({ ...detached(row), unit });
export function setQuantity(row: ReviewRow, quantity: string): ReviewRow {
  const next = readAmount(quantity);
  // Values typed before there was a quantity belong to the first one given.
  return next && row.basis.quantity === null
    ? { ...row, quantity, basis: { ...row.basis, quantity: next } }
    : { ...row, quantity };
}
export function editNutrient(row: ReviewRow, key: NutrientKey, value: string): ReviewRow {
  return {
    ...detached(row),
    basis: {
      quantity: readAmount(row.quantity) || null,
      values: { ...rowNutrients(row), [key]: value },
    },
  };
}
export function useFood(row: ReviewRow, food: Food): ReviewRow {
  return {
    ...row,
    name: food.name,
    quantity: String(food.referenceQuantity),
    unit: food.referenceUnit,
    foodId: food.id,
    foodVersion: food.version,
    basis: { quantity: food.referenceQuantity, values: toValues(food.nutrients) },
    resolution: 'catalog',
    selected: true,
  };
}

function confirmRow(row: ReviewRow): AiConfirmItem | null {
  const typed = rowNutrients(row);
  const nutrients: Record<string, number | null> = {};
  for (const key of NUTRIENT_KEYS) {
    const value = readAmount(typed[key]);
    if (value === undefined) return null;
    nutrients[key] = value;
  }
  if (Object.values(nutrients).every((v) => v === null)) return null;
  const parsed = aiConfirmItemSchema.safeParse({
    candidateId: row.candidateId,
    mealItemId: row.mealItemId,
    name: row.name.trim(),
    quantity: readAmount(row.quantity) ?? null,
    unit: row.unit.trim(),
    foodId: row.foodId,
    foodVersion: row.foodVersion,
    nutrients,
  });
  return parsed.success ? parsed.data : null;
}

export type ConfirmItems =
  | { readonly ok: true; readonly items: readonly AiConfirmItem[] }
  /** The first ticked row that cannot be logged yet, or null when nothing is ticked. */
  | { readonly ok: false; readonly candidateId: string | null };

export function confirmItems(rows: readonly ReviewRow[]): ConfirmItems {
  const chosen = rows.filter((r) => r.selected && !r.confirmed);
  const items: AiConfirmItem[] = [];
  for (const row of chosen) {
    const item = confirmRow(row);
    if (!item) return { ok: false, candidateId: row.candidateId };
    items.push(item);
  }
  return items.length ? { ok: true, items } : { ok: false, candidateId: null };
}
