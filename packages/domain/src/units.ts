import { z } from 'zod';

/** Every unit a member may enter (PRD 4.2). Stored values are always in the canonical unit of their dimension. */
export const measureUnit = z.enum(['kg', 'lb', 'cm', 'in', 'm', 'mile', 'kcal', 'kJ']);
export type MeasureUnit = z.infer<typeof measureUnit>;

/** Canonical unit and exact factor to it (PRD 4.2 conversions). SQL mirrors this table in private.unit_factor. */
const UNITS: Readonly<
  Record<MeasureUnit, { readonly canonical: MeasureUnit; readonly factor: number }>
> = Object.freeze({
  kg: { canonical: 'kg', factor: 1 },
  lb: { canonical: 'kg', factor: 0.45359237 },
  cm: { canonical: 'cm', factor: 1 },
  in: { canonical: 'cm', factor: 2.54 },
  m: { canonical: 'm', factor: 1 },
  mile: { canonical: 'm', factor: 1609.344 },
  kcal: { canonical: 'kcal', factor: 1 },
  kJ: { canonical: 'kcal', factor: 0.239005736 },
});

/** A value as the member entered it, kept beside the canonical value (PRD 4.2: preserve original entered value/unit). */
export const enteredQuantitySchema = z.strictObject({
  value: z.number().finite().nullable(),
  unit: measureUnit,
});
export type EnteredQuantity = z.infer<typeof enteredQuantitySchema>;
export interface CanonicalQuantity {
  readonly value: number | null;
  readonly unit: MeasureUnit;
  readonly entered: EnteredQuantity;
}

export function canonicalUnitOf(unit: MeasureUnit): MeasureUnit {
  return UNITS[measureUnit.parse(unit)].canonical;
}

function finiteOrNull(value: number | null): number | null {
  if (value === null) return null;
  if (!Number.isFinite(value)) throw new Error('A quantity must be a finite number');
  return value;
}

/** Converts an entered value to its canonical unit. A missing value stays null, never zero. */
export function toCanonical(value: number | null, unit: MeasureUnit): CanonicalQuantity {
  const entered = finiteOrNull(value);
  const { canonical, factor } = UNITS[measureUnit.parse(unit)];
  return {
    value: entered === null ? null : entered * factor,
    unit: canonical,
    entered: { value: entered, unit },
  };
}

/** Converts a stored canonical value to a display unit of the same dimension. The stored value is never changed. */
export function fromCanonical(
  value: number | null,
  canonicalUnit: MeasureUnit,
  displayUnit: MeasureUnit,
): number | null {
  const stored = finiteOrNull(value);
  if (UNITS[measureUnit.parse(canonicalUnit)].canonical !== canonicalUnit)
    throw new Error(`${canonicalUnit} is not a canonical unit`);
  const target = UNITS[measureUnit.parse(displayUnit)];
  if (target.canonical !== canonicalUnit)
    throw new Error(`${displayUnit} is not the same dimension as ${canonicalUnit}`);
  return stored === null ? null : stored / target.factor;
}
