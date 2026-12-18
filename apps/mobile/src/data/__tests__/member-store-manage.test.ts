/** AP-1: restore a programme, and archive or restore one plan day, through the durable outbox (PRD 4.3, 6.2). */
import { createMemberStore } from '../member-store';
import { emptyMemberData, type LocalCache, type MemberData, type Profile } from '../types';
import { occurrence, programme } from '@/features/progress/__tests__/member-fixtures';

const profile: Profile = {
  id: '00000000-0000-4000-8000-0000000000aa',
  displayName: 'Asha',
  timezone: 'Asia/Kolkata',
  locale: 'en',
  weightUnit: 'kg',
  lengthUnit: 'cm',
  weeklyGoal: 3,
};
const NOW = new Date('2026-12-05T06:00:00Z').getTime();
const DAY_ONE = '30000000-0000-4000-8000-000000000011';
const DAY_TWO = '30000000-0000-4000-8000-000000000012';
const PLAN = '30000000-0000-4000-8000-000000000001';

function world(data: MemberData) {
  let n = 100;
  const uuid = () => `00000000-0000-4000-8000-${String(n++).padStart(12, '0')}`;
  let saved: Awaited<ReturnType<LocalCache['read']>> = null;
  const cache: LocalCache = {
    read: jest.fn(async () => saved),
    write: jest.fn(async (d, o, dr) => {
      saved = structuredClone({ data: d, operations: o, drafts: dr });
    }),
    close: jest.fn(async () => {}),
    clear: jest.fn(async () => {
      saved = null;
    }),
  };
  const transport = { load: jest.fn(async () => data), send: jest.fn(async () => ({})) };
  const store = createMemberStore(profile, cache, transport, uuid, { now: () => NOW });
  return { store, transport };
}
const twoDays = (over: Parameters<typeof programme>[0] = {}) =>
  programme({
    days: [
      { id: DAY_ONE, name: 'Push', notes: '', weekdays: [5], exercises: [] },
      { id: DAY_TWO, name: 'Pull', notes: '', weekdays: [6], exercises: [] },
    ],
    ...over,
  });

describe('restoreProgramme', () => {
  it('queues programme.restore at the version the member saw and brings the programme back, not as current', async () => {
    const { store } = world({
      ...emptyMemberData(),
      programmes: [twoDays({ archived: true, current: false, version: 4 })],
    });
    await store.initialize();
    await store.restoreProgramme(PLAN);
    const [op] = store.getSnapshot().operations.filter((o) => o.kind === 'programme.restore');
    expect(op).toMatchObject({ entityId: PLAN, baseRevision: 4, payload: {} });
    const restored = store.getSnapshot().data.programmes[0]!;
    expect(restored).toMatchObject({ archived: false, current: false, version: 5 });
  });
  it('refuses a programme that is not archived, and one that is not there', async () => {
    const { store } = world({ ...emptyMemberData(), programmes: [twoDays()] });
    await store.initialize();
    await expect(store.restoreProgramme(PLAN)).rejects.toThrow('not archived');
    await expect(store.restoreProgramme('x')).rejects.toThrow('Programme not found');
    expect(store.getSnapshot().operations).toEqual([]);
  });
});

describe('archiveDay and restoreDay', () => {
  it('archives one day: day.archive at the programme version, the flag set, future pending occurrences of that day cancelled', async () => {
    const future = occurrence('2026-12-12', { dayId: DAY_ONE, programmeId: PLAN });
    const otherDay = occurrence('2026-12-13', { dayId: DAY_TWO, programmeId: PLAN });
    const past = occurrence('2026-12-01', { dayId: DAY_ONE, programmeId: PLAN });
    const { store } = world({
      ...emptyMemberData(),
      programmes: [twoDays({ version: 3 })],
      occurrences: [future, otherDay, past],
    });
    await store.initialize();
    await store.archiveDay(PLAN, DAY_ONE);
    const op = store.getSnapshot().operations.find((o) => o.kind === 'day.archive');
    expect(op).toMatchObject({ entityId: PLAN, baseRevision: 3, payload: { dayId: DAY_ONE } });
    const { programmes, occurrences } = store.getSnapshot().data;
    expect(programmes[0]!.version).toBe(4);
    expect(programmes[0]!.days.map((d) => d.archived === true)).toEqual([true, false]);
    expect(programmes[0]!.days[0]!.exercises).toEqual([]);
    const status = (id: string) => occurrences.find((o) => o.id === id)!.status;
    expect(status(future.id)).toBe('cancelled');
    expect(status(otherDay.id)).toBe('pending');
    expect(status(past.id)).toBe(past.status);
  });
  it('restores a day: day.restore, the flag removed, occurrences left as they are', async () => {
    const cancelled = occurrence('2026-12-12', {
      dayId: DAY_ONE,
      programmeId: PLAN,
      status: 'cancelled',
    });
    const archived = twoDays({ version: 6 });
    archived.days[0] = { ...archived.days[0]!, archived: true };
    const { store } = world({
      ...emptyMemberData(),
      programmes: [archived],
      occurrences: [cancelled],
    });
    await store.initialize();
    await store.restoreDay(PLAN, DAY_ONE);
    const op = store.getSnapshot().operations.find((o) => o.kind === 'day.restore');
    expect(op).toMatchObject({ entityId: PLAN, baseRevision: 6, payload: { dayId: DAY_ONE } });
    const stored = store.getSnapshot().data;
    expect(stored.programmes[0]!.days[0]).not.toHaveProperty('archived');
    expect(stored.programmes[0]!.version).toBe(7);
    expect(stored.occurrences[0]!.status).toBe('cancelled');
  });
  it('refuses an unknown day, an archived programme, a day already in that state', async () => {
    const { store } = world({
      ...emptyMemberData(),
      programmes: [
        twoDays(),
        twoDays({ id: '30000000-0000-4000-8000-000000000002', archived: true }),
      ],
    });
    await store.initialize();
    await expect(store.archiveDay(PLAN, 'nope')).rejects.toThrow('Day not found');
    await expect(store.archiveDay('30000000-0000-4000-8000-000000000002', DAY_ONE)).rejects.toThrow(
      'Restore the programme',
    );
    await expect(store.restoreDay(PLAN, DAY_ONE)).rejects.toThrow('not archived');
    await store.archiveDay(PLAN, DAY_ONE);
    await expect(store.archiveDay(PLAN, DAY_ONE)).rejects.toThrow('already archived');
  });
});
