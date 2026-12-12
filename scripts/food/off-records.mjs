import { sentenceCase, tidy } from './normalise.mjs';
import { offNutrients, offServing } from './values.mjs';

// One Open Food Facts product row (already filtered to India) into a catalogue record. The dump states nutrition per 100 g
// even for a drink (a litre is treated as a kilogram), so a liquid product is refused outright rather than stored with an
// assumed density. Photos are never read: no image column exists in the working rows.

export const REFUSAL = Object.freeze({
  code: 'barcode is not 8 to 14 digits',
  name: 'no product name',
  foreign:
    'barcode is not an Indian one (GS1 prefix 890): a product merely also sold in India is not India-focused',
  liquid: 'liquid product (millilitre pack or drink category): the dump gives no density',
});
const VOLUME_PACK = /(?:\b|\d)(?:ml|cl|dl|l|litres?|liters?|fl\.?\s*oz)\b/i;
const DRINK_CATEGORY =
  /(?:^|,)en:(?:beverages|drinks|juices|waters|sodas|milks|plant-based-milk|fruit-juices|non-alcoholic-beverages|energy-drinks|teas|coffees)(?:,|$)/;

/** { record } for a usable row, { refusal } for one that cannot be a record. dumpVersion is the export's date. */
export function buildOffRecord(row, dumpVersion) {
  const code = (row.code ?? '').trim();
  if (!/^\d{8,14}$/.test(code)) return { refusal: REFUSAL.code };
  if (!code.startsWith('890')) return { refusal: REFUSAL.foreign };
  const name = sentenceCase(row.product_name ?? '');
  if (name === '') return { refusal: REFUSAL.name };
  if (VOLUME_PACK.test(row.quantity ?? '') || DRINK_CATEGORY.test(row.categories_tags ?? ''))
    return { refusal: REFUSAL.liquid };
  const serving = offServing(row);
  const modified = Number(row.last_modified_t);
  return {
    record: {
      sourceRecordId: code,
      sourceVersion: dumpVersion,
      sourceUrl: `https://world.openfoodfacts.org/product/${code}`,
      lastModified:
        Number.isFinite(modified) && modified > 0
          ? new Date(modified * 1000).toISOString().slice(0, 10)
          : null,
      name,
      brand: tidy((row.brands ?? '').split(',')[0]).slice(0, 100),
      packQuantity: tidy(row.quantity ?? '').slice(0, 40) || null,
      referenceQuantity: 100,
      referenceUnit: 'g',
      nutrients: offNutrients(row),
      portions: serving ? [serving] : [],
    },
  };
}
