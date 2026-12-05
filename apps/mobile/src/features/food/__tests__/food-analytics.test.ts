import { summariseDiary } from '@fitlog/domain';
import { analyticsModel, rangeFor } from '../food-analytics';
import { meal, target } from './food-fixtures';

const day = (date: string, kcal: number | null, protein: number | null = 100) =>
  meal({ localDate: date, nutrients: { kcal, protein } });

describe('rangeFor', () => {
  it('is the seven days ending today for a week, thirty for a month', () => {
    expect(rangeFor('week', '2026-12-05')).toEqual({ from: '2026-11-29', to: '2026-12-05' });
    expect(rangeFor('month', '2026-12-05')).toEqual({ from: '2026-11-06', to: '2026-12-05' });
  });
});

describe('analyticsModel (AC18 across a range)', () => {
  const items = [
    day('2026-12-01', 2300, 150),
    day('2026-12-02', 1500, 100),
    day('2026-12-02', null, 20), // an item with unknown energy: the day is incomplete for kcal
    day('2026-12-04', 2000, 130),
  ];
  const summary = summariseDiary(items, [target()], '2026-12-01', '2026-12-05');
  const model = analyticsModel(summary);

  it('draws a not-logged day as a gap with no value, never a zero-height bar', () => {
    const unlogged = model.days.find((d) => d.date === '2026-12-03')!;
    expect(unlogged).toMatchObject({ state: 'notLogged', kcal: null });
    expect(model.days.find((d) => d.date === '2026-12-05')).toMatchObject({ state: 'notLogged' });
  });

  it('marks a day with an unknown energy value as a known subtotal, with the value it does know', () => {
    expect(model.days.find((d) => d.date === '2026-12-02')).toMatchObject({
      state: 'incomplete',
      kcal: 1500,
    });
    expect(model.days.find((d) => d.date === '2026-12-01')).toMatchObject({
      state: 'complete',
      kcal: 2300,
    });
  });

  it('scales bars to the largest known value and the target, so a bar is never taller than the chart', () => {
    expect(model.scaleMax).toBeGreaterThanOrEqual(2300);
    for (const d of model.days)
      if (d.kcal !== null) expect(d.kcal / model.scaleMax).toBeLessThanOrEqual(1);
  });

  it('states the average with the days it rests on, and the calendar-day average separately', () => {
    expect(model.kcal.averageDenominator).toBe(3);
    expect(model.kcal.average).toBeCloseTo((2300 + 1500 + 2000) / 3);
    expect(model.kcal.calendarDayAverage).toBeCloseTo((2300 + 1500 + 2000) / 5);
    expect(model.loggedDays).toBe(3);
    expect(model.notLoggedDays).toBe(2);
  });

  it('reports protein adherence over complete logged days only, and how many days were left out', () => {
    // 12-01 150 >= 140 yes; 12-02 incomplete for protein? no: both items state protein: 120 < 140 no; 12-04 130 no.
    expect(model.protein).toMatchObject({ evaluatedDays: 3, adherentDays: 1 });
  });

  it('has no average and no adherence for an empty range, rather than zeros', () => {
    const empty = analyticsModel(summariseDiary([], [target()], '2026-12-01', '2026-12-07'));
    expect(empty.kcal.average).toBeNull();
    expect(empty.protein.evaluatedDays).toBe(0);
    expect(empty.days.every((d) => d.state === 'notLogged')).toBe(true);
  });

  it('draws a logged day where no item states energy as incomplete with no value, never a zero bar', () => {
    const noEnergy = analyticsModel(
      summariseDiary([day('2026-12-02', null, 40)], [target()], '2026-12-01', '2026-12-03'),
    );
    expect(noEnergy.days.find((d) => d.date === '2026-12-02')).toMatchObject({
      state: 'incomplete',
      kcal: null,
    });
    expect(noEnergy.kcal.average).toBeNull();
  });
});
