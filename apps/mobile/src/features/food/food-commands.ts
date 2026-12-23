import {
  foodDraftSchema,
  foodPayloadSchemas,
  hasEnergyOrMacro,
  mealDraftSchema,
  NUTRIENT_KEYS,
  operationSchema,
  recipeDraftSchema,
  targetDraftSchema,
  type Food,
  type FoodAmount,
  type FoodDraft,
  type FoodUnit,
  type MealDraft,
  type NutrientKey,
  type Operation,
  type RecipeDraft,
  type TargetDraft,
  type Micronutrients,
} from '@fitlog/domain';
import { t } from '@/lib/i18n';
import { failureCopy } from './food-diary';

// MB-5 (PROD-12): food and target writes are server commands that need a connection. The form values stay a draft until
// Save succeeds; a refused or failed send queues nothing and changes no diary data, so the draft is still there to retry.

type Values = Record<NutrientKey, string>;
export interface MealWhen {
  id: string;
  category: string;
  consumedAt: string;
  localDate: string;
  timezone: string;
}

/** A message about the member's own input, already in their language: the one kind of error a screen may show as written. */
export class FieldError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FieldError';
  }
}

const DECIMAL = /^\d+([.,]\d+)?$/;

/**
 * A form field as a number: blank is unknown (null), a plain decimal (a comma is a decimal comma) is its value, and
 * anything else (text, a sign, hex or an exponent) is an error rather than a guess or a zero.
 */
export function parseNumber(text: string): number | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (!DECIMAL.test(trimmed)) throw new FieldError(t('enterNumber'));
  return Number(trimmed.replace(',', '.'));
}

export interface Failure {
  code: string | null;
  message: string;
}

/** What a failed send or a refused field carries, for the screen to show. A server error is a plain object, not an Error. */
export function failureOf(error: unknown): Failure {
  // A schema error's message is a JSON dump of issues: show the generic failure text instead.
  if (typeof error === 'object' && error !== null) {
    const { code, message } = error as { code?: unknown; message?: unknown };
    if (error instanceof Error && error.name === 'ZodError') return { code: null, message: '' };
    return {
      code: typeof code === 'string' ? code : null,
      message: typeof message === 'string' ? message : '',
    };
  }
  return { code: null, message: '' };
}

/** The server found a target already starting on that date and wants an explicit confirmation to replace it. */
export const needsReplaceConfirmation = (failure: Failure): boolean =>
  failure.code === '40001' && /confirm to replace/i.test(failure.message);

/**
 * What the screen shows for any failure: the member's own validation message as written, otherwise copy chosen by the
 * server's code. A server error's words are never drawn, whatever type the client library gave it.
 */
export function failureText(error: unknown): string {
  if (error instanceof FieldError) return error.message;
  return t(failureCopy(failureOf(error)));
}

const nutrientsOf = (values: Values) =>
  Object.fromEntries(NUTRIENT_KEYS.map((key) => [key, parseNumber(values[key])])) as Record<
    NutrientKey,
    number | null
  >;

/** A quick add: the member's own values, blank macros staying unknown. */
export function quickMealDraft(
  when: MealWhen,
  label: string,
  values: Values,
): Extract<MealDraft, { source: 'quick' }> {
  return mealDraftSchema.parse({
    ...when,
    source: 'quick',
    label: label.trim(),
    nutrients: nutrientsOf(values),
  }) as Extract<MealDraft, { source: 'quick' }>;
}

/** A catalogue or custom food by quantity in its reference unit; the server scales it from the version named. */
export function foodMealDraft(when: MealWhen, food: Food, quantity: string): MealDraft {
  const amount = parseNumber(quantity);
  if (amount === null) throw new FieldError(t('enterQuantity'));
  return mealDraftSchema.parse({
    ...when,
    source: 'food',
    foodId: food.id,
    foodVersion: food.version,
    amount: { kind: 'reference', quantity: amount, unit: food.referenceUnit },
  });
}

/** A food logged by any amount: a quantity in its reference unit, or a count of one of its household portions. */
export function foodAmountMealDraft(
  when: MealWhen,
  food: { id: string; version: number | null },
  amount: FoodAmount,
): MealDraft {
  return mealDraftSchema.parse({
    ...when,
    source: 'food',
    foodId: food.id,
    foodVersion: food.version,
    amount,
  });
}

/** A recipe logged by servings (or its cooked weight or volume); the server prices it from the version named. */
export function recipeMealDraft(
  when: MealWhen,
  recipe: { id: string; version: number },
  quantity: string,
  unit: 'serving' | 'g' | 'ml',
): MealDraft {
  const amount = parseNumber(quantity);
  if (amount === null || amount <= 0) throw new FieldError(t('enterQuantity'));
  return mealDraftSchema.parse({
    ...when,
    source: 'recipe',
    recipeId: recipe.id,
    recipeVersion: recipe.version,
    amount: { kind: 'reference', quantity: amount, unit },
  });
}

