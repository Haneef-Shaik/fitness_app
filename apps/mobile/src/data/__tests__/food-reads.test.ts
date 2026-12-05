import { favouriteFromRow, recipeFromRow } from '../food-reads';

const row = {
  id: '00000000-0000-4000-8000-0000000000a1',
  owner_id: '00000000-0000-4000-8000-0000000000aa',
  version: 2,
  name: 'Post-workout shake',
  yield_servings: 2,
  cooked_yield: null,
  ingredients: [
    {
      id: '00000000-0000-4000-8000-0000000000b1',
      foodId: '00000000-0000-4000-8000-0000000000c1',
      foodVersion: 1,
      name: 'Whey',
      quantity: 30,
      unit: 'g',
      nutrients: { kcal: 120, protein: 24, carbs: 2, fat: 1, fibre: null },
    },
  ],
  nutrients: { kcal: 60, protein: 12, carbs: 1, fat: 0.5, fibre: null },
  incomplete: true,
  notes: '',
  archived: false,
  created_at: '2026-12-05T00:00:00Z',
  updated_at: '2026-12-05T00:00:00Z',
};

describe('recipeFromRow', () => {
  it('reads a recipe row, keeping an unknown nutrient unknown (never zero)', () => {
    const recipe = recipeFromRow(row);
    expect(recipe.name).toBe('Post-workout shake');
    expect(recipe.yieldServings).toBe(2);
    expect(recipe.nutrients.fibre).toBeNull();
    expect(recipe.incomplete).toBe(true);
    expect(recipe.ingredients[0]).toMatchObject({ name: 'Whey', quantity: 30, unit: 'g' });
  });

  it('refuses a row whose nutrients are not numbers or null', () => {
    expect(() =>
      recipeFromRow({ ...row, nutrients: { ...row.nutrients, protein: 'lots' } }),
    ).toThrow();
  });

  it('refuses a row with no ingredients', () => {
    expect(() => recipeFromRow({ ...row, ingredients: [] })).toThrow();
  });
});

describe('favouriteFromRow', () => {
  it('reads a favourite of a food or a recipe', () => {
    expect(favouriteFromRow({ kind: 'recipe', subject_id: row.id })).toEqual({
      kind: 'recipe',
      id: row.id,
    });
  });

  it('refuses a kind that is neither', () => {
    expect(() => favouriteFromRow({ kind: 'drink', subject_id: row.id })).toThrow();
  });
});
