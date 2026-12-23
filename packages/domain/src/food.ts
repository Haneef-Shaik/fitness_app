import { z } from 'zod';
import { micronutrientsSchema } from './micronutrients.ts';
import { id, localDate, name, nutrientsSchema, note, timestamp, timezone } from './models.ts';
import type { Food, Nutrients } from './models.ts';

// MB-5 food contract (PRD 9.1-9.2, 20.1). Each schema and function mirrors a check in
// supabase/migrations/20261207090100_mb5_food_commands.sql, which is the authority; the client validates first so a member
// sees a field error before a round trip. Commands travel through apply_operation_v1: entityId is the food, recipe, meal
// item, target or favourite subject, and baseRevision is its latest version or revision (0 creates). Nothing here writes:
// food commands need a connection (PROD-12), so an unsaved form is a draft and never reaches a total.

export const NUTRIENT_KEYS = ['kcal', 'protein', 'carbs', 'fat', 'fibre'] as const;
export type NutrientKey = (typeof NUTRIENT_KEYS)[number];
export const FOOD_UNITS = ['g', 'ml', 'serving'] as const;
export type FoodUnit = (typeof FOOD_UNITS)[number];
/** Reference quantity limit (PRD 9.1): 100,000 g or ml, or 1,000 servings. */
export const MAX_GRAMS_OR_ML = 100_000;
export const MAX_SERVINGS = 1_000;
export const maxQuantity = (unit: FoodUnit) =>
  unit === 'serving' ? MAX_SERVINGS : MAX_GRAMS_OR_ML;

const foodUnit = z.enum(FOOD_UNITS);
const positive = z.number().finite().positive();
const count = z.number().finite().positive().max(MAX_SERVINGS);
const whole = (min: number, max: number) => z.number().int().min(min).max(max);

/** Household portion: one `name` is `quantity` `unit` of this food (1 katori = 150 g). */
export const foodPortionSchema = z.strictObject({ name, quantity: positive, unit: foodUnit });
export type FoodPortion = z.infer<typeof foodPortionSchema>;

/** A custom food as the member writes it. The server sets owner, version and archived. */
export const foodDraftSchema = z.strictObject({
  id,
  name,
  aliases: z.array(name).max(50),
  brand: z.string().max(100),
  referenceQuantity: positive.max(MAX_GRAMS_OR_ML),
  referenceUnit: foodUnit,
  nutrients: nutrientsSchema,
  /** Omitted: the food keeps what it had while its reference amount is unchanged. */
  micronutrients: micronutrientsSchema.optional(),
  servings: z.array(foodPortionSchema).max(50),
  source: note,
});
export type FoodDraft = z.infer<typeof foodDraftSchema>;

/**
 * How much was eaten: a quantity in the food's reference unit, or a count of one of its household portions. A portion
 * converts only through the food's own entry, and only to the reference unit it is given in: nothing turns millilitres into
 * grams on its own (PRD 9.1).
 */
export const foodAmountSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('reference'), quantity: positive, unit: foodUnit }),
  z.strictObject({ kind: z.literal('portion'), name, count }),
]);
export type FoodAmount = z.infer<typeof foodAmountSchema>;

export const cookedYieldSchema = z.strictObject({
  quantity: positive.max(MAX_GRAMS_OR_ML),
  unit: z.enum(['g', 'ml']),
});
export const recipeIngredientDraftSchema = z.strictObject({
  id,
  foodId: id,
  foodVersion: z.number().int().positive().nullable(),
  amount: foodAmountSchema,
});
/** A recipe as the member writes it; the server snapshots each ingredient and computes the per-serving values. */
export const recipeDraftSchema = z.strictObject({
  id,
  name,
  yieldServings: positive.max(MAX_SERVINGS),
  cookedYield: cookedYieldSchema.nullable(),
  ingredients: z.array(recipeIngredientDraftSchema).min(1).max(100),
  notes: note,
});
export type RecipeDraft = z.infer<typeof recipeDraftSchema>;

const mealWhen = {
  category: name,
  consumedAt: timestamp,
  localDate,
  timezone,
};
const quickMealSchema = z.strictObject({
  id,
  source: z.literal('quick'),
  label: name,
  nutrients: nutrientsSchema,
  ...mealWhen,
});
const foodMealSchema = z.strictObject({
  id,
  source: z.literal('food'),
  foodId: id,
  foodVersion: z.number().int().positive().nullable(),
  amount: foodAmountSchema,
  ...mealWhen,
});
const recipeMealSchema = z.strictObject({
  id,
  source: z.literal('recipe'),
  recipeId: id,
  recipeVersion: z.number().int().positive().nullable(),
  amount: foodAmountSchema,
  ...mealWhen,
});
/**
 * A confirmed meal item as the member writes it. The server recomputes a food or recipe item's values from the exact
 * version it names (the latest when null), snapshots them and records the version; a quick add carries its own values,
 * blank macros staying unknown, and is always an estimate.
 */
