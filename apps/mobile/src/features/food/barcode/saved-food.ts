import type { Food, FoodDraft } from '@fitlog/domain';
import type { BarcodeProduct } from './off-product';

// AP-7: a scanned product is logged as one of the member's own foods, so the diary keeps a version of exactly what they
// reviewed. The barcode is written in the food's source line; the next scan of it finds that food without a lookup. The
// line also carries the licence and the product's page, which is the attribution the database asks for.

const barcodeTag = (code: string) => `barcode ${code}`;

export const offProductPage = (code: string) => `https://world.openfoodfacts.org/product/${code}`;

const OFF_CREDIT = 'Open Food Facts (ODbL)';

const offSource = (code: string) => `${OFF_CREDIT} · ${barcodeTag(code)} · ${offProductPage(code)}`;

/** Whether a food's values came from the database, so its attribution has to travel with them. */
export const isFromOff = (food: Food) => food.source.startsWith(OFF_CREDIT);

/** The product's page for a food whose values came from the database, to credit it wherever the food is listed. */
export const offPageOf = (food: Food): string | null =>
  isFromOff(food)
    ? (/https:\/\/world\.openfoodfacts\.org\/product\/\d{8,14}/.exec(food.source)?.[0] ?? null)
    : null;

/** The source line of a food the member types in from the pack because the database does not know the barcode. */
export const labelSource = (code: string) => `Pack label · ${barcodeTag(code)}`;

/** A copy of a scanned food drops the barcode, so one food answers the next scan of it. */
export const withoutBarcode = (source: string) =>
  source.replace(/(?: · )?\bbarcode \d{8,14}(?!\d)/, '');

export function savedFoodFor(foods: readonly Food[], ownerId: string, code: string): Food | null {
  const tag = new RegExp(`\\b${barcodeTag(code)}(?!\\d)`);
  return foods.find((f) => f.ownerId === ownerId && !f.archived && tag.test(f.source)) ?? null;
}

export function productFood(product: BarcodeProduct, id: string, ownerId: string): Food {
  return {
    id,
    version: 1,
    name: product.name,
    aliases: [],
    brand: product.brand,
    referenceQuantity: 100,
    referenceUnit: product.unit,
    nutrients: product.nutrients,
    micronutrients: product.micronutrients,
    servings: [...product.servings],
    source: offSource(product.code),
    sourceVersion: 'member:v1',
    ownerId,
    archived: false,
  };
}

export function productDraft(food: Food): FoodDraft {
  const { version: _v, sourceVersion: _s, ownerId: _o, archived: _a, ...draft } = food;
  return draft;
}
