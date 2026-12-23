import { createMemberStore } from '../member-store';
import { emptyMemberData, type LocalCache, type Profile } from '../types';
import {
  clearLinkedGyms,
  forgetLinkedGym,
  LINKED_MAX_AGE_MS,
  loadLinkedGyms,
  saveLinkedGyms,
} from '../gym-linked-cache';
import { removalMark } from '../copy-removals';

// G19.app: the gym links a member was last told about, kept in their own encrypted store, so an offline cold start can reach their
// card and Check in. It holds links only, never a role, and is refused when it belongs to another account, is too old or is not its shape.
const USER = '00000000-0000-4000-8000-000000000001';
const GYM = '00000000-0000-4000-8000-000000000002';
const GYM_B = '00000000-0000-4000-8000-000000000009';
const MEMBER = '00000000-0000-4000-8000-000000000033';
const T0 = Date.parse('2026-12-21T05:00:00.000Z');
const profile: Profile = {
  id: USER,
  displayName: 'Fixture',
  timezone: 'Asia/Kolkata',
  locale: 'en',
  weightUnit: 'kg',
  lengthUnit: 'cm',
  weeklyGoal: 3,
};
function fixture(id = USER) {
  const cache: LocalCache = {
    read: async () => null,
    write: async () => {},
    park: async () => 0,
    restoreParked: async () => 0,
    clear: async () => {},
    close: async () => {},
  };
  return createMemberStore(
    { ...profile, id },
    cache,
    { load: async () => emptyMemberData(), send: async () => ({}), assertOwner: async () => {} },
    () => MEMBER,
  );
}
const links = new Map([[GYM, MEMBER]]);
const saved = async () => {
  const store = fixture();
  await saveLinkedGyms(store, links, () => T0);
  return store;
};

test('the links come back for the same account', async () => {
  const store = await saved();
  expect(loadLinkedGyms(store, () => T0 + 1000)).toEqual(links);
});

test('nothing was kept: null', () => {
  expect(loadLinkedGyms(fixture(), () => T0)).toBeNull();
});

test('a copy saved by another account is refused', async () => {
  const store = await saved();
  const other = fixture(GYM_B);
  await other.saveDraft('gym-linked:v1', store.getSnapshot().drafts['gym-linked:v1']);
  expect(loadLinkedGyms(other, () => T0)).toBeNull();
});

test('the maximum age: exactly 7 days is still read, one millisecond more is not', async () => {
  const store = await saved();
  expect(LINKED_MAX_AGE_MS).toBe(7 * 24 * 3_600_000);
  expect(loadLinkedGyms(store, () => T0 + LINKED_MAX_AGE_MS)).toEqual(links);
  expect(loadLinkedGyms(store, () => T0 + LINKED_MAX_AGE_MS + 1)).toBeNull();
});

test('a clock set back more than five minutes before the save is not trusted', async () => {
  const store = await saved();
  expect(loadLinkedGyms(store, () => T0 - 5 * 60_000)).toEqual(links);
  expect(loadLinkedGyms(store, () => T0 - 5 * 60_000 - 1)).toBeNull();
});

test('a role, or any key nobody named, makes the copy unreadable', async () => {
  const store = await saved();
  const value = store.getSnapshot().drafts['gym-linked:v1'] as Record<string, unknown>;
  await store.saveDraft('gym-linked:v1', { ...value, roles: [[GYM, 'owner']] });
  expect(loadLinkedGyms(store, () => T0)).toBeNull();
});

test('saving no links removes the copy (the server says the account is not linked)', async () => {
  const store = await saved();
  await saveLinkedGyms(store, new Map(), () => T0);
  expect(store.getSnapshot().drafts['gym-linked:v1'] ?? null).toBeNull();
});

test('one gym can be forgotten, and the last one removes the copy', async () => {
  const store = fixture();
  await saveLinkedGyms(
    store,
    new Map([
      [GYM, MEMBER],
      [GYM_B, MEMBER],
    ]),
    () => T0,
  );
  await forgetLinkedGym(store, GYM.toUpperCase());
  expect(loadLinkedGyms(store, () => T0)).toEqual(new Map([[GYM_B, MEMBER]]));
  await forgetLinkedGym(store, GYM_B);
  expect(store.getSnapshot().drafts['gym-linked:v1'] ?? null).toBeNull();
  await forgetLinkedGym(store, GYM_B);
});

test('clearing removes the copy', async () => {
  const store = await saved();
  await clearLinkedGyms(store);
  expect(loadLinkedGyms(store, () => T0)).toBeNull();
});

test('clearing removes a copy whose save is still being written', async () => {
  const store = fixture();
  const writing = saveLinkedGyms(store, links, () => T0);
  await clearLinkedGyms(store);
  await writing;
  expect(loadLinkedGyms(store, () => T0)).toBeNull();
});

test('forgetting one gym keeps a link saved while it was waiting', async () => {
  const store = await saved();
  const writing = saveLinkedGyms(
    store,
    new Map([
      [GYM, MEMBER],
      [GYM_B, MEMBER],
    ]),
    () => T0,
  );
  await forgetLinkedGym(store, GYM);
  await writing;
  expect(loadLinkedGyms(store, () => T0)).toEqual(new Map([[GYM_B, MEMBER]]));
});

describe('a removal outranks a save that was asked for before it (G19.cold)', () => {
  it('a save from a read sent before the links were cleared writes nothing', async () => {
    const store = fixture();
    const since = removalMark();
    await clearLinkedGyms(store);
    await saveLinkedGyms(store, links, () => T0, since);
    expect(loadLinkedGyms(store, () => T0)).toBeNull();
  });

  it('an answer asked before a gym was left keeps the other gyms and not that one', async () => {
    const store = fixture();
    const since = removalMark();
    await forgetLinkedGym(store, GYM);
    const both = new Map([...links, [GYM_B, MEMBER]]);
    await saveLinkedGyms(store, both, () => T0, since);
    expect(loadLinkedGyms(store, () => T0)).toEqual(new Map([[GYM_B, MEMBER]]));
  });

  it('a save still queued when the links are cleared does not outlive the clear', async () => {
    const store = fixture();
    const since = removalMark();
    const saving = saveLinkedGyms(store, links, () => T0, since);
    const clearing = clearLinkedGyms(store);
    await Promise.all([saving, clearing]);
    expect(loadLinkedGyms(store, () => T0)).toBeNull();
  });

  it('a gym forgotten while the very first save is queued stays forgotten', async () => {
    const store = fixture();
    const since = removalMark();
    const saving = saveLinkedGyms(store, links, () => T0, since);
    const forgetting = forgetLinkedGym(store, GYM);
    await Promise.all([saving, forgetting]);
    expect(loadLinkedGyms(store, () => T0)).toBeNull();
  });
});
