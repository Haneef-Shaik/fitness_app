import {
  FieldError,
  failureText,
  favouriteOperation,
  foodAmountMealDraft,
  foodDraftFrom,
  recipeMealDraft,
  foodSaveOperation,
  mealEditOperation,
  mealStateOperation,
  parseNumber,
} from '../food-commands';

const OWNER = '00000000-0000-4000-8000-0000000000aa';
const OP = '00000000-0000-4000-8000-0000000000b1';
const FOOD = '00000000-0000-4000-8000-0000000000c1';
const form = {
  name: "Mom's rajma",
  brand: '',
  quantity: '100',
  unit: 'g' as const,
  kcal: '142',
  protein: '8.7',
  carbs: '19',
  fat: '3,2',
  fibre: '',
  source: '',
  servings: [{ name: '1 katori', quantity: '150' }],
};

describe('parseNumber', () => {
  it('raises a FieldError, not a plain Error, so a screen can tell its own message from a server one', () => {
    expect(() => parseNumber('1e3')).toThrow(FieldError);
  });
});

describe('foodDraftFrom', () => {
  it('builds a custom food: blank nutrients unknown, a decimal comma accepted, servings in the reference unit', () => {
    const draft = foodDraftFrom(FOOD, form);
    expect(draft.nutrients).toEqual({ kcal: 142, protein: 8.7, carbs: 19, fat: 3.2, fibre: null });
    expect(draft.referenceQuantity).toBe(100);
    expect(draft.servings).toEqual([{ name: '1 katori', quantity: 150, unit: 'g' }]);
  });

  it('needs calories or one macro (PRD 9.1) and says so in the member’s language, not as a server message', () => {
    const blank = { ...form, kcal: '', protein: '', carbs: '', fat: '', fibre: '8' };
    expect(() => foodDraftFrom(FOOD, blank)).toThrow(FieldError);
    expect(() => foodDraftFrom(FOOD, blank)).toThrow(
      'Enter calories or at least one of protein, carbs or fat.',
    );
  });

  it('needs a name', () => {
    expect(() => foodDraftFrom(FOOD, { ...form, name: '  ' })).toThrow(FieldError);
  });
});

describe('foodSaveOperation', () => {
  it('creates at base 0 and edits at the version the member saw (the server writes the next one)', () => {
    const draft = foodDraftFrom(FOOD, form);
    expect(foodSaveOperation(OWNER, OP, draft, 0).baseRevision).toBe(0);
    const edit = foodSaveOperation(OWNER, OP, draft, 3);
    expect(edit).toMatchObject({ kind: 'food.save', entityId: FOOD, baseRevision: 3 });
  });
});

describe('meal item commands', () => {
  const meal = {
    id: FOOD,
    source: 'quick' as const,
    label: 'Samosa',
    nutrients: { kcal: 260, protein: null, carbs: null, fat: null, fibre: null },
    category: 'snack',
    consumedAt: '2026-12-05T10:00:00.000Z',
    localDate: '2026-12-05',
    timezone: 'Asia/Kolkata',
  };

  it('edits against the revision the member saw', () => {
    expect(mealEditOperation(OWNER, OP, meal, 2)).toMatchObject({
      kind: 'meal.edit',
      entityId: FOOD,
      baseRevision: 2,
    });
  });

  it('deletes and restores against the current revision', () => {
    expect(mealStateOperation('meal.delete', OWNER, OP, FOOD, 2)).toMatchObject({
      kind: 'meal.delete',
      baseRevision: 2,
    });
    expect(mealStateOperation('meal.restore', OWNER, OP, FOOD, 3)).toMatchObject({
      kind: 'meal.restore',
      baseRevision: 3,
    });
  });
});

describe('failureText', () => {
  it('shows a local validation message as written', () => {
    expect(failureText(new FieldError('Enter a number'))).toBe('Enter a number');
  });

  it('never shows a server error’s own words, whether it is an Error or a plain object', () => {
    const serverError = Object.assign(new Error('insert into meal_items ... token sb_secret_123'), {
      code: '22023',
    });
    expect(failureText(serverError)).toBe(
      'Some values aren’t valid. Check them and try again. Nothing was saved.',
    );
    expect(failureText({ code: '42501', message: 'row-level security policy' })).toBe(
      'This isn’t available any more.',
    );
  });

  it('says offline for a failed fetch and keeps an unknown failure generic', () => {
    expect(failureText({ code: '', message: 'TypeError: Network request failed' })).toContain(
      'offline',
    );
    expect(failureText(new Error('boom'))).toBe('That didn’t save. Nothing was lost. Try again.');
    expect(failureText(undefined)).toBe('That didn’t save. Nothing was lost. Try again.');
  });
});

describe('portion, recipe and favourite commands', () => {
  const when = {
    id: FOOD,
    category: 'dinner',
    consumedAt: '2026-12-05T14:00:00.000Z',
    localDate: '2026-12-05',
    timezone: 'Asia/Kolkata',
  };
  const food = { id: FOOD, version: 3 } as never;

  it('logs a household portion by its name and count, naming the food version the member saw', () => {
    const meal = foodAmountMealDraft(when, food, { kind: 'portion', name: '1 piece', count: 1.5 });
    expect(meal).toMatchObject({
      source: 'food',
      foodId: FOOD,
      foodVersion: 3,
      amount: { kind: 'portion', name: '1 piece', count: 1.5 },
    });
  });

  it('logs a recipe by servings, and refuses a blank or non-numeric amount before any send', () => {
    const meal = recipeMealDraft(when, { id: FOOD, version: 2 } as never, '1,5', 'serving');
    expect(meal).toMatchObject({
      source: 'recipe',
      recipeId: FOOD,
      recipeVersion: 2,
      amount: { kind: 'reference', quantity: 1.5, unit: 'serving' },
    });
    expect(() => recipeMealDraft(when, { id: FOOD, version: 2 } as never, '', 'serving')).toThrow(
      FieldError,
    );
    expect(() => recipeMealDraft(when, { id: FOOD, version: 2 } as never, '-1', 'serving')).toThrow(
      FieldError,
    );
  });

  it('sets and clears a favourite at base 0 for a food or a recipe', () => {
    expect(favouriteOperation(OWNER, OP, 'recipe', FOOD, true)).toMatchObject({
      kind: 'favourite.set',
      entityId: FOOD,
      baseRevision: 0,
      payload: { subject: 'recipe', favourite: true },
    });
    expect(favouriteOperation(OWNER, OP, 'food', FOOD, false).payload).toEqual({
      subject: 'food',
      favourite: false,
    });
  });
});
