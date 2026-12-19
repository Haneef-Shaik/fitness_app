/**
 * Box 3 of SC-4, one symptom per test. After a relaunch with no connection: the saved day comes from the durable local
 * copy, a restored draft has every field (calories included), the draft never changes totals, and Save still needs a
 * connection. Uses the real member store over a fake durable cache and a transport that is unreachable.
 */
import { summariseDiary, type MealItem } from '@fitlog/domain';
import { createMemberStore } from '../../../data/member-store';
import { emptyMemberData, type LocalCache, type Profile } from '../../../data/types';
import { quickMealDraft, submitFoodOperation, mealLogOperation } from '../food-commands';

const profile: Profile = {
  id: '00000000-0000-4000-8000-000000000001',
  displayName: 'Fixture',
  timezone: 'Asia/Kolkata',
  locale: 'en',
  weightUnit: 'kg',
  lengthUnit: 'cm',
  weeklyGoal: 3,
};
const DATE = '2026-12-05';
const KEY = `meal:${DATE}:breakfast`;
const meal = (kcal: number): MealItem => ({
  id: '00000000-0000-4000-8000-0000000000b1',
  ownerId: profile.id,
  label: 'Dal tadka',
  foodId: null,
  quantity: 1,
  unit: 'serving',
  nutrients: { kcal, protein: 12, carbs: null, fat: null, fibre: null },
  category: 'breakfast',
  consumedAt: '2026-12-05T03:00:00Z',
  localDate: DATE,
  timezone: 'Asia/Kolkata',
  source: 'member-quick-add:v1',
  confirmed: true,
  estimate: true,
  revision: 1,
  deletedAt: null,
});

/** One durable cache that outlives each "launch"; the transport can be made unreachable. */
function device() {
  let saved: Awaited<ReturnType<LocalCache['read']>> = null;
  const cache: LocalCache = {
    read: jest.fn(async () => structuredClone(saved)),
    write: jest.fn(async (data, operations, drafts) => {
      saved = structuredClone({ data, operations, drafts });
    }),
    close: jest.fn(async () => {}),
    park: async () => 0,
    restoreParked: async () => 0,
    clear: jest.fn(async () => {
      saved = null;
    }),
  };
  let reachable = true;
  const backend = { ...emptyMemberData(), meals: [meal(500)] };
  const transport = {
    load: jest.fn(async () => {
      if (!reachable) throw new TypeError('Network request failed');
      return structuredClone(backend);
    }),
    send: jest.fn(async (_operation: unknown) => {
      if (!reachable) throw new TypeError('Network request failed');
      return {};
    }),
  };
  let n = 100;
  const launch = () =>
    createMemberStore(
      profile,
      cache,
      transport,
      () => `00000000-0000-4000-8000-${String(n++).padStart(12, '0')}`,
    );
  return {
    launch,
    transport,
    setReachable: (value: boolean) => {
      reachable = value;
    },
  };
}
const diary = (data: ReturnType<typeof emptyMemberData>) =>
  summariseDiary(
    data.meals.map((m) => ({
      localDate: m.localDate,
      nutrients: m.nutrients,
      confirmed: m.confirmed,
      deletedAt: m.deletedAt,
    })),
    data.targets,
    DATE,
    DATE,
  ).days[0]!;
const typed = {
  id: '00000000-0000-4000-8000-0000000000c1',
  operation: '00000000-0000-4000-8000-0000000000c2',
  at: '2026-12-05T04:00:00.000Z',
  label: 'SC4 draft',
  kcal: '321',
  protein: '12.5',
  carbs: '',
  fat: '',
  fibre: '',
};

describe('relaunch with no connection', () => {
  it('shows the saved day from the durable local copy when the backend cannot be reached', async () => {
    const d = device();
    const online = d.launch();
    await online.initialize();
    expect(diary(online.getSnapshot().data).nutrients.kcal.known).toBe(500);

    d.setReachable(false);
    const relaunched = d.launch();
    await relaunched.initialize();
    const snapshot = relaunched.getSnapshot();
    expect(snapshot.ready).toBe(true);
    expect(snapshot.offline).toBe(true);
    expect(snapshot.data.meals.map((m) => m.label)).toEqual(['Dal tadka']);
    expect(diary(snapshot.data).nutrients.kcal.known).toBe(500);
  });

  it('restores every field of an unsaved quick-add draft, calories included, and leaves the totals as they were', async () => {
    const d = device();
    const first = d.launch();
    await first.initialize();
    const totalsBefore = diary(first.getSnapshot().data);
    await first.saveDraft(KEY, typed);

    d.setReachable(false);
    const relaunched = d.launch();
    await relaunched.initialize();
    expect(relaunched.getSnapshot().drafts[KEY]).toEqual(typed);
    expect(diary(relaunched.getSnapshot().data)).toEqual(totalsBefore);
    expect(relaunched.getSnapshot().operations).toEqual([]);
  });

  it('still refuses Save with no connection: nothing is queued, the draft stays and the totals do not move', async () => {
    const d = device();
    const first = d.launch();
    await first.initialize();
    await first.saveDraft(KEY, typed);
    d.setReachable(false);
    const relaunched = d.launch();
    await relaunched.initialize();

    const draft = relaunched.getSnapshot().drafts[KEY] as typeof typed;
    const mealDraft = quickMealDraft(
      {
        id: draft.id,
        category: 'breakfast',
        consumedAt: draft.at,
        localDate: DATE,
        timezone: profile.timezone,
      },
      draft.label,
      draft,
    );
    await expect(
      submitFoodOperation(
        relaunched,
        (operation) => d.transport.send(operation),
        mealLogOperation(profile.id, draft.operation, mealDraft),
      ),
    ).rejects.toBeDefined();

    expect(relaunched.getSnapshot().operations).toEqual([]);
    expect(relaunched.getSnapshot().drafts[KEY]).toEqual(typed);
    expect(diary(relaunched.getSnapshot().data).nutrients.kcal.known).toBe(500);
  });
});
