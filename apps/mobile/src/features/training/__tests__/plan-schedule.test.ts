/** Which plan a member is on, whether it is on their calendar, and what comes next (docs/24, T1 to T4). */
import {
  currentPlan,
  followedPlan,
  leftoverPlans,
  nextPlanned,
  planCalendar,
  plannedForToday,
  plannedWeeks,
  scratchName,
} from '../schedule/plan-schedule';
import { exercise, occurrence, programme } from './train-fixtures';

const TODAY = '2026-12-05';
const rx = {
  id: '30000000-0000-4000-8000-000000000021',
  exercise: exercise(),
  sets: 3,
  repsMin: 8,
  repsMax: 12,
  loadKg: null,
  durationSeconds: null,
  distanceMetres: null,
  restSeconds: 90,
  supersetId: null,
};
const day = { ...programme().days[0]!, exercises: [rx] };
const plan = programme({ days: [day] });
const other = programme({
  id: '30000000-0000-4000-8000-000000000002',
  name: 'Old plan',
  current: false,
  days: [{ ...day, id: '30000000-0000-4000-8000-000000000012' }],
});
const otherOn = (date: string) =>
  occurrence(date, { programmeId: other.id, dayId: '30000000-0000-4000-8000-000000000012' });

describe('currentPlan', () => {
  it('is the plan in use, never an archived one', () => {
    expect(currentPlan([other, plan])).toBe(plan);
    expect(currentPlan([{ ...plan, archived: true }])).toBeNull();
    expect(currentPlan([])).toBeNull();
  });
});

describe('followedPlan', () => {
  it('is the plan in use, even when another plan comes first on the calendar', () => {
    expect(followedPlan([other, plan], [otherOn(TODAY)], TODAY)).toBe(plan);
  });
  it('with none in use, is the plan whose open day comes next', () => {
    const third = programme({ id: '30000000-0000-4000-8000-000000000003', current: false });
    const days = [occurrence('2026-12-09', { programmeId: third.id }), otherOn('2026-12-08')];
    expect(followedPlan([third, other], days, TODAY)).toBe(other);
  });
  it('is none for past days, cancelled days or an archived plan', () => {
    expect(followedPlan([other], [otherOn('2026-12-01')], TODAY)).toBeNull();
    expect(
      followedPlan([other], [{ ...otherOn('2026-12-08'), status: 'cancelled' }], TODAY),
    ).toBeNull();
    expect(followedPlan([{ ...other, archived: true }], [otherOn('2026-12-08')], TODAY)).toBeNull();
  });
});

describe('planCalendar', () => {
  it('is scheduled while a day from today on is planned', () => {
    expect(planCalendar(plan, [occurrence('2026-12-08')], TODAY)).toBe('scheduled');
    expect(planCalendar(plan, [occurrence(TODAY)], TODAY)).toBe('scheduled');
  });
  it('is not scheduled with nothing ahead: none, only past, only cancelled, or only another plan', () => {
    expect(planCalendar(plan, [], TODAY)).toBe('unscheduled');
    expect(planCalendar(plan, [occurrence('2026-12-01')], TODAY)).toBe('unscheduled');
    expect(planCalendar(plan, [occurrence('2026-12-08', { status: 'cancelled' })], TODAY)).toBe(
      'unscheduled',
    );
    expect(planCalendar(plan, [otherOn('2026-12-08')], TODAY)).toBe('unscheduled');
  });
  it('asks for exercises, then for weekdays, before it can be scheduled', () => {
    expect(planCalendar(programme(), [], TODAY)).toBe('needs_exercises');
    expect(planCalendar(programme({ days: [{ ...day, weekdays: [] }] }), [], TODAY)).toBe(
      'needs_days',
    );
    // An empty day with weekdays and a filled day without them plan nothing together either.
    const split = programme({
      days: [
        { ...day, weekdays: [] },
        { ...day, id: '30000000-0000-4000-8000-000000000013', exercises: [] },
      ],
    });
    expect(planCalendar(split, [], TODAY)).toBe('needs_days');
  });
});

