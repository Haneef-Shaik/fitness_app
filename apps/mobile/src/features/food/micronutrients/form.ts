import {
  inUnit,
  MICRONUTRIENT_DISPLAY_UNIT,
  MICRONUTRIENT_KEYS,
  type Food,
  type MicronutrientKey,
  type Micronutrients,
} from '@fitlog/domain';
import { tf, t } from '@/lib/i18n';
import { FieldError, parseNumber } from '../food-commands';
import { MICRONUTRIENT_LABEL } from './format';

/** What the member has typed, per name, in the unit of its field. A name not typed in stands as the food stored it. */
export type MicronutrientTexts = Partial<Record<MicronutrientKey, string>>;

/** The most the server takes, in the value's own unit. */
const MAX_AMOUNT = 100_000;

/** Whether the form now describes another reference amount than the one the stored values were stated for. */
export const referenceChanged = (stored: Food | null, quantity: string, unit: string): boolean =>
  !!stored &&
  (Number(quantity.trim().replace(',', '.')) !== stored.referenceQuantity ||
    unit !== stored.referenceUnit);

const storedText = (m: Micronutrients | undefined, key: MicronutrientKey) => {
  const value = m?.[key];
  return value ? String(inUnit(value, MICRONUTRIENT_DISPLAY_UNIT[key])) : '';
};

/**
 * What each field shows. A stored value the member has not typed over is shown only for the amount it was stated for:
 * against another amount it would be wrong, so its field is blank (unknown).
 */
export function micronutrientFields(
  typed: MicronutrientTexts,
  stored: Micronutrients | undefined,
  changed: boolean,
): Record<MicronutrientKey, string> {
  return Object.fromEntries(
    MICRONUTRIENT_KEYS.map((key) => [key, typed[key] ?? (changed ? '' : storedText(stored, key))]),
  ) as Record<MicronutrientKey, string>;
}

/**
 * What the form states. A value that stands as shown keeps the amount and unit its source gave it; a typed one is in the
 * unit of its field; a blank one is left out.
 */
export function micronutrientsFromForm(
  typed: MicronutrientTexts,
  stored: Micronutrients | undefined,
  changed: boolean,
): Micronutrients {
  const shown = micronutrientFields(typed, stored, changed);
  return Object.fromEntries(
    MICRONUTRIENT_KEYS.flatMap((key) => {
      const kept = stored?.[key];
      if (!changed && kept && shown[key] === storedText(stored, key)) return [[key, kept]];
      const amount = parseNumber(shown[key]);
      if (amount === null) return [];
      if (amount > MAX_AMOUNT)
        throw new FieldError(tf('microTooLarge', { name: t(MICRONUTRIENT_LABEL[key]) }));
      return [[key, { amount, unit: MICRONUTRIENT_DISPLAY_UNIT[key] }]];
    }),
  );
}
