/** A catalogue product as the food the member would log, and never listed beside the copy they already have. */
import { foodDraftSchema, foodSchema } from '@fitlog/domain';
import products from '../../../../../../../content/foods/open-food-facts.json';
import { food, OWNER } from '../../__tests__/food-fixtures';
import { readBarcode } from '../../barcode/barcode';
import { offPageOf, productDraft, productFood, savedFoodFor } from '../../barcode/saved-food';
import { packagedProduct, packagedRows } from '../packaged-food';

const ID = '00000000-0000-4000-8000-000000000777';
const butter = {
  code: '8901262010320',
  name: 'Amul Butter',
  brand: 'Amul',
  nutrients: { kcal: 724, protein: 1, carbs: 0, fat: 80, fibre: null },
  portions: [{ name: '10gm', quantity: 10, unit: 'g' as const }],
};
const catalogue = products.records.map((r) => ({
  code: r.sourceRecordId,
  name: r.name,
  brand: r.brand,
  nutrients: r.nutrients,
  portions: r.portions.map((p) => ({ ...p, unit: 'g' as const })),
}));

describe('every product of the committed catalogue', () => {
  it('becomes a food the server’s save accepts, with its credit and its link', () => {
    expect(catalogue.length).toBeGreaterThan(400);
    for (const item of catalogue) {
      const made = foodSchema.parse(productFood(packagedProduct(item), ID, OWNER));
      expect(() => foodDraftSchema.parse(productDraft(made))).not.toThrow();
      expect(offPageOf(made)).toBe(`https://world.openfoodfacts.org/product/${item.code}`);
    }
  });

  it('is found again by a scan of its pack', () => {
    for (const item of catalogue) {
      const saved = productFood(packagedProduct(item), ID, OWNER);
      const scanned = readBarcode(item.code);
      expect(scanned && savedFoodFor([saved], OWNER, scanned.code)).toBe(saved);
    }
  });
});

describe('packagedRows', () => {
  const saved = productFood(packagedProduct(butter), ID, OWNER);

  it('lists a product the member has not logged', () => {
    expect(packagedRows([butter], [food()], OWNER, new Set())).toEqual([
      { kind: 'product', product: packagedProduct(butter) },
    ]);
  });

  it('leaves out a product whose saved copy is already in the results above', () => {
    expect(packagedRows([butter], [saved], OWNER, new Set([saved.id]))).toEqual([]);
  });

  it('gives the member’s own copy when the search did not find it by its present name', () => {
    const renamed = { ...saved, name: 'Toast topping' };
    expect(packagedRows([butter], [renamed], OWNER, new Set())).toEqual([
      { kind: 'saved', food: renamed },
    ]);
  });

  it('lists the product again once the copy is archived', () => {
    const rows = packagedRows([butter], [{ ...saved, archived: true }], OWNER, new Set());
    expect(rows[0]?.kind).toBe('product');
  });
});

describe('offPageOf', () => {
  it('is null for a food that did not come from Open Food Facts', () => {
    expect(offPageOf(food())).toBeNull();
    expect(offPageOf(food({ source: 'Pack label · barcode 8901262010320' }))).toBeNull();
    expect(
      offPageOf(food({ source: 'mine https://world.openfoodfacts.org/product/8901262010320' })),
    ).toBeNull();
  });
});
