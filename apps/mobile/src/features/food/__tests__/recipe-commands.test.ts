import {
  FieldError,
  recipeArchiveOperation,
  recipeDraftFrom,
  recipeSaveOperation,
  type RecipeForm,
} from '../food-commands';

const OWNER = '00000000-0000-4000-8000-0000000000aa';
const OP = '00000000-0000-4000-8000-0000000000b1';
const RECIPE = '00000000-0000-4000-8000-0000000000d1';
const ING = '00000000-0000-4000-8000-0000000000d2';
const FOOD = '00000000-0000-4000-8000-0000000000d3';

const form: RecipeForm = {
  name: 'Rajma chawal',
  servings: '4',
  notes: '',
  cookedYield: null,
  ingredients: [
    { id: ING, foodId: FOOD, foodVersion: 3, name: 'Rajma, dry', quantity: '250', unit: 'g' },
  ],
};

describe('recipeDraftFrom', () => {
  it('builds a recipe from the form with each ingredient by amount in its food’s unit and the version it was picked at', () => {
    expect(recipeDraftFrom(RECIPE, form)).toEqual({
      id: RECIPE,
      name: 'Rajma chawal',
      yieldServings: 4,
      cookedYield: null,
      ingredients: [
        {
          id: ING,
          foodId: FOOD,
          foodVersion: 3,
          amount: { kind: 'reference', quantity: 250, unit: 'g' },
        },
      ],
      notes: '',
    });
  });

  it('carries a cooked yield through unchanged, so editing a recipe never drops it', () => {
    const draft = recipeDraftFrom(RECIPE, { ...form, cookedYield: { quantity: 900, unit: 'g' } });
    expect(draft.cookedYield).toEqual({ quantity: 900, unit: 'g' });
  });

  it('accepts a decimal comma for servings and an amount', () => {
    const draft = recipeDraftFrom(RECIPE, {
      ...form,
      servings: '2,5',
      ingredients: [{ ...form.ingredients[0]!, quantity: '12,5' }],
    });
    expect(draft.yieldServings).toBe(2.5);
    expect(draft.ingredients[0]!.amount).toMatchObject({ quantity: 12.5 });
  });

  it.each([
    ['a blank name', { name: '  ' }],
    ['no servings', { servings: '' }],
    ['zero servings', { servings: '0' }],
    ['text servings', { servings: 'two' }],
    ['no ingredients', { ingredients: [] }],
    ['a blank ingredient amount', { ingredients: [{ ...form.ingredients[0]!, quantity: '' }] }],
    ['a zero ingredient amount', { ingredients: [{ ...form.ingredients[0]!, quantity: '0' }] }],
  ])('refuses %s with a message about the member’s input, before any send', (_label, patch) => {
    expect(() => recipeDraftFrom(RECIPE, { ...form, ...patch })).toThrow(FieldError);
  });
});

describe('recipeSaveOperation and recipeArchiveOperation', () => {
  it('saves at base 0 to create and at the seen version to edit', () => {
    const recipe = recipeDraftFrom(RECIPE, form);
    expect(recipeSaveOperation(OWNER, OP, recipe, 0)).toMatchObject({
      kind: 'recipe.save',
      entityId: RECIPE,
      baseRevision: 0,
      payload: { recipe },
    });
    expect(recipeSaveOperation(OWNER, OP, recipe, 2).baseRevision).toBe(2);
  });

  it('archives or restores against the version seen', () => {
    expect(recipeArchiveOperation(OWNER, OP, RECIPE, 2, true)).toMatchObject({
      kind: 'recipe.archive',
      entityId: RECIPE,
      baseRevision: 2,
      payload: { archived: true },
    });
  });
});
