import type { MealItem } from '@fitlog/domain';
import { summariseDiary } from '@fitlog/domain';
import {
  categoriesWithHistory,
  dayFigures,
  failureCopy,
  groupMeals,
  mealTotals,
  remainingLine,
  isDate,
  shiftDay,
} from '../food-diary';

const OWNER = '00000000-0000-4000-8000-0000000000aa';
let n = 0;
const item = (
  over: Partial<MealItem> & { kcal?: number | null; protein?: number | null },
): MealItem => {
  const { kcal = 100, protein = 10, ...rest } = over;
  n += 1;
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    ownerId: OWNER,
    label: 'Dal',
    foodId: null,
    quantity: 1,
    unit: 'serving',
    nutrients: { kcal, protein, carbs: null, fat: null, fibre: null },
    category: 'lunch',
    consumedAt: '2026-12-05T07:00:00Z',
    localDate: '2026-12-05',
    timezone: 'Asia/Kolkata',
    source: 'x',
    confirmed: true,
    estimate: false,
    revision: 1,
    deletedAt: null,
    ...rest,
  };
};
const day = (items: MealItem[], kcalTarget: number | null = 2000) =>
  summariseDiary(
    items,
    kcalTarget === null
      ? []
      : [
          {
            effectiveDate: '2026-11-01',
            kcal: kcalTarget,
            protein: 100,
            carbs: null,
            fat: null,
            fibre: null,
          },
        ],
    '2026-12-05',
    '2026-12-05',
  ).days[0]!;

describe('isDate', () => {
  it('accepts a real calendar date and refuses one that rolls over into the next month', () => {
    expect(isDate('2026-02-28')).toBe(true);
    expect(isDate('2026-02-31')).toBe(false);
    expect(isDate('2026-13-01')).toBe(false);
    expect(isDate('26-02-01')).toBe(false);
  });
});

describe('shiftDay', () => {
  it('moves a local date by whole days across a month end', () => {
    expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftDay('2026-12-01', -1)).toBe('2026-11-30');
  });
});

describe('dayFigures (AC18 on the Food screen)', () => {
  it('shows an unlogged day as not logged, with no figure at all (never 0)', () => {
    const figures = dayFigures(day([]));
    expect(figures.logged).toBe(false);
    expect(figures.rows.every((row) => row.known === null)).toBe(true);
  });

  it('keeps a value no item states unknown while stating the known subtotal of the others', () => {
    const figures = dayFigures(day([item({ kcal: null, protein: 20 })]));
    const kcal = figures.rows.find((row) => row.key === 'kcal')!;
    const protein = figures.rows.find((row) => row.key === 'protein')!;
    expect(kcal.known).toBeNull();
    expect(protein.known).toBe(20);
  });
});

describe('remainingLine', () => {
  it('says what is left under target', () => {
    const kcal = day([item({ kcal: 1500 })]).nutrients.kcal;
    expect(remainingLine(kcal)).toEqual({ kind: 'left', amount: 500 });
  });

  it('allows going over target and says by how much (AC18)', () => {
    const kcal = day([item({ kcal: 2300 })]).nutrients.kcal;
    expect(remainingLine(kcal)).toEqual({ kind: 'over', amount: 300 });
  });

  it('says only "at least" over when an unknown value could add more, and claims no remainder under target', () => {
    const over = day([item({ kcal: 2300 }), item({ kcal: null })]).nutrients.kcal;
    expect(remainingLine(over)).toEqual({ kind: 'overAtLeast', amount: 300 });
    const under = day([item({ kcal: 1500 }), item({ kcal: null })]).nutrients.kcal;
    expect(remainingLine(under)).toBeNull();
  });

  // Whole figures on the card must add up: 29.5 of 70 is 30 eaten and 40 left, never 30 and 41.
  it.each([
    [29.5, 70, 30, { kind: 'left', amount: 40 }],
    [40.5, 70, 41, { kind: 'left', amount: 29 }],
    [30, 70.5, 30, { kind: 'left', amount: 41 }],
    [69.6, 70, 70, { kind: 'reached' }],
    [70.4, 70, 70, { kind: 'reached' }],
    [79.5, 70, 80, { kind: 'over', amount: 10 }],
  ])('with %d of %d eaten, the shown figures add up', (eaten, aim, known, remaining) => {
    const figures = dayFigures(day([item({ kcal: eaten })], aim));
    const kcal = figures.rows.find((row) => row.key === 'kcal')!;
    expect(kcal).toMatchObject({ known, target: Math.round(aim), remaining });
    if (kcal.remaining?.kind === 'left')
      expect(kcal.known! + kcal.remaining.amount).toBe(kcal.target);
  });

  it('never says "at least 0 over" for an incomplete day that rounds to its target', () => {
    const close = day([item({ kcal: 2000.4 }), item({ kcal: null })]).nutrients.kcal;
    expect(remainingLine(close)).toBeNull();
  });

  it('says nothing without a target or without anything logged', () => {
    expect(remainingLine(day([item({ kcal: 1500 })], null).nutrients.kcal)).toBeNull();
    expect(remainingLine(day([]).nutrients.kcal)).toBeNull();
  });
});

describe('groupMeals and mealTotals', () => {
  it('groups a day by category, keeps a historical category the list no longer has, and drops deleted items', () => {
    const items = [
      item({ category: 'lunch' }),
      item({ category: 'pre-workout' }),
      item({ category: 'lunch', deletedAt: '2026-12-05T08:00:00Z' }),
    ];
    const groups = groupMeals(items, ['breakfast', 'lunch', 'dinner', 'snack']);
    expect(groups.map((g) => g.category)).toEqual([
      'breakfast',
      'lunch',
      'dinner',
      'snack',
      'pre-workout',
    ]);
    expect(groups.find((g) => g.category === 'lunch')!.items).toHaveLength(1);
    expect(groups.find((g) => g.category === 'breakfast')!.items).toHaveLength(0);
  });

  it('totals a meal with unknown kept unknown', () => {
    const totals = mealTotals([
      item({ kcal: 100, protein: null }),
      item({ kcal: 50, protein: null }),
    ]);
    expect(totals.kcal).toMatchObject({ known: 150, incomplete: false });
    expect(totals.protein).toMatchObject({ known: null });
  });
});

describe('categoriesWithHistory', () => {
  it('lists the default categories first, then any used only in history', () => {
    expect(
      categoriesWithHistory(['breakfast', 'lunch'], [item({ category: 'late snack' })]),
    ).toEqual(['breakfast', 'lunch', 'late snack']);
  });
});

describe('failureCopy (never the server’s words)', () => {
  it.each([
    [{ code: '22023', message: 'Invalid meal: SELECT secret' }, 'foodErrInvalid'],
    [{ code: '40001', message: 'Meal item changed' }, 'foodErrChanged'],
    [{ code: '42501', message: 'Meal item not found' }, 'foodErrNotFound'],
    [{ code: null, message: 'Network request failed' }, 'foodErrOffline'],
    [{ code: null, message: '' }, 'foodErrGeneral'],
    [{ code: 'XX000', message: 'boom' }, 'foodErrGeneral'],
  ] as const)('maps %j to %s', (failure, key) => {
    expect(failureCopy(failure)).toBe(key);
  });

  it('keeps the target replace confirmation as its own message', () => {
    expect(
      failureCopy({
        code: '40001',
        message: 'A target already starts on that date; confirm to replace it',
      }),
    ).toBe('foodTargetReplace');
  });
});
