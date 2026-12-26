import { localHour, mealForAdding, mealForHour } from '../meal-choice';

const DEFAULTS = ['breakfast', 'lunch', 'dinner', 'snack'];

describe('localHour', () => {
  it('reads the member’s clock, not the phone’s', () => {
    const now = new Date('2026-12-05T18:45:00Z');
    expect(localHour(now, 'UTC')).toBe(18);
    expect(localHour(now, 'Asia/Kolkata')).toBe(0);
    expect(localHour(now, 'America/New_York')).toBe(13);
  });
});

describe('mealForHour', () => {
  it.each([
    [3, 'snack'],
    [4, 'breakfast'],
    [10, 'breakfast'],
    [11, 'lunch'],
    [14, 'lunch'],
    [15, 'snack'],
    [17, 'snack'],
    [18, 'dinner'],
    [21, 'dinner'],
    [23, 'snack'],
  ])('at %i:00 the default list gives %s', (hour, meal) => {
    expect(mealForHour(DEFAULTS, hour)).toBe(meal);
  });

  it('finds the meal wherever the member put it', () => {
    expect(mealForHour(['snack', 'dinner', 'breakfast', 'lunch'], 8)).toBe('breakfast');
  });

  it('uses a renamed meal, which keeps its place in the list', () => {
    expect(mealForHour(['Tiffin', 'lunch', 'dinner', 'snack'], 8)).toBe('Tiffin');
    expect(mealForHour(['breakfast', 'Office lunch', 'dinner', 'snack'], 12)).toBe('Office lunch');
    expect(mealForHour(['breakfast', 'lunch', 'Supper', 'snack'], 21)).toBe('Supper');
  });

  it('spreads a list of the member’s own names over the day', () => {
    const own = ['Meal 1', 'Meal 2', 'Meal 3', 'Meal 4'];
    expect([8, 12, 16, 21].map((hour) => mealForHour(own, hour))).toEqual([
      'Meal 1',
      'Meal 2',
      'Meal 3',
      'Meal 4',
    ]);
  });

  it('falls back to the nearest meal left when one was removed', () => {
    expect(mealForHour(['breakfast', 'lunch', 'dinner'], 16)).toBe('dinner');
    expect(mealForHour(['lunch', 'dinner'], 8)).toBe('lunch');
    expect(mealForHour(['Everything'], 8)).toBe('Everything');
  });
});

describe('mealForAdding', () => {
  const day = '2026-12-04';
  const today = '2026-12-05';
  const item = (category: string, localDate = day, deletedAt: string | null = null) => ({
    category,
    localDate,
    deletedAt,
  });

  it('goes by the clock today, whatever is logged already', () => {
    expect(
      mealForAdding({
        categories: DEFAULTS,
        items: [item('dinner', today)],
        day: today,
        today,
        hour: 21,
      }),
    ).toBe('dinner');
  });

  it('on another day starts on the first meal with nothing in it, not on the clock', () => {
    const items = [item('breakfast'), item('lunch', day, '2026-12-04T10:00:00Z')];
    expect(mealForAdding({ categories: DEFAULTS, items, day, today, hour: 21 })).toBe('lunch');
    expect(mealForAdding({ categories: DEFAULTS, items: [], day, today, hour: 21 })).toBe(
      'breakfast',
    );
  });

  it('goes back to the clock when every meal of that day has something', () => {
    const items = DEFAULTS.map((name) => item(name));
    expect(mealForAdding({ categories: DEFAULTS, items, day, today, hour: 12 })).toBe('lunch');
  });
});
