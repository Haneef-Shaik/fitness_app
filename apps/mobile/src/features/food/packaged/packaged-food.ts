import type { Food } from '@fitlog/domain';
import type { PackagedFood } from '@/data/food-catalogue';
import type { BarcodeProduct } from '../barcode/off-product';
import { savedFoodFor } from '../barcode/saved-food';

// A catalogue product is logged the way a scanned one is (AP-7): it becomes the member's own food, marked with its barcode,
// so the diary keeps a version of what they reviewed and a later scan or search finds that food.

/** The product as a scan would give it. The catalogue holds no vitamins or minerals, so none are claimed. */
export const packagedProduct = (item: PackagedFood): BarcodeProduct => ({
  code: item.code,
  name: item.name,
  brand: item.brand,
  pack: null,
  unit: 'g',
  nutrients: item.nutrients,
  micronutrients: {},
  servings: item.portions,
});

export type PackagedRow =
  | { readonly kind: 'product'; readonly product: BarcodeProduct }
  /** The member's own copy, found by the product's name when its present name does not match the search. */
  | { readonly kind: 'saved'; readonly food: Food };

/** The rows to show under the results in `shown`: a product the member already has is never listed beside their own copy. */
export function packagedRows(
  items: readonly PackagedFood[],
  foods: readonly Food[],
  ownerId: string,
  shown: ReadonlySet<string>,
): PackagedRow[] {
  return items.flatMap((item): PackagedRow[] => {
    const saved = savedFoodFor(foods, ownerId, item.code);
    if (!saved) return [{ kind: 'product', product: packagedProduct(item) }];
    return shown.has(saved.id) ? [] : [{ kind: 'saved', food: saved }];
  });
}
