import {
  inUnit,
  MICRONUTRIENT_DISPLAY_UNIT,
  MICRONUTRIENT_KEYS,
  type MicronutrientKey,
  type Micronutrients,
} from '@fitlog/domain';
import { parseNumber } from '../food-commands';

/** The custom-food form's text per name, in the unit its field is labelled with; blank is unknown. */
export type MicronutrientTexts = Record<MicronutrientKey, string>;

export const micronutrientTexts = (m: Micronutrients | undefined): MicronutrientTexts =>
  Object.fromEntries(
    MICRONUTRIENT_KEYS.map((key) => {
      const value = m?.[key];
      return [key, value ? String(inUnit(value, MICRONUTRIENT_DISPLAY_UNIT[key])) : ''];
    }),
  ) as MicronutrientTexts;

/**
 * What the form states. A value the member did not retype keeps the amount and unit its source gave it; a typed one is in
 * the unit of its field; a blank one is left out.
 */
export function micronutrientsFromTexts(
  texts: MicronutrientTexts,
  stored: Micronutrients | undefined,
): Micronutrients {
  const shown = micronutrientTexts(stored);
  return Object.fromEntries(
    MICRONUTRIENT_KEYS.flatMap((key) => {
      const kept = stored?.[key];
      if (kept && texts[key] === shown[key]) return [[key, kept]];
      const amount = parseNumber(texts[key]);
      if (amount === null) return [];
      return [[key, { amount, unit: MICRONUTRIENT_DISPLAY_UNIT[key] }]];
    }),
  );
}
