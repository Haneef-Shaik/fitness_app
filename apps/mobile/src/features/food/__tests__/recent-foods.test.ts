import { lastPortions, recentFoods } from '../recent-foods';
import { food, meal } from './food-fixtures';

const dal = food({ name: 'Dal' });
const rice = food({ name: 'Rice' });
const old = food({ name: 'Old bar', archived: true });
const foods = [dal, rice, old];
const at = (foodId: string | null, consumedAt: string, deletedAt: string | null = null) =>
  meal({ foodId, consumedAt, deletedAt });

describe('recentFoods', () => {
  it('lists each food once, the last logged first', () => {
    const meals = [
      at(dal.id, '2026-12-01T08:00:00Z'),
      at(rice.id, '2026-12-03T08:00:00Z'),
      at(dal.id, '2026-12-04T08:00:00Z'),
      at(rice.id, '2026-12-02T08:00:00Z'),
    ];
    expect(recentFoods(meals, foods).map((f) => f.name)).toEqual(['Dal', 'Rice']);
  });

  it('leaves out quick adds, deleted entries, archived foods and foods not on the device', () => {
    const meals = [
      at(null, '2026-12-04T08:00:00Z'),
      at(dal.id, '2026-12-04T08:00:00Z', '2026-12-04T09:00:00Z'),
      at(old.id, '2026-12-04T08:00:00Z'),
      at('00000000-0000-4000-8000-000000009999', '2026-12-04T08:00:00Z'),
    ];
    expect(recentFoods(meals, foods)).toEqual([]);
  });

  it('stops at the limit', () => {
    const many = Array.from({ length: 12 }, (_, i) => food({ name: `Food ${i}` }));
    const meals = many.map((f, i) => at(f.id, `2026-12-04T08:${10 + i}:00Z`));
    expect(recentFoods(meals, many).map((f) => f.name)[0]).toBe('Food 11');
    expect(recentFoods(meals, many)).toHaveLength(8);
  });
});

describe('lastPortions', () => {
  it('keeps the latest entry of each food: how much, in what, and its calories', () => {
    const meals = [
      meal({
        foodId: dal.id,
        consumedAt: '2026-12-01T08:00:00Z',
        quantity: 100,
        unit: 'g',
        nutrients: { kcal: 120 },
      }),
      {
        ...meal({
          foodId: dal.id,
          consumedAt: '2026-12-04T08:00:00Z',
          quantity: 300,
          unit: 'g',
          nutrients: { kcal: 360 },
        }),
        portion: { name: 'katori', count: 2 },
      },
    ];
    expect(lastPortions(meals).get(dal.id)).toEqual({
      quantity: 300,
      unit: 'g',
      kcal: 360,
      portion: { name: 'katori', count: 2 },
    });
  });

  it('skips deleted entries and quick adds', () => {
    const gone = at(dal.id, '2026-12-04T08:00:00Z', '2026-12-04T09:00:00Z');
    expect(lastPortions([gone, at(null, '2026-12-04T08:00:00Z')]).size).toBe(0);
  });
});