export const mealDraftSchema = z.discriminatedUnion('source', [
  quickMealSchema,
  foodMealSchema,
  recipeMealSchema,
]);
export type MealDraft = z.infer<typeof mealDraftSchema>;

export const targetDraftSchema = z.strictObject({
  id,
  effectiveDate: localDate,
  kcal: positive.nullable(),
  protein: z.number().finite().min(0).nullable(),
  carbs: z.number().finite().min(0).nullable(),
  fat: z.number().finite().min(0).nullable(),
  fibre: z.number().finite().min(0).nullable(),
  method: z.enum(['manual', 'estimate']),
});
export type TargetDraft = z.infer<typeof targetDraftSchema>;

export const foodSavePayloadSchema = z.strictObject({ food: foodDraftSchema });
export const foodArchivePayloadSchema = z.strictObject({ archived: z.boolean() });
export const foodDeletePayloadSchema = z.strictObject({});
export const recipeSavePayloadSchema = z.strictObject({ recipe: recipeDraftSchema });
export const recipeArchivePayloadSchema = z.strictObject({ archived: z.boolean() });
export const mealSavePayloadSchema = z.strictObject({ meal: mealDraftSchema });
export const mealStatePayloadSchema = z.strictObject({});
/** Copy a meal (one category) or a whole day (category null) to a destination date; destination category null keeps each. */
export const mealCopyPayloadSchema = z.strictObject({
  sourceDate: localDate,
  sourceCategory: name.nullable(),
  destinationDate: localDate,
  destinationCategory: name.nullable(),
  timezone,
});
export const favouritePayloadSchema = z.strictObject({
  subject: z.enum(['food', 'recipe']),
  favourite: z.boolean(),
});
/** `replace` confirms replacing the target already on that date; `confirmBackdate` confirms an effective date before today. */
export const targetSavePayloadSchema = z.strictObject({
  target: targetDraftSchema,
  replace: z.boolean(),
  confirmBackdate: z.boolean(),
});

export const foodPayloadSchemas = {
  'food.save': foodSavePayloadSchema,
  'food.archive': foodArchivePayloadSchema,
  'food.delete': foodDeletePayloadSchema,
  'recipe.save': recipeSavePayloadSchema,
  'recipe.archive': recipeArchivePayloadSchema,
  'meal.log': mealSavePayloadSchema,
  'meal.edit': mealSavePayloadSchema,
  'meal.delete': mealStatePayloadSchema,
  'meal.restore': mealStatePayloadSchema,
  'meal.copy': mealCopyPayloadSchema,
  'favourite.set': favouritePayloadSchema,
  'target.save': targetSavePayloadSchema,
} as const;
export type FoodOperationKind = keyof typeof foodPayloadSchemas;
export const FOOD_OPERATION_KINDS = Object.keys(foodPayloadSchemas) as FoodOperationKind[];
export const foodOperationKindSchema = z.enum(
  FOOD_OPERATION_KINDS as [FoodOperationKind, ...FoodOperationKind[]],
);

/** The result of a food command: the entity, its new revision, and any warnings the member should see (never errors). */
export const foodWarningSchema = z.enum([
  'energy_mismatch',
  'destination_has_entries',
  'incomplete_nutrition',
]);
export const foodOutcomeSchema = z.strictObject({
  id,
  revision: z.number().int().positive(),
  warnings: z.array(foodWarningSchema).optional(),
  itemIds: z.array(id).optional(),
});
export type FoodOutcome = z.infer<typeof foodOutcomeSchema>;

/** search_foods_v1 arguments; text is at most 100 characters and archived items are listed only when asked for. */
export const foodSearchSchema = z.strictObject({
  query: z.string().max(100).optional(),
  kind: z.enum(['all', 'food', 'recipe']).default('all'),
  scope: z.enum(['all', 'mine', 'catalogue']).default('all'),
  archived: z.enum(['exclude', 'include', 'only']).default('exclude'),
  limit: whole(1, 200).default(50),
});
export type FoodSearch = z.infer<typeof foodSearchSchema>;

// ---------------------------------------------------------------- calculation

export type MaybeNutrients = Readonly<Record<NutrientKey, number | null>>;
const nutrientsOf = (f: (key: NutrientKey) => number | null): Nutrients => ({
  kcal: f('kcal'),
  protein: f('protein'),
  carbs: f('carbs'),
  fat: f('fat'),
  fibre: f('fibre'),
});

/** Scales every known value by `ratio`; an unknown value stays unknown, never zero. */
export function scaleNutrients(nutrients: MaybeNutrients, ratio: number): Nutrients {
  if (!Number.isFinite(ratio) || ratio < 0) throw new Error('Invalid portion');
  return nutrientsOf((key) => (nutrients[key] === null ? null : nutrients[key] * ratio));
}

