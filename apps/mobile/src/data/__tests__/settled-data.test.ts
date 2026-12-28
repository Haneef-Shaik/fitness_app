/** A planned day follows its workout on the phone at once, so Today never offers a finished workout again while offline. */
import { todaySummary, type Operation } from '@fitlog/domain';
import { createMemberStore } from '../member-store';
import { settledData } from '../settled-data';
import { emptyMemberData, type LocalCache, type Profile } from '../types';
import {
  exercise,
  occurrence,
  programme,
  TODAY,
} from '@/features/progress/__tests__/member-fixtures';

const profile: Profile = {
  id: '00000000-0000-4000-8000-0000000000aa',
  displayName: 'Asha',
  timezone: 'Asia/Kolkata',
  locale: 'en',
  weightUnit: 'kg',
  lengthUnit: 'cm',
  weeklyGoal: 3,
};
const NOW = Date.parse(`${TODAY}T06:00:00Z`);
const rx = {
  id: '40000000-0000-4000-8000-000000000001',
  exercise: exercise(),
  sets: 1,
  repsMin: 8,
  repsMax: 12,
  loadKg: null,
  durationSeconds: null,
  distanceMetres: null,
  restSeconds: 90,
  supersetId: null,
};
const plan = programme({ days: [{ ...programme().days[0]!, exercises: [rx] }] });

const offline = async () => {
  throw new TypeError('Network request failed');
};
const oneSet = (instanceId: string) => ({
  instanceId,
  reps: 8,
  loadKg: 60,
  durationSeconds: null,
  distanceMetres: null,
  rpe: null,
  rir: null,
  type: 'working' as const,
  notes: '',
});
/** A store whose queue is sent through `send`, and whose reload never answers. */
async function storeWith(send: (operation: Operation) => Promise<unknown>) {
  let n = 500;
  const uuid = () => `00000000-0000-4000-8000-${String(n++).padStart(12, '0')}`;
  const due = occurrence(TODAY);
  const data = { ...emptyMemberData(), programmes: [plan], occurrences: [due] };
  const cache: LocalCache = {
    read: async () => ({ data, operations: [], drafts: {} }),
    write: async () => {},
    close: async () => {},
    park: async () => 0,
    restoreParked: async () => 0,
    clear: async () => {},
  };
  const store = createMemberStore(profile, cache, { load: offline, send }, uuid, {
    now: () => NOW,
  });
  await store.initialize();
  const seen = () => settledData(store.getSnapshot().data);
  const offered = () => todaySummary({ ...seen(), date: TODAY, weeklyGoal: 3 }).workout.action;
  return { store, due, seen, offered };
}

it('ticks today’s planned workout when it is finished offline, and frees it when it is deleted', async () => {
  const { store, due, seen, offered } = await storeWith(offline);
  expect(offered()).toBe('start');
  const id = await store.startWorkout('Push day', plan.days[0], plan, due);
  expect(offered()).toBe('resume');
  expect(seen().occurrences[0]).toMatchObject({ status: 'pending', sessionId: id });
  const instanceId = seen().sessions[0]!.instances[0]!.id;
  await store.logSet(id, oneSet(instanceId), 90);
  await store.finishWorkout(id);
  expect(seen().occurrences[0]).toMatchObject({ status: 'completed', sessionId: id });
  expect(offered()).toBe('choose');
  // The store keeps the server's copy, with the revision its commands are checked against.
  expect(store.getSnapshot().data.occurrences[0]).toEqual(due);
  await store.deleteWorkout(id);
  expect(seen().occurrences[0]).toMatchObject({ status: 'pending', sessionId: null });
});

it('stays ticked once the workout is sent, while the server’s copy has not come back', async () => {
  const { store, due, seen, offered } = await storeWith(async () => ({}));
  const id = await store.startWorkout('Push day', plan.days[0], plan, due);
  await store.sync();
  expect(seen().sessions[0]!.syncState).toBe('synced');
  expect(seen().occurrences[0]).toMatchObject({ status: 'pending', sessionId: id });
  await store.logSet(id, oneSet(seen().sessions[0]!.instances[0]!.id), 90);
  await store.finishWorkout(id);
  await store.sync();
  expect(seen().sessions[0]!.syncState).toBe('synced');
  expect(seen().occurrences[0]).toMatchObject({ status: 'completed', sessionId: id });
  expect(offered()).toBe('choose');
});

it('keeps the tick of a workout the server refused while it waits for review, so it is not asked for twice', async () => {
  const refuse = async () => {
    throw Object.assign(new Error('Another workout is active'), { code: '22023' });
  };
  const { store, due, seen, offered } = await storeWith(refuse);
  const id = await store.startWorkout('Push day', plan.days[0], plan, due);
  await store.logSet(id, oneSet(seen().sessions[0]!.instances[0]!.id), 90);
  await store.finishWorkout(id);
  await store.sync();
  expect(seen().sessions[0]!.syncState).toBe('conflict');
  expect(seen().occurrences[0]).toMatchObject({ status: 'completed', sessionId: id });
  expect(offered()).toBe('choose');
});

it('gives every screen the same copy, and the store’s own when nothing is waiting', () => {
  const data = { ...emptyMemberData(), occurrences: [occurrence(TODAY)] };
  expect(settledData(data)).toBe(data);
  expect(settledData(data)).toBe(settledData(data));
});
