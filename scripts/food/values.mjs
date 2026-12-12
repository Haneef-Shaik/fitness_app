// Turning source fields into catalogue values. The rule that runs through all of it (PRD 9.1): a value the source does not
// state stays null, so it can never become 0, and a serving stated in millilitres is never read as grams (no unknown
// density becomes 1 ml = 1 g). A value the source states as 0 stays 0.

/** A value to two decimals: sources give long floating-point tails that are not measurements (428.57142857143). */
export const round2 = (value) => (value === null ? null : Math.round(value * 100) / 100);

/** A finite, non-negative number from a source field, or null when the field is blank, unreadable or negative. */
export function amountOrNull(raw) {
  if (raw === undefined || raw === null) return null;
  const text = String(raw).trim();
  if (text === '' || !/^\d+(?:\.\d+)?$/.test(text)) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

const USDA_BY_ID = {
  kcal: ['1008'],
  protein: ['1003'],
  carbs: ['1005'],
  fat: ['1004'],
  fibre: ['1079'],
};
const USDA_BY_NUMBER = {
  kcal: ['208'],
  protein: ['203'],
  carbs: ['205'],
  fat: ['204'],
  fibre: ['291'],
};
// Foundation Foods often state energy only through the Atwater factors (specific, then general).
const ATWATER_FALLBACK = ['2048', '2047'];

/**
 * The five tracked nutrients per 100 g from a USDA food's nutrient map (nutrient key -> amount text). Survey (FNDDS) files
 * key nutrients by nutrient number (`number`); Foundation and SR Legacy by nutrient id (`id`).
 */
export function usdaNutrients(map, keyedBy) {
  const keys = keyedBy === 'number' ? USDA_BY_NUMBER : USDA_BY_ID;
  const pick = (candidates) => {
    for (const key of candidates) {
      const value = amountOrNull(map[key]);
      if (value !== null) return value;
    }
    return null;
  };
  const energy = keyedBy === 'number' ? keys.kcal : [...keys.kcal, ...ATWATER_FALLBACK];
  return {
    kcal: round2(pick(energy)),
    protein: round2(pick(keys.protein)),
    carbs: round2(pick(keys.carbs)),
    fat: round2(pick(keys.fat)),
    fibre: round2(pick(keys.fibre)),
  };
}

const NOT_A_MEASURE = /^(?:quantity not specified|undetermined)$/i;
const MAX_PORTIONS = 12;

/**
 * Household portions of a USDA food, each with the gram weight the source states for it. A row without a positive gram weight
 * is dropped, and the unit is always grams: a volume measure (a cup) keeps its stated gram weight and is never turned into
 * millilitres.
 */
export function usdaPortions(rows, measureUnits) {
  const seen = new Set();
  const out = [];
  for (const row of rows) {
    const grams = amountOrNull(row.gram_weight);
    if (grams === null || grams <= 0) continue;
    const description = (row.portion_description ?? '').trim();
    let name;
    if (description !== '' && !NOT_A_MEASURE.test(description)) name = description;
    else if (description !== '') continue;
    else {
      const unit = measureUnits.get(row.measure_unit_id) ?? '';
      const amount = amountOrNull(row.amount);
      const modifier = /^\d+$/.test((row.modifier ?? '').trim()) ? '' : (row.modifier ?? '').trim();
      const undetermined = unit === '' || NOT_A_MEASURE.test(unit);
      // SR Legacy states household measures as "undetermined" unit plus a modifier ("slice", "cup, chopped").
      if (undetermined && modifier === '') continue;
      if (amount === null || amount <= 0) continue;
      const measure = undetermined ? modifier : `${unit}${modifier ? `, ${modifier}` : ''}`;
      name = /^\d/.test(measure) ? measure : `${amount} ${measure}`;
    }
    name = name.replace(/\s+/g, ' ').slice(0, 100);
    if (seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push({ name, quantity: grams, unit: 'g' });
    if (out.length === MAX_PORTIONS) break;
  }
  return out;
}

/** The five nutrients per 100 g from an Open Food Facts row. Blank fields are null. */
export function offNutrients(row) {
  return {
    kcal: round2(amountOrNull(row['energy-kcal_100g'])),
    protein: round2(amountOrNull(row.proteins_100g)),
    carbs: round2(amountOrNull(row.carbohydrates_100g)),
    fat: round2(amountOrNull(row.fat_100g)),
    fibre: round2(amountOrNull(row.fiber_100g)),
  };
}

const GRAM_SERVING = /(?:^|[\s(\d])g(?:rams?)?\b/i;
const VOLUME_SERVING = /\b(?:ml|cl|dl|l|litres?|liters?|fl\.?\s*oz|cups?)\b/i;

/**
 * The pack's own serving as a gram portion, only when its text says grams. Open Food Facts fills serving_quantity for a
 * "250 ml" serving too, so a serving in millilitres (or any text that never says grams) yields null, not 250 g.
 */
export function offServing(row) {
  const text = (row.serving_size ?? '').trim();
  const grams = amountOrNull(row.serving_quantity);
  if (text === '' || grams === null || grams <= 0) return null;
  if (VOLUME_SERVING.test(text) || !GRAM_SERVING.test(text)) return null;
  return { name: text.replace(/\s+/g, ' ').slice(0, 100), quantity: grams, unit: 'g' };
}
