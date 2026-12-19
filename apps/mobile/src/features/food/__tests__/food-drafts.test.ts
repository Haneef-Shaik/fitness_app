import { summariseDiary, type Food, type MealItem } from '@fitlog/domain';
import { createMemberStore } from '../../../data/member-store';
import {
  emptyMemberData,
  type LocalCache,
  type MemberData,
  type Profile,
} from '../../../data/types';
import {
  failureOf,
  foodMealDraft,
  needsReplaceConfirmation,
  mealLogOperation,
  parseNumber,
  quickMealDraft,
  submitFoodOperation,
  targetDraft,
  targetSaveOperation,
} from '../food-commands';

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
const when = {
  id: '00000000-0000-4000-8000-0000000000a1',
  category: 'breakfast',
  consumedAt: '2026-12-05T02:30:00Z',
  localDate: DATE,
  timezone: 'Asia/Kolkata',
};
const blank = { kcal: '', protein: '', carbs: '', fat: '', fibre: '' };
const dal: Food = {
  id: '00000000-0000-4000-8000-0000000000f1',
  version: 3,
  name: 'Dal',
  aliases: [],
  brand: '',
  referenceQuantity: 100,
  referenceUnit: 'g',
  nutrients: { kcal: 120, protein: 9, carbs: 20, fat: 1, fibre: 4 },
  servings: [],
  source: 'test',
  sourceVersion: '1',
  ownerId: null,
  archived: false,
};
const loggedMeal = (kcal: number | null, protein: number | null): MealItem => ({
  id: '00000000-0000-4000-8000-0000000000b1',
  ownerId: profile.id,
  label: 'Lunch',
  foodId: null,
  quantity: 1,
  unit: 'serving',
  nutrients: { kcal, protein, carbs: null, fat: null, fibre: null },
  category: 'lunch',
  consumedAt: '2026-12-05T07:00:00Z',
  localDate: DATE,
  timezone: 'Asia/Kolkata',
  source: 'member-quick-add:v1',
  confirmed: true,
  estimate: true,
  revision: 1,
  deletedAt: null,
});

function fixtures(initial: MemberData = emptyMemberData()) {
  let n = 100;
  const uuid = () => `00000000-0000-4000-8000-${String(n++).padStart(12, '0')}`;
  let saved: Awaited<ReturnType<LocalCache['read']>> = {
    data: structuredClone(initial),
    operations: [],
    drafts: {},
  };
  const cache: LocalCache = {
    read: jest.fn(async () => saved),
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
  const transport = {
    load: jest.fn(async () => structuredClone(initial)),
    send: jest.fn(async () => ({})),
  };
  return { uuid, cache, transport };
}
const totalsOf = (data: MemberData) =>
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
  );

describe('unsaved food drafts', () => {
  const draftKey = `meal:${DATE}:breakfast`;
  const draft = { id: when.id, label: 'Poha', kcal: '250', protein: '', quantity: '100' };

  it('survive a relaunch from the same local cache', async () => {
    const f = fixtures();
    const first = createMemberStore(profile, f.cache, f.transport, f.uuid);
    await first.initialize();
    await first.saveDraft(draftKey, draft);
    await first.close();
    const relaunched = createMemberStore(profile, f.cache, f.transport, f.uuid);
    await relaunched.initialize();
    expect(relaunched.getSnapshot().drafts[draftKey]).toEqual(draft);
  });

  it('never change the diary totals, before or after a relaunch', async () => {
    const f = fixtures({ ...emptyMemberData(), meals: [loggedMeal(400, 20)] });
    const store = createMemberStore(profile, f.cache, f.transport, f.uuid);
    await store.initialize();
    const before = totalsOf(store.getSnapshot().data);
    await store.saveDraft(draftKey, { ...draft, kcal: '9999' });
    expect(totalsOf(store.getSnapshot().data)).toEqual(before);
    expect(store.getSnapshot().data.meals).toHaveLength(1);
    const relaunched = createMemberStore(profile, f.cache, f.transport, f.uuid);
    await relaunched.initialize();
    expect(totalsOf(relaunched.getSnapshot().data)).toEqual(before);
    expect(before.days[0]?.nutrients.kcal.known).toBe(400);
    expect(f.transport.send).not.toHaveBeenCalled();
  });

  it('a cleared draft is gone after a relaunch', async () => {
    const f = fixtures();
    const store = createMemberStore(profile, f.cache, f.transport, f.uuid);
    await store.initialize();
    await store.saveDraft(draftKey, draft);
    await store.saveDraft(draftKey, null);
    const relaunched = createMemberStore(profile, f.cache, f.transport, f.uuid);
    await relaunched.initialize();
    expect(relaunched.getSnapshot().drafts[draftKey]).toBeNull();
  });
});