function operationOf(
  kind: Operation['kind'],
  ownerId: string,
  operationId: string,
  entityId: string,
  payload: unknown,
  createdAt: string,
  baseRevision = 0,
): Operation {
  return operationSchema.parse({
    id: operationId,
    ownerId,
    entityId,
    kind,
    baseRevision,
    payload,
    createdAt,
    dependencies: [],
    attempts: 0,
    status: 'pending',
    error: null,
  });
}

/** The meal.log command. The operation id is kept with the draft so a retry after a lost reply is replayed, not doubled. */
export function mealLogOperation(
  ownerId: string,
  operationId: string,
  meal: MealDraft,
  createdAt = new Date().toISOString(),
): Operation {
  return operationOf(
    'meal.log',
    ownerId,
    operationId,
    meal.id,
    foodPayloadSchemas['meal.log'].parse({ meal }),
    createdAt,
  );
}

/** A target from the form: blank fields are unknown. `replace` confirms replacing today's target. */
export function targetDraft(
  id: string,
  effectiveDate: string,
  values: Values,
  method: TargetDraft['method'] = 'manual',
): TargetDraft {
  return targetDraftSchema.parse({ id, effectiveDate, method, ...nutrientsOf(values) });
}

export function targetSaveOperation(
  ownerId: string,
  operationId: string,
  target: TargetDraft,
  options: { replace: boolean; confirmBackdate?: boolean },
  createdAt = new Date().toISOString(),
): Operation {
  return operationOf(
    'target.save',
    ownerId,
    operationId,
    target.id,
    foodPayloadSchemas['target.save'].parse({
      target,
      replace: options.replace,
      confirmBackdate: options.confirmBackdate ?? false,
    }),
    createdAt,
  );
}

export interface FoodForm {
  name: string;
  brand: string;
  quantity: string;
  unit: FoodUnit;
  kcal: string;
  protein: string;
  carbs: string;
  fat: string;
  fibre: string;
  source: string;
  servings: readonly { name: string; quantity: string }[];
  /** Left out by a form that has no fields for them: the food keeps what it had. */
  micronutrients?: Micronutrients | undefined;
}

/** A custom food from its form. Blank nutrients stay unknown; calories or one macro is required (PRD 9.1). */
export function foodDraftFrom(id: string, form: FoodForm): FoodDraft {
  if (!form.name.trim()) throw new FieldError(t('foodNeedName'));
  const nutrients = nutrientsOf(form);
  if (!hasEnergyOrMacro(nutrients)) throw new FieldError(t('foodNeedEnergyOrMacro'));
  const quantity = parseNumber(form.quantity);
  if (quantity === null) throw new FieldError(t('enterQuantity'));
  return foodDraftSchema.parse({
    id,
    name: form.name.trim(),
    aliases: [],
    brand: form.brand.trim(),
    referenceQuantity: quantity,
    referenceUnit: form.unit,
    nutrients,
    servings: form.servings
      .filter((serving) => serving.name.trim() || serving.quantity.trim())
      .map((serving) => {
        const amount = parseNumber(serving.quantity);
        if (amount === null || !serving.name.trim()) throw new FieldError(t('enterQuantity'));
        return { name: serving.name.trim(), quantity: amount, unit: form.unit };
      }),
    source: form.source.trim(),
    ...(form.micronutrients ? { micronutrients: form.micronutrients } : {}),
  });
}

/** food.save: base 0 creates the food; an edit names the version the member saw and the server writes the next one. */
export function foodSaveOperation(
  ownerId: string,
  operationId: string,
  food: FoodDraft,
  baseVersion: number,
  createdAt = new Date().toISOString(),
): Operation {
  return operationOf(
    'food.save',
    ownerId,
    operationId,
    food.id,
    foodPayloadSchemas['food.save'].parse({ food }),
    createdAt,
    baseVersion,
  );
}

/** food.archive: hides a food from search and logging without touching meals already logged. */
export function foodArchiveOperation(
  ownerId: string,
  operationId: string,
  foodId: string,
  version: number,
  archived: boolean,
  createdAt = new Date().toISOString(),
): Operation {
  return operationOf(
    'food.archive',
    ownerId,
    operationId,
    foodId,
    foodPayloadSchemas['food.archive'].parse({ archived }),
    createdAt,
    version,
  );
}

