import { buildSnapshot, parseSnapshot, sameFigures, type SnapshotInput } from '../snapshot';
import {
  meal,
  memberData,
  NOW,
  occurrence,
  programme,
  session,
  target,
  TODAY,
  USER,
  ZONE,
} from './fixtures';

const input = (over: Partial<SnapshotInput> = {}): SnapshotInput => ({
  userId: USER,
  data: memberData(),
  timezone: ZONE,
  locale: 'en',
  weeklyGoal: 3,
  now: NOW,
  lockDetails: false,
  ...over,
});

const workoutOf = (data: Parameters<typeof memberData>[0]) =>
  buildSnapshot(input({ data: memberData(data) })).workout;
const proteinOf = (data: Parameters<typeof memberData>[0]) =>
  buildSnapshot(input({ data: memberData(data) })).protein;

describe('buildSnapshot', () => {
  it('stamps the member, the local date in their zone, the time and the privacy choice', () => {
    const snapshot = buildSnapshot(input({ lockDetails: true, locale: 'hi' }));
    expect(snapshot).toMatchObject({
      version: 1,
      userId: USER,
      date: TODAY,
      timezone: ZONE,
      locale: 'hi',
      asOf: NOW.toISOString(),
      lockDetails: true,
    });
  });

  it('uses the profile zone, not UTC, for the date', () => {
    // 20:00 UTC on the 24th is already the 25th in Kolkata.
    const snapshot = buildSnapshot(input({ now: new Date('2026-12-24T20:00:00Z') }));
    expect(snapshot.date).toBe('2026-12-25');
  });

  it('shows the running workout with its logged sets, ignoring deleted ones', () => {
    const running = session({ setCount: 2 });
    const withDeleted = {
      ...running,
      sets: [...running.sets, { deletedAt: '2026-12-24T13:00:00Z' }],
    } as typeof running;
    expect(workoutOf({ sessions: [withDeleted] })).toEqual({
      state: 'active',
      name: 'Push day',
      sets: 2,
    });
  });

  it('shows the planned day with its exercise count', () => {
    expect(workoutOf({ programmes: [programme], occurrences: [occurrence()] })).toEqual({
      state: 'planned',
      name: 'Leg day',
      exercises: 3,
    });
  });

  it('keeps a planned workout without its programme, with no name', () => {
    expect(workoutOf({ occurrences: [occurrence()] })).toEqual({
      state: 'planned',
      name: null,
      exercises: null,
    });
  });

  it('shows the latest workout finished today when nothing is running or planned', () => {
    const early = session({
      id: 'b',
      name: 'Morning',
      status: 'completed',
      startedAt: '2026-12-24T03:00:00.000Z',
      setCount: 1,
    });
    const late = session({ id: 'c', name: 'Evening', status: 'completed', setCount: 4 });
    expect(workoutOf({ sessions: [early, late] })).toEqual({
      state: 'done',
      name: 'Evening',
      sets: 4,
    });
  });

  it('does not count a workout finished yesterday, discarded or deleted as today', () => {
    const sessions = [
      session({ id: 'y', status: 'completed', localDate: '2026-12-23' }),
      session({ id: 'x', status: 'discarded' }),
      session({ id: 'z', status: 'completed', deletedAt: '2026-12-24T10:00:00Z' }),
    ];
    expect(workoutOf({ sessions })).toEqual({ state: 'none' });
  });

  it('bounds a very long name without cutting a character in half', () => {
    const name = `${'💪'.repeat(60)}`;
    const workout = workoutOf({ sessions: [session({ name })] });
    expect(workout && 'name' in workout ? Array.from(workout.name ?? '') : []).toHaveLength(40);
  });

  it('adds up only confirmed protein for today and reads the target in force', () => {
    const meals = [
      meal(30),
      meal(12),
      meal(50, { confirmed: false }),
      meal(40, { localDate: '2026-12-23' }),
    ];
    expect(proteinOf({ meals, targets: [target(140)] })).toEqual({
      grams: 42,
      target: 140,
      incomplete: false,
    });
  });

  it('says unknown, never zero, when nothing is logged or protein is not stated', () => {
    expect(proteinOf({ targets: [target(140)] })).toEqual({
      grams: null,
      target: 140,
      incomplete: false,
    });
    expect(proteinOf({ meals: [meal(null)] })).toEqual({
      grams: null,
      target: null,
      incomplete: true,
    });
  });

  it('marks a partly stated total as incomplete', () => {
    expect(proteinOf({ meals: [meal(20), meal(null)] })).toEqual({
      grams: 20,
      target: null,
      incomplete: true,
    });
  });

  it('keeps the protein when the workout records cannot be read, and the reverse', () => {
    const badWorkout = memberData({
      meals: [meal(10)],
      sessions: null as unknown as never[],
    });
    const snapshot = buildSnapshot(input({ data: badWorkout }));
    expect(snapshot.workout).toBeNull();
    expect(snapshot.protein?.grams).toBe(10);
    const badFood = memberData({
      meals: null as unknown as never[],
      sessions: [session()],
    });
    const other = buildSnapshot(input({ data: badFood }));
    expect(other.protein).toBeNull();
    expect(other.workout?.state).toBe('active');
  });
});

describe('sameFigures', () => {
  const base = buildSnapshot(input({ data: memberData({ meals: [meal(10)] }) }));

  it('ignores only the time', () => {
    expect(sameFigures(base, { ...base, asOf: '2026-12-24T17:00:00.000Z' })).toBe(true);
  });

  it.each([
    ['date', { date: '2026-12-25' }],
    ['privacy choice', { lockDetails: true }],
    ['language', { locale: 'hi' as const }],
    ['protein', { protein: { grams: 11, target: null, incomplete: false } }],
    ['workout', { workout: { state: 'done' as const, name: 'x', sets: 1 } }],
    ['account', { userId: 'other' }],
  ])('sees a changed %s', (_name, change) => {
    expect(sameFigures(base, { ...base, ...change })).toBe(false);
  });
});

describe('parseSnapshot', () => {
  const good = buildSnapshot(input({ data: memberData({ meals: [meal(10)] }) }));

  it('reads back what was stored', () => {
    expect(parseSnapshot(JSON.stringify(good))).toEqual(good);
  });

  it.each([
    ['nothing', null],
    ['not JSON', '{'],
    ['another version', JSON.stringify({ ...good, version: 2 })],
    ['a missing date', JSON.stringify({ ...good, date: undefined })],
    ['an impossible date', JSON.stringify({ ...good, date: '2026-02-31' })],
    ['a negative figure', JSON.stringify({ ...good, protein: { ...good.protein, grams: -1 } })],
    ['an unknown zone', JSON.stringify({ ...good, timezone: 'Not/AZone' })],
    ['a bad time', JSON.stringify({ ...good, asOf: 'yesterday' })],
  ])('refuses %s', (_name, raw) => {
    expect(parseSnapshot(raw)).toBeNull();
  });
});
