import { z } from 'zod';
import { hasEnergyOrMacro, NUTRIENT_KEYS, type NutrientKey, type Nutrients } from '@fitlog/domain';
import { cleanText as text } from './clean-text';

// AP-7: what is taken from an Open Food Facts answer. The database is filled in by the public, so every value is checked
// and nothing is filled in: a nutrient it does not state stays unknown, calories are not worked out from anything else and
// millilitres are never read as grams. No photo or contributor field is asked for or read.

export interface BarcodeProduct {
  readonly code: string;
  readonly name: string;
  readonly brand: string;
  /** The pack size as printed ("200gm"), for the member to check the product by; null when not stated. */
  readonly pack: string | null;
  /** What the per-100 values count: grams, or millilitres for a drink. */
  readonly unit: 'g' | 'ml';
  readonly nutrients: Nutrients;
  readonly servings: readonly { name: string; quantity: number; unit: 'g' | 'ml' }[];
}

export type Lookup =
  | { status: 'found'; product: BarcodeProduct }
  /** In the database by name, but with no calories or macros to log. */
  | { status: 'incomplete'; name: string }
  | { status: 'unknown' }
  | { status: 'unavailable'; reason: 'offline' | 'busy' | 'error' };

// Zod 4 requires a key even for unknown, so each is marked optional: the database leaves out what it does not know.
const loose = z.unknown().optional();
const productSchema = z.object({
  product_name: loose,
  brands: loose,
  quantity: loose,
  product_quantity_unit: loose,
  serving_size: loose,
  serving_quantity: loose,
  serving_quantity_unit: loose,
  categories_tags: loose,
  nutriments: z.record(z.string(), z.unknown()).optional(),
});
const replySchema = z.union([
  z.object({ status: z.literal(0) }),
  z.object({ status: z.literal(1), product: productSchema }),
]);

/** A finite number of zero or more from a number or a plain decimal string; null for anything else. */
function amount(value: unknown): number | null {
  const n = typeof value === 'string' && /^\d+(\.\d+)?$/.test(value.trim()) ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null;
}

// The most 100 g can hold; a larger figure is a typing mistake in the database, shown as unknown rather than logged.
const OFF_KEYS: Record<NutrientKey, { key: string; max: number }> = {
  kcal: { key: 'energy-kcal_100g', max: 900 },
  protein: { key: 'proteins_100g', max: 100 },
  carbs: { key: 'carbohydrates_100g', max: 100 },
  fat: { key: 'fat_100g', max: 100 },
  fibre: { key: 'fiber_100g', max: 100 },
};

const nutrientsOf = (nutriments: Record<string, unknown>) =>
  Object.fromEntries(
    NUTRIENT_KEYS.map((name) => {
      const { key, max } = OFF_KEYS[name];
      const value = amount(nutriments[key]);
      return [name, value === null || value > max ? null : Math.round(value * 100) / 100];
    }),
  ) as Nutrients;

const VOLUME_PACK = /(?:\b|\d)(?:ml|cl|dl|l|litres?|liters?|fl\.?\s*oz)\b/i;
const MASS_PACK = /\d\s*(?:g|gm|gms|grams?|kg)\b/i;
const DRINKS = /^en:(?:beverages|drinks|juices|waters|sodas|milks|fruit-juices|energy-drinks)$/;

/**
 * The stated unit; without one, what the pack is printed in. Only when neither says does a drink category mean millilitres:
 * a drink powder is filed under beverages and sold by weight.
 */
function unitOf(p: z.infer<typeof productSchema>): 'g' | 'ml' {
  const stated = text(p.product_quantity_unit, 10).toLowerCase();
  if (stated === 'g' || stated === 'ml') return stated;
  const pack = text(p.quantity, 40);
  if (VOLUME_PACK.test(pack)) return 'ml';
  if (MASS_PACK.test(pack)) return 'g';
  const drink =
    Array.isArray(p.categories_tags) &&
    p.categories_tags.some((tag) => typeof tag === 'string' && DRINKS.test(tag));
  return drink ? 'ml' : 'g';
}

/** The pack's own serving, only when it is given in the unit the values count: nothing is converted. */
function servingsOf(p: z.infer<typeof productSchema>, unit: 'g' | 'ml') {
  const quantity = amount(p.serving_quantity);
  const stated = text(p.serving_quantity_unit, 10).toLowerCase();
  const name = text(p.serving_size, 100);
  if (quantity === null || quantity <= 0 || quantity > 5000 || stated !== unit || !name) return [];
  return [{ name, quantity, unit }];
}

export function parseOffProduct(code: string, body: unknown): Lookup {
  const reply = replySchema.safeParse(body);
  if (!reply.success) return { status: 'unavailable', reason: 'error' };
  if (reply.data.status === 0) return { status: 'unknown' };
  const p = reply.data.product;
  const name = text(p.product_name, 100);
  if (!name) return { status: 'unknown' };
  const nutrients = nutrientsOf(p.nutriments ?? {});
  if (!hasEnergyOrMacro(nutrients)) return { status: 'incomplete', name };
  const unit = unitOf(p);
  return {
    status: 'found',
    product: {
      code,
      name,
      brand: text(text(p.brands, 500).split(',')[0], 100),
      pack: text(p.quantity, 40) || null,
      unit,
      nutrients,
      servings: servingsOf(p, unit),
    },
  };
}