describe('Save needs a connection', () => {
  it('a failed send keeps the draft, queues nothing and changes no data', async () => {
    const f = fixtures();
    const store = createMemberStore(profile, f.cache, f.transport, f.uuid);
    await store.initialize();
    const key = `meal:${DATE}:breakfast`;
    await store.saveDraft(key, { id: when.id, label: 'Poha' });
    const dataBefore = structuredClone(store.getSnapshot().data);
    const operation = mealLogOperation(
      profile.id,
      f.uuid(),
      quickMealDraft(when, 'Poha', { ...blank, kcal: '250' }),
    );
    const send = jest.fn(async () => {
      throw new Error('Network request failed');
    });
    f.transport.load.mockClear();
    await expect(submitFoodOperation(store, send, operation)).rejects.toThrow(
      'Network request failed',
    );
    expect(send).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot().operations).toEqual([]);
    expect(store.getSnapshot().data).toEqual(dataBefore);
    expect(store.getSnapshot().drafts[key]).toEqual({ id: when.id, label: 'Poha' });
    expect(f.transport.send).not.toHaveBeenCalled();
    expect(f.transport.load).not.toHaveBeenCalled();
  });

  it('a refused command (a rule, not the network) also leaves the draft and the data', async () => {
    const f = fixtures();
    const store = createMemberStore(profile, f.cache, f.transport, f.uuid);
    await store.initialize();
    await store.saveDraft('target', { id: when.id, kcal: '0' });
    const refused = Object.assign(new Error('Invalid target'), { code: '22023' });
    const operation = targetSaveOperation(
      profile.id,
      f.uuid(),
      targetDraft(when.id, DATE, { ...blank, kcal: '2000' }),
      { replace: false },
    );
    await expect(
      submitFoodOperation(store, async () => Promise.reject(refused), operation),
    ).rejects.toThrow('Invalid target');
    expect(store.getSnapshot().operations).toEqual([]);
    expect(store.getSnapshot().drafts['target']).toEqual({ id: when.id, kcal: '0' });
  });

  it('a delivered command is not queued either, and the store then reloads the server data', async () => {
    const f = fixtures();
    const store = createMemberStore(profile, f.cache, f.transport, f.uuid);
    await store.initialize();
    f.transport.load.mockClear();
    const send = jest.fn(async () => ({ id: when.id }));
    const operation = mealLogOperation(profile.id, f.uuid(), foodMealDraft(when, dal, '150'));
    await submitFoodOperation(store, send, operation);
    expect(send).toHaveBeenCalledWith(operation);
    expect(store.getSnapshot().operations).toEqual([]);
    expect(f.transport.load).toHaveBeenCalledTimes(1);
  });
});