export interface PortionResult {
  /** Fraction of the food's reference quantity that was eaten. */
  ratio: number;
  /** The amount in the food's reference unit. */
  quantity: number;
  unit: FoodUnit;
  nutrients: Nutrients;
  /** The household portion used, as snapshotted on the meal item; null for a direct quantity. */
  portion: { name: string; count: number; quantity: number; unit: FoodUnit } | null;
}

/**
 * Scales a food by an amount: a reference quantity in the food's own unit, or a count of a household portion given in
 * that unit. A unit the food does not carry (millilitres for a gram-based food, a portion in another unit) is refused:
 * the density is unknown and 1 ml is never silently 1 g.
 */
export function scalePortion(food: Food, amount: FoodAmount): PortionResult {
  const parsed = foodAmountSchema.parse(amount);
  let quantity: number;
  let portion: PortionResult['portion'] = null;
  if (parsed.kind === 'reference') {
    if (parsed.unit !== food.referenceUnit)
      throw new Error('Choose a food-specific portion or a known weight/volume');
    quantity = parsed.quantity;
  } else {
    const entry = food.servings.find((s) => s.name === parsed.name);
    if (!entry) throw new Error('This food has no such portion');
    if (entry.unit !== food.referenceUnit)
      throw new Error('Choose a food-specific portion or a known weight/volume');
    quantity = entry.quantity * parsed.count;
    portion = { name: entry.name, count: parsed.count, quantity: entry.quantity, unit: entry.unit };
  }
  if (!(quantity > 0) || quantity > maxQuantity(food.referenceUnit))
    throw new Error('Invalid portion');
  const ratio = quantity / food.referenceQuantity;
  return {
    ratio,
    quantity,
    unit: food.referenceUnit,
    nutrients: scaleNutrients(food.nutrients, ratio),
    portion,
  };
}

/** Food validity beyond the schema: at least kcal or one macro (protein, carbs, fat) is known (PRD 9.1). */
export function hasEnergyOrMacro(nutrients: MaybeNutrients): boolean {
  return (['kcal', 'protein', 'carbs', 'fat'] as const).some((key) => nutrients[key] !== null);
}

/** A quick add needs at least one value, whichever it is (PRD 9.2). */
export function hasAnyNutrient(nutrients: MaybeNutrients): boolean {
  return NUTRIENT_KEYS.some((key) => nutrients[key] !== null);
}

/** Kcal that 4P + 4C + 9F gives, or null when any of the three is unknown. */
export function macroEnergy(nutrients: MaybeNutrients): number | null {
  const { protein, carbs, fat } = nutrients;
  return protein === null || carbs === null || fat === null
    ? null
    : 4 * protein + 4 * carbs + 9 * fat;
}
/** The macro-energy check warns when stated kcal differs from 4P+4C+9F by more than this fraction and this many kcal. */
export const ENERGY_TOLERANCE_FRACTION = 0.2;
export const ENERGY_TOLERANCE_KCAL = 20;
/** True when stated kcal and macro energy disagree; it warns and never changes the stated kcal (PRD 9.1, 9.3). */
export function energyMismatch(nutrients: MaybeNutrients): boolean {
  const derived = macroEnergy(nutrients);
  if (derived === null || nutrients.kcal === null) return false;
  const gap = Math.abs(nutrients.kcal - derived);
  return (
    gap > ENERGY_TOLERANCE_KCAL &&
    gap > ENERGY_TOLERANCE_FRACTION * Math.max(nutrients.kcal, derived)
  );
}

export interface RecipeIngredientSnapshot {
  nutrients: MaybeNutrients;
}
export interface RecipeTotals {
  /** Per serving; a value is unknown when any ingredient's is, so it is never a quiet partial sum. */
  perServing: Nutrients;
  /** Whole recipe, with the same rule. */
  total: Nutrients;
  incomplete: boolean;
}

/** Per-serving totals = ingredients ÷ yield (PRD 9.2). A nutrient any ingredient lacks is unknown; `incomplete` says so. */
export function recipeTotals(
  ingredients: readonly RecipeIngredientSnapshot[],
  yieldServings: number,
): RecipeTotals {
  if (!ingredients.length || !(yieldServings > 0) || yieldServings > MAX_SERVINGS)
    throw new Error('Invalid recipe');
  const total = nutrientsOf((key) =>
    ingredients.some((i) => i.nutrients[key] === null)
      ? null
      : ingredients.reduce((sum, i) => sum + (i.nutrients[key] ?? 0), 0),
  );
  const perServing = nutrientsOf((key) =>
    total[key] === null ? null : total[key] / yieldServings,
  );
  return { perServing, total, incomplete: NUTRIENT_KEYS.some((key) => total[key] === null) };
}

/** The diary item ids a copy creates, so a retried copy never doubles an entry: the same operation always gives the same ids. */
export function copiedItemId(
  hash: (text: string) => string,
  operationId: string,
  sourceId: string,
): string {
  const hex = hash(`${operationId}:${sourceId}`);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
