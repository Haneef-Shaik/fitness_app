/** H-05: which measure a food starts on, what one press of − or + does, and that the preview is what is added. */
import {
  amountOfChoice,
  choicesFor,
  portionWeight,
  previewNutrients,
  stepAmount,
  type PortionChoice,
} from '../portions';
import { food, recipe } from './food-fixtures';

type Servings = ReturnType<typeof food>['servings'];
const grams = (entries: Record<string, number>): Servings =>
  Object.entries(entries).map(([name, quantity]) => ({ name, quantity, unit: 'g' }));
const withServings = (entries: Record<string, number>, kcal: number | null = 90) => ({
  kind: 'food' as const,
  food: food({
    servings: grams(entries),
    nutrients: { kcal, protein: 1, carbs: 20, fat: 0, fibre: null },
  }),
});
const labels = (entries: Record<string, number>, kcal?: number | null) =>
  choicesFor(withServings(entries, kcal)).map((choice) => choice.label);

describe('choicesFor', () => {
  it('starts on the whole food or a household measure, with grams one tap away and lab measures last', () => {
    expect(
      labels({ '1 cubic inch': 11, '1 oz': 28.35, '1 cup, sliced': 109, '1 medium': 182 }),
    ).toEqual(['1 medium', 'Grams', '1 cup, sliced', '1 oz', '1 cubic inch']);
  });

  it.each([
    ['only lab or imperial measures', { '1 cubic inch': 11, '1 oz': 28.35 }],
    ['a portion no one eats at once', { '1 melon': 4500 }],
    ['no portions', {}],
  ])('starts on 100 g with %s', (_what, entries: Record<string, number>) => {
    expect(choicesFor(withServings(entries))[0]).toMatchObject({ label: 'Grams', start: '100' });
  });

  it('starts a pack that only names a weight on that weight, typed in grams', () => {
    expect(choicesFor(withServings({ '30 g': 30 }))[0]).toMatchObject({
      label: 'Grams',
      start: '30',
    });
  });

  it('copes with a food whose energy is unknown', () => {
    expect(labels({ '1 katori': 150 }, null)[0]).toBe('1 katori');
  });

  it('logs a recipe by servings, and by weight when its cooked weight is known', () => {
    const of = (cookedYield: ReturnType<typeof recipe>['cookedYield']) =>
      choicesFor({ kind: 'recipe', recipe: recipe({ cookedYield }) }).map((c) => c.label);
    expect(of(null)).toEqual(['Servings']);
    expect(of({ quantity: 900, unit: 'g' })).toEqual(['Servings', 'Grams']);
  });
});

describe('what is shown is what is added', () => {
  const banana = withServings({ '1 banana': 126 }, 100);
  const key = choicesFor(banana)[0]!.key;

  it('previews and sends the same portion and count', () => {
    expect(amountOfChoice(banana.food, key, 2)).toEqual({
      kind: 'portion',
      name: '1 banana',
      count: 2,
    });
    expect(previewNutrients(banana, key, '2')?.kcal).toBe(252);
    expect(portionWeight(banana, key, '2')).toEqual({
      count: 2,
      name: '1 banana',
      quantity: 252,
      unit: 'g',
    });
  });

  it('keeps an unknown nutrient unknown', () => {
    expect(previewNutrients(banana, key, '2')?.fibre).toBeNull();
  });

  it.each(['', 'abc', '0', '-1'])('guesses nothing from the amount %p', (amount) => {
    expect(previewNutrients(banana, key, amount)).toBeNull();
    expect(portionWeight(banana, key, amount)).toBeNull();
  });
});

describe('stepAmount', () => {
  const count: PortionChoice = { key: 'a', label: 'a', start: '1', kind: 'count' };
  const weight: PortionChoice = { key: 'b', label: 'b', start: '100', kind: 'measure' };
  it.each([
    [count, '1', 1, '2'],
    [count, '1', -1, '0.5'],
    [count, '0.5', -1, '0.5'],
    [count, '0.5', 1, '1'],
    [count, '1.5', -1, '0.5'],
    [weight, '100', 1, '110'],
    [weight, '10', -1, '9'],
    [weight, '1', -1, '1'],
    [weight, '5', 1, '6'],
    [weight, 'abc', 1, '100'],
  ] as const)('%o from %s by %i is %s', (choice, amount, by, expected) => {
    expect(stepAmount(choice, amount, by)).toBe(expected);
  });
});