describe('food commands built by the app', () => {
  it('a quick add keeps blank macros unknown and names the meal as the entity', () => {
    const operation = mealLogOperation(
      profile.id,
      '00000000-0000-4000-8000-0000000000c1',
      quickMealDraft(when, ' Poha ', { ...blank, kcal: '250,5' }),
    );
    expect(operation.kind).toBe('meal.log');
    expect(operation.entityId).toBe(when.id);
    expect(operation.baseRevision).toBe(0);
    expect(operation.payload).toEqual({
      meal: {
        ...when,
        source: 'quick',
        label: 'Poha',
        nutrients: { kcal: 250.5, protein: null, carbs: null, fat: null, fibre: null },
      },
    });
  });

  it('a food meal names the exact version and the reference unit, never a computed value', () => {
    const operation = mealLogOperation(
      profile.id,
      '00000000-0000-4000-8000-0000000000c2',
      foodMealDraft(when, dal, '150'),
    );
    expect(operation.payload).toEqual({
      meal: {
        ...when,
        source: 'food',
        foodId: dal.id,
        foodVersion: 3,
        amount: { kind: 'reference', quantity: 150, unit: 'g' },
      },
    });
  });

  it('refuses text for a number, a missing quantity and a quick add with no name or value', () => {
    expect(() => parseNumber('ten')).toThrow('Enter a number');
    expect(parseNumber('  ')).toBeNull();
    expect(() => foodMealDraft(when, dal, '')).toThrow('Enter a quantity');
    expect(() => foodMealDraft(when, dal, '0')).toThrow();
    expect(() => quickMealDraft(when, '  ', { ...blank, kcal: '10' })).toThrow();
    expect(() => quickMealDraft(when, 'x', { ...blank, kcal: '-1' })).toThrow();
  });

  it('reads only a plain decimal: no hex, exponent or sign, and a comma is a decimal comma', () => {
    for (const bad of ['0x10', '1e3', '-5', '+5', '1..5', '.5', '5.', 'NaN', 'Infinity'])
      expect(() => parseNumber(bad)).toThrow('Enter a number');
    expect(parseNumber('250')).toBe(250);
    expect(parseNumber(' 2,5 ')).toBe(2.5);
    expect(parseNumber('0')).toBe(0);
    expect(parseNumber('0.0')).toBe(0);
  });

  it('turns a failure into what the screen shows: a server error, a plain Error or a schema error', () => {
    expect(failureOf({ code: '22023', message: 'Invalid quantity' })).toEqual({
      code: '22023',
      message: 'Invalid quantity',
    });
    expect(failureOf(new Error('Enter a number'))).toEqual({
      code: null,
      message: 'Enter a number',
    });
    const schema = new Error('[{"code":"too_small"}]');
    schema.name = 'ZodError';
    expect(failureOf(schema).message).toBe('');
    expect(failureOf('boom')).toEqual({ code: null, message: '' });
    expect(failureOf(null)).toEqual({ code: null, message: '' });
    expect(failureOf({ code: 5, message: 7 })).toEqual({ code: null, message: '' });
  });

  it('asks for confirmation only for the already-starts-on-this-date conflict', () => {
    const conflict = {
      code: '40001',
      message: 'A target already starts on this date; confirm to replace it',
    };
    expect(needsReplaceConfirmation(conflict)).toBe(true);
    expect(needsReplaceConfirmation({ ...conflict, code: '22023' })).toBe(false);
    expect(needsReplaceConfirmation({ code: '40001', message: 'Food changed' })).toBe(false);
  });

  it('a target keeps blank fields unknown and carries the replace and backdate confirmations', () => {
    const target = targetDraft(when.id, DATE, { ...blank, kcal: '2000', protein: '120' });
    const operation = targetSaveOperation(
      profile.id,
      '00000000-0000-4000-8000-0000000000c3',
      target,
      { replace: true },
    );
    expect(operation.kind).toBe('target.save');
    expect(operation.entityId).toBe(when.id);
    expect(operation.payload).toEqual({
      target: {
        id: when.id,
        effectiveDate: DATE,
        method: 'manual',
        kcal: 2000,
        protein: 120,
        carbs: null,
        fat: null,
        fibre: null,
      },
      replace: true,
      confirmBackdate: false,
    });
    expect(() => targetDraft(when.id, DATE, { ...blank, kcal: '0' })).toThrow();
  });
});
