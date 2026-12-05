import {
  foodPayloadSchemas,
  mealDraftSchema,
  NUTRIENT_KEYS,
  operationSchema,
  targetDraftSchema,
  type Food,
  type MealDraft,
  type NutrientKey,
  type Operation,
  type TargetDraft,
} from '@fitlog/domain';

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

/** A form field as a number: blank is unknown (null), anything that is not a number is an error rather than zero. */
export function parseNumber(text: string): number | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const value = Number(trimmed.replace(',', '.'));
  if (!Number.isFinite(value)) throw new Error('Enter a number');
  return value;
}

const nutrientsOf = (values: Values) =>
  Object.fromEntries(NUTRIENT_KEYS.map((key) => [key, parseNumber(values[key])])) as Record<
    NutrientKey,
    number | null
  >;

/** A quick add: the member's own values, blank macros staying unknown. */
export function quickMealDraft(when: MealWhen, label: string, values: Values): MealDraft {
  return mealDraftSchema.parse({
    ...when,
    source: 'quick',
    label: label.trim(),
    nutrients: nutrientsOf(values),
  });
}

/** A catalogue or custom food by quantity in its reference unit; the server scales it from the version named. */
export function foodMealDraft(when: MealWhen, food: Food, quantity: string): MealDraft {
  const amount = parseNumber(quantity);
  if (amount === null) throw new Error('Enter a quantity');
  return mealDraftSchema.parse({
    ...when,
    source: 'food',
    foodId: food.id,
    foodVersion: food.version,
    amount: { kind: 'reference', quantity: amount, unit: food.referenceUnit },
  });
}

function operationOf(
  kind: Operation['kind'],
  ownerId: string,
  operationId: string,
  entityId: string,
  payload: unknown,
  createdAt: string,
): Operation {
  return operationSchema.parse({
    id: operationId,
    ownerId,
    entityId,
    kind,
    baseRevision: 0,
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
