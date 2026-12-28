/** The week checklist: each day of this week with what was planned and what became of it. */
import { planWeek, weekDays, weekTally } from '../schedule/plan-week';
import { occurrence, programme, session } from './train-fixtures';

// Saturday 5 December 2026: its week runs Monday 30 November to Sunday 6 December.
const TODAY = '2026-12-05';
const plan = programme();
const week = (
  occurrences: Parameters<typeof planWeek>[1],
  sessions: Parameters<typeof planWeek>[2] = [],
  today = TODAY,
) => planWeek(plan, occurrences, sessions, today);
const states = (rows: ReturnType<typeof planWeek>) => rows.map((r) => [r.date.slice(8), r.state]);

describe('planWeek', () => {
  it('has one row for each day, Monday first, with what became of each planned one', () => {
    const done = session('2026-11-30', [[8, 60]]);
    const rows = week(
      [
        occurrence('2026-11-30', { status: 'completed', sessionId: done.id }),
        occurrence('2026-12-02'),
        occurrence(TODAY),
        occurrence('2026-12-06'),
        occurrence('2026-12-07'),
      ],
      [done],
    );
    expect(states(rows)).toEqual([
      ['30', 'done'],
      ['01', 'free'],
      ['02', 'missed'],
      ['03', 'free'],
      ['04', 'free'],
      ['05', 'due'],
      ['06', 'upcoming'],
    ]);
    expect(rows[0]).toMatchObject({ title: 'Chest and arms', sessionId: done.id });
    expect(weekTally(rows)).toEqual({ done: 1, planned: 4 });
  });

  it('calls a day under way active, also one started late', () => {
    const live = session(TODAY, [], { status: 'in_progress', endedAt: null });
    const rows = week([occurrence('2026-12-03', { sessionId: live.id })], [live]);
    expect(rows[3]).toMatchObject({ state: 'active', sessionId: live.id });
  });

  it('keeps an extra workout apart: it never ticks a planned day it was not done for', () => {
    const extra = session('2026-12-02', [[8, 60]], { name: 'Leg day' });
    const rows = week([occurrence('2026-12-02')], [extra]);
    expect(rows.filter((r) => r.date === '2026-12-02')).toMatchObject([
      { state: 'missed', title: 'Push day' },
      { state: 'extra', title: 'Chest and arms', sessionId: extra.id },
    ]);
    expect(weekTally(rows)).toEqual({ done: 0, planned: 1 });
  });

  it('shows a planned day done late once, on the day it was planned for', () => {
    const late = session('2026-12-04', [[8, 60]]);
    const rows = week(
      [occurrence('2026-12-02', { status: 'completed', sessionId: late.id })],
      [late],
    );
    expect(states(rows).filter(([, s]) => s !== 'free')).toEqual([['02', 'done']]);
  });

  it('does not call a workout extra when it was done for a day of another week', () => {
    const late = session('2026-11-30', [[8, 60]]);
    const rows = week(
      [
        occurrence('2026-11-29', { status: 'completed', sessionId: late.id }),
        occurrence('2026-12-02'),
      ],
      [late],
    );
    expect(rows[0]).toMatchObject({ date: '2026-11-30', state: 'moved', sessionId: late.id });
    expect(weekTally(rows)).toEqual({ done: 0, planned: 1 });
  });

  it('opens a day again when its workout is deleted, before the server has let it go', () => {
    const gone = session('2026-12-02', [[8, 60]], { deletedAt: '2026-12-05T05:00:00Z' });
    const rows = week(
      [occurrence('2026-12-02', { status: 'completed', sessionId: gone.id })],
      [gone],
    );
    expect(rows[2]).toMatchObject({ state: 'missed', sessionId: null });
    expect(weekTally(rows)).toEqual({ done: 0, planned: 1 });
  });

  it('shows two workouts moved onto one day, and leaves out cancelled days and other plans', () => {
    const rows = week([
      occurrence('2026-12-06'),
      occurrence('2026-12-06', { originalDate: '2026-12-04' }),
      occurrence('2026-12-04', { status: 'cancelled' }),
      occurrence('2026-12-03', { programmeId: '30000000-0000-4000-8000-000000000009' }),
    ]);
    expect(rows.filter((r) => r.date === '2026-12-06')).toHaveLength(2);
    expect(
      states(rows)
        .slice(0, 6)
        .every(([, s]) => s === 'free'),
    ).toBe(true);
  });

  it('does not count deleted or discarded workouts, nor a workout from another week', () => {
    const rows = week(
      [occurrence('2026-12-06')],
      [
        session('2026-12-01', [[8, 60]], { deletedAt: '2026-12-02T00:00:00Z' }),
        session('2026-12-02', [[8, 60]], { status: 'discarded' }),
        session('2026-11-29', [[8, 60]]),
      ],
    );
    expect(rows.filter((r) => r.state === 'extra')).toEqual([]);
  });

  it('plans nothing in a week the plan has nothing in, so no one is told they missed it', () => {
    for (const rows of [
      week([occurrence('2026-12-07')]),
      week([occurrence('2026-12-04', { status: 'cancelled' })]),
    ]) {
      expect(rows).toHaveLength(7);
      expect(rows.every((r) => r.state === 'free')).toBe(true);
      expect(weekTally(rows)).toEqual({ done: 0, planned: 0 });
    }
  });

  it('without a plan, has the workouts that were done', () => {
    const own = session('2026-12-02', [[8, 60]]);
    const rows = planWeek(null, [occurrence('2026-12-03')], [own], TODAY);
    expect(states(rows).filter(([, s]) => s !== 'free')).toEqual([['02', 'extra']]);
  });

  it('names a day that has left the plan by the workout done for it, and else leaves it out of the plan’s names', () => {
    const done = session('2026-12-01', [[8, 60]], { name: 'Old legs' });
    const gone = { dayId: '30000000-0000-4000-8000-0000000000ff' };
    const rows = week(
      [
        occurrence('2026-12-01', { ...gone, status: 'completed', sessionId: done.id }),
        occurrence('2026-12-02', gone),
      ],
      [done],
    );
    expect(rows[1]!.title).toBe('Chest and arms');
    expect(rows[2]!.title).toBe('');
  });
});

describe('weekDays', () => {
  it('gives one mark a day, and work still to do comes before work done', () => {
    const extra = session('2026-12-02', [[8, 60]]);
    const days = weekDays(week([occurrence('2026-12-02'), occurrence(TODAY)], [extra]));
    expect(days).toHaveLength(7);
    expect(days[2]).toMatchObject({ date: '2026-12-02', state: 'missed' });
    expect(days[2]!.rows).toHaveLength(2);
    expect(days[5]).toMatchObject({ date: TODAY, state: 'due' });
  });
});
