/** AP-7: a scanned product becomes the member’s own food, marked with its barcode so the next scan finds it. */
import { foodDraftSchema, foodSchema } from '@fitlog/domain';
import { food, OWNER } from '../../__tests__/food-fixtures';
import type { BarcodeProduct } from '../off-product';
import { labelSource, productDraft, productFood, savedFoodFor } from '../saved-food';

const product: BarcodeProduct = {
  code: '8901262010320',
  name: 'Amul Butter',
  brand: 'Amul',
  pack: '200gm',
  unit: 'g',
  nutrients: { kcal: 724, protein: 1, carbs: 0, fat: 80, fibre: null },
  micronutrients: { sodium: { amount: 0.6, unit: 'g' } },
  servings: [{ name: '10gm', quantity: 10, unit: 'g' }],
};
const ID = '00000000-0000-4000-8000-000000000777';

describe('productFood', () => {
  it('is a per-100 food of the member’s own, with its licence, barcode and product link', () => {
    const made = foodSchema.parse(productFood(product, ID, OWNER));
    expect(made).toMatchObject({
      id: ID,
      version: 1,
      ownerId: OWNER,
      name: 'Amul Butter',
      referenceQuantity: 100,
      referenceUnit: 'g',
      archived: false,
    });
    expect(made.source).toBe(
      'Open Food Facts (ODbL) · barcode 8901262010320 · https://world.openfoodfacts.org/product/8901262010320',
    );
    expect(() => foodDraftSchema.parse(productDraft(made))).not.toThrow();
  });

  it('keeps the listed vitamins and minerals, in their units, on what is saved', () => {
    const draft = productDraft(productFood(product, ID, OWNER));
    expect(draft.micronutrients).toEqual({ sodium: { amount: 0.6, unit: 'g' } });
    expect(productFood({ ...product, micronutrients: {} }, ID, OWNER).micronutrients).toEqual({});
  });
});

describe('a drink', () => {
  it('stays in millilitres on the food and on what is saved', () => {
    const made = productFood({ ...product, unit: 'ml', servings: [] }, ID, OWNER);
    expect(made.referenceUnit).toBe('ml');
    expect(productDraft(made).referenceUnit).toBe('ml');
  });
});

describe('savedFoodFor', () => {
  const saved = productFood(product, ID, OWNER);

  it('finds the member’s food made from the barcode, or typed in from the label', () => {
    expect(savedFoodFor([food(), saved], OWNER, product.code)).toBe(saved);
    const typed = food({ ownerId: OWNER, source: labelSource('2000000000008') });
    expect(savedFoodFor([typed], OWNER, '2000000000008')).toBe(typed);
  });

  it('never takes an archived food, someone else’s, the catalogue’s or a longer number', () => {
    for (const other of [
      { ...saved, archived: true },
      { ...saved, ownerId: '00000000-0000-4000-8000-0000000000bb' },
      { ...saved, ownerId: null },
      { ...saved, source: 'barcode 89012620103201' },
    ])
      expect(savedFoodFor([other], OWNER, product.code)).toBeNull();
  });
});