describe('nextPlanned', () => {
  it('is the earliest open day of the plan in use from the given date on', () => {
    const next = occurrence('2026-12-08');
    const found = nextPlanned(
      [plan, other],
      [occurrence('2026-12-10'), next, otherOn(TODAY)],
      TODAY,
    );
    expect(found?.occurrence).toBe(next);
    expect(found?.day.name).toBe('Push day');
  });
  it('skips completed, held, cancelled and past days, and a day no longer in the plan', () => {
    expect(
      nextPlanned(
        [plan],
        [
          occurrence(TODAY, { status: 'completed', sessionId: 'x' }),
          occurrence('2026-12-06', { sessionId: 'x' }),
          occurrence('2026-12-07', { status: 'cancelled' }),
          occurrence('2026-12-01'),
          occurrence('2026-12-08', { dayId: '30000000-0000-4000-8000-0000000000ff' }),
        ],
        TODAY,
      ),
    ).toBeNull();
  });
  it('is nothing without a plan', () => {
    expect(nextPlanned([], [occurrence('2026-12-08')], TODAY)).toBeNull();
  });
});

describe('plannedForToday', () => {
  it('leaves a plan no longer in use out of Today when the plan in use is known', () => {
    const mine = occurrence(TODAY);
    expect(plannedForToday([plan, other], [otherOn(TODAY), mine])).toEqual([mine]);
  });
  it('keeps every plan when none is in use', () => {
    const left = otherOn(TODAY);
    expect(plannedForToday([other], [left])).toEqual([left]);
  });
});

describe('leftoverPlans', () => {
  it('names the other plans that still have days ahead', () => {
    expect(leftoverPlans([plan, other], [otherOn('2026-12-08')], TODAY)).toEqual([other]);
    expect(leftoverPlans([plan, other], [otherOn('2026-12-01')], TODAY)).toEqual([]);
    expect(
      leftoverPlans([plan, { ...other, archived: true }], [otherOn('2026-12-08')], TODAY),
    ).toEqual([]);
  });
});

describe('scratchName', () => {
  it.each([
    ['2026-12-05T00:30:00Z', 'Morning workout'], // 6:00 in India
    ['2026-12-05T06:29:00Z', 'Morning workout'], // 11:59
    ['2026-12-05T06:30:00Z', 'Afternoon workout'], // 12:00
    ['2026-12-05T11:30:00Z', 'Evening workout'], // 17:00
    ['2026-12-05T16:30:00Z', 'Night workout'], // 22:00
    ['2026-12-04T21:00:00Z', 'Night workout'], // 2:30
  ])('names %s "%s" in the member’s own zone', (at, name) => {
    expect(scratchName(new Date(at), 'Asia/Kolkata')).toBe(name);
  });
});

describe('plannedWeeks', () => {
  it('groups days by their Monday-first week, counted from the week today is in', () => {
    const rows = ['2026-12-05', '2026-12-06', '2026-12-07', '2026-12-13', '2026-12-14'].map(
      (date) => occurrence(date),
    );
    const weeks = plannedWeeks(rows, TODAY);
    expect(weeks.map((w) => [w.when, w.start, w.rows.map((o) => o.date)])).toEqual([
      ['this', '2026-11-30', ['2026-12-05', '2026-12-06']],
      ['next', '2026-12-07', ['2026-12-07', '2026-12-13']],
      ['later', '2026-12-14', ['2026-12-14']],
    ]);
  });

  it('skips a week with nothing planned, and gives none for no days', () => {
    const weeks = plannedWeeks([occurrence('2026-12-22')], TODAY);
    expect(weeks.map((w) => [w.when, w.start])).toEqual([['later', '2026-12-21']]);
    expect(plannedWeeks([], TODAY)).toEqual([]);
  });
});