export interface RecipeForm {
  name: string;
  servings: string;
  notes: string;
  /** Kept as the member last saved it: the form has no field for it, but an edit must not drop it. */
  cookedYield: { quantity: number; unit: 'g' | 'ml' } | null;
  ingredients: readonly {
    id: string;
    foodId: string;
    foodVersion: number | null;
    name: string;
    quantity: string;
    unit: FoodUnit;
  }[];
}

/** A recipe from its form. Each ingredient is an amount of a food in that food's unit; the server prices it. */
export function recipeDraftFrom(id: string, form: RecipeForm): RecipeDraft {
  if (!form.name.trim()) throw new FieldError(t('foodNeedName'));
  const servings = parseNumber(form.servings);
  if (servings === null || servings <= 0) throw new FieldError(t('recipeNeedServings'));
  if (form.ingredients.length === 0) throw new FieldError(t('recipeNeedIngredient'));
  return recipeDraftSchema.parse({
    id,
    name: form.name.trim(),
    yieldServings: servings,
    cookedYield: form.cookedYield,
    ingredients: form.ingredients.map((ingredient) => {
      const quantity = parseNumber(ingredient.quantity);
      if (quantity === null || quantity <= 0) throw new FieldError(t('enterQuantity'));
      return {
        id: ingredient.id,
        foodId: ingredient.foodId,
        foodVersion: ingredient.foodVersion,
        amount: { kind: 'reference', quantity, unit: ingredient.unit },
      };
    }),
    notes: form.notes.trim(),
  });
}

/** recipe.save: base 0 creates; an edit names the version the member saw and the server writes the next one. */
export function recipeSaveOperation(
  ownerId: string,
  operationId: string,
  recipe: RecipeDraft,
  baseVersion: number,
  createdAt = new Date().toISOString(),
): Operation {
  return operationOf(
    'recipe.save',
    ownerId,
    operationId,
    recipe.id,
    foodPayloadSchemas['recipe.save'].parse({ recipe }),
    createdAt,
    baseVersion,
  );
}

/** recipe.archive: hides a recipe from search and logging; meals already logged keep the version they used. */
export function recipeArchiveOperation(
  ownerId: string,
  operationId: string,
  recipeId: string,
  version: number,
  archived: boolean,
  createdAt = new Date().toISOString(),
): Operation {
  return operationOf(
    'recipe.archive',
    ownerId,
    operationId,
    recipeId,
    foodPayloadSchemas['recipe.archive'].parse({ archived }),
    createdAt,
    version,
  );
}

/** meal.copy: appends a meal or a whole day to a date; the copied ids derive from this operation, so a retry never doubles. */
export function mealCopyOperation(
  ownerId: string,
  operationId: string,
  entityId: string,
  copy: {
    sourceDate: string;
    sourceCategory: string | null;
    destinationDate: string;
    destinationCategory: string | null;
    timezone: string;
  },
  createdAt = new Date().toISOString(),
): Operation {
  return operationOf(
    'meal.copy',
    ownerId,
    operationId,
    entityId,
    foodPayloadSchemas['meal.copy'].parse(copy),
    createdAt,
  );
}

/** meal.edit against the revision the member saw; a stale revision is refused (40001) rather than overwritten. */
export function mealEditOperation(
  ownerId: string,
  operationId: string,
  meal: MealDraft,
  baseRevision: number,
  createdAt = new Date().toISOString(),
): Operation {
  return operationOf(
    'meal.edit',
    ownerId,
    operationId,
    meal.id,
    foodPayloadSchemas['meal.edit'].parse({ meal }),
    createdAt,
    baseRevision,
  );
}

export function mealStateOperation(
  kind: 'meal.delete' | 'meal.restore',
  ownerId: string,
  operationId: string,
  itemId: string,
  baseRevision: number,
  createdAt = new Date().toISOString(),
): Operation {
  return operationOf(
    kind,
    ownerId,
    operationId,
    itemId,
    foodPayloadSchemas[kind].parse({}),
    createdAt,
    baseRevision,
  );
}

/** favourite.set: base 0 and idempotent, so setting a favourite twice is the same command. */
export function favouriteOperation(
  ownerId: string,
  operationId: string,
  subject: 'food' | 'recipe',
  subjectId: string,
  favourite: boolean,
  createdAt = new Date().toISOString(),
): Operation {
  return operationOf(
    'favourite.set',
    ownerId,
    operationId,
    subjectId,
    foodPayloadSchemas['favourite.set'].parse({ subject, favourite }),
    createdAt,
  );
}

/** Sends one command online. Throws when it cannot be delivered; nothing is queued and no data changes. */
export async function submitFoodOperation(
  store: { onlineWrite(work: () => Promise<void>): Promise<void> },
  send: (operation: Operation) => Promise<unknown>,
  operation: Operation,
): Promise<void> {
  await store.onlineWrite(async () => {
    await send(operation);
  });
}
