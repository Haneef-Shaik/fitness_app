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
import { t } from '@/lib/i18n';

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

const DECIMAL = /^\d+([.,]\d+)?$/;

/**
 * A form field as a number: blank is unknown (null), a plain decimal (a comma is a decimal comma) is its value, and
 * anything else (text, a sign, hex or an exponent) is an error rather than a guess or a zero.
 */
export function parseNumber(text: string): number | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (!DECIMAL.test(trimmed)) throw new Error(t('enterNumber'));
  return Number(trimmed.replace(',', '.'));
}

export interface Failure {
  code: string | null;
  message: string;
}

/** What a failed send or a refused field carries, for the screen to show. A server error is a plain object, not an Error. */
export function failureOf(error: unknown): Failure {
  // A schema error's message is a JSON dump of issues: show the generic failure text instead.
  if (error instanceof Error)
    return { code: null, message: error.name === 'ZodError' ? '' : error.message };
  if (typeof error === 'object' && error !== null) {
    const { code, message } = error as { code?: unknown; message?: unknown };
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
  if (amount === null) throw new Error(t('enterQuantity'));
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
