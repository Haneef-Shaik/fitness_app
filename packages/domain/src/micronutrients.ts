import { z } from 'zod';

// AP-12 nutrition depth (PRD 24, FD10): the vitamins and minerals a source states, each with the unit it states it in.
// A name that is absent is unknown: it is never stored, scaled or added up as zero, and a stated zero stays a value.
// supabase/migrations/20270108090000_ap12_micronutrients.sql holds the same names and units.

export const MICRONUTRIENT_KEYS = [
  'sodium',
  'potassium',
  'calcium',
  'iron',
  'magnesium',
  'zinc',
  'vitaminA',
  'vitaminC',
  'vitaminD',
  'vitaminB12',
  'folate',
] as const;
export type MicronutrientKey = (typeof MICRONUTRIENT_KEYS)[number];

/** Mass units only: an IU cannot be turned into a mass without knowing the form of the vitamin. */
export const MASS_UNITS = ['g', 'mg', 'ug'] as const;
export type MassUnit = (typeof MASS_UNITS)[number];
const GRAMS_PER: Readonly<Record<MassUnit, number>> = { g: 1, mg: 1e-3, ug: 1e-6 };

export const micronutrientAmountSchema = z.strictObject({
  amount: z.number().finite().min(0),
  unit: z.enum(MASS_UNITS),
});
export type MicronutrientAmount = z.infer<typeof micronutrientAmountSchema>;

export const micronutrientsSchema = z.partialRecord(
  z.enum(MICRONUTRIENT_KEYS),
  micronutrientAmountSchema,
);
export type Micronutrients = z.infer<typeof micronutrientsSchema>;

/** The unit each is printed in on nutrition labels. */
export const MICRONUTRIENT_DISPLAY_UNIT: Readonly<Record<MicronutrientKey, MassUnit>> = {
  sodium: 'mg',
  potassium: 'mg',
  calcium: 'mg',
  iron: 'mg',
  magnesium: 'mg',
  zinc: 'mg',
  vitaminA: 'ug',
  vitaminC: 'mg',
  vitaminD: 'ug',
  vitaminB12: 'ug',
  folate: 'ug',
};

/** Twelve significant figures: enough for any label, and it drops the tail a binary multiplication adds. */
const clean = (value: number) => Number(value.toPrecision(12));

export function inUnit({ amount, unit }: MicronutrientAmount, to: MassUnit): number {
  return unit === to ? amount : clean((amount * GRAMS_PER[unit]) / GRAMS_PER[to]);
}

const entries = (m: Micronutrients) =>
  MICRONUTRIENT_KEYS.flatMap((key) => {
    const value = m[key];
    return value ? [[key, value] as const] : [];
  });

/** A portion of a food, in the units the food states. */
export function scaleMicronutrients(m: Micronutrients, ratio: number): Micronutrients {
  return Object.fromEntries(
    entries(m).map(([key, { amount, unit }]) => [key, { amount: clean(amount * ratio), unit }]),
  );
}

export interface MicronutrientTotal {
  /** The sum of the items that state it, in grams. */
  readonly grams: number;
  readonly knownCount: number;
  /** Items that do not state it: the sum is a known subtotal, not the whole. */
  readonly unknownCount: number;
}

/** One entry per name at least one item states; a name no item states is absent, never a total of zero. */
export function totalMicronutrients(
  items: readonly (Micronutrients | undefined)[],
): Partial<Record<MicronutrientKey, MicronutrientTotal>> {
  return Object.fromEntries(
    MICRONUTRIENT_KEYS.flatMap((key) => {
      const known = items.flatMap((item) => (item?.[key] ? [item[key]] : []));
      if (!known.length) return [];
      const grams = clean(known.reduce((sum, value) => sum + inUnit(value, 'g'), 0));
      const total = { grams, knownCount: known.length, unknownCount: items.length - known.length };
      return [[key, total]];
    }),
  );
}
