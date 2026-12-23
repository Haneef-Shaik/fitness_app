import { createMemberStore } from '../member-store';
import { emptyMemberData, type LocalCache, type Profile } from '../types';
import type { MyGymCard } from '../gym-link-api';
import {
  clearCachedCard,
  clearCachedCards,
  loadCachedCard,
  saveCachedCard,
} from '../gym-card-cache';
import { removalMark } from '../copy-removals';

// G19.app, NF-04: the card is kept in the signed-in member's own encrypted store so a cold start can draw it before the network
// answers. What is read back is parsed as strictly as what was saved (H1), and it never outlives the link.
const USER = '00000000-0000-4000-8000-000000000001';
const GYM = '00000000-0000-4000-8000-000000000002';
const OTHER_GYM = '00000000-0000-4000-8000-000000000009';
const profile: Profile = {
  id: USER,
  displayName: 'Fixture',
  timezone: 'Asia/Kolkata',
  locale: 'en',
  weightUnit: 'kg',
  lengthUnit: 'cm',
  weeklyGoal: 3,
};
function fixture() {
  let saved: Awaited<ReturnType<LocalCache['read']>> = null;
  const cache: LocalCache = {
    read: async () => saved,
    write: async (data, operations, drafts) => {
      saved = structuredClone({ data, operations, drafts });
    },
    park: async () => 0,
    restoreParked: async () => 0,
    clear: async () => {},
    close: async () => {},
  };
  return createMemberStore(
    profile,
    cache,
    { load: async () => emptyMemberData(), send: async () => ({}), assertOwner: async () => {} },
    () => 'x',
  );
}
const card: MyGymCard = {
  gym: { id: GYM, name: 'Iron Works', timezone: 'Asia/Kolkata' },
  memberNumber: 30,
  memberName: 'Asha Rao',
  permissions: { linkedSince: '2026-12-01T00:00:00.000Z', utilityMessages: true },
  memberships: [
    {
      id: 'm1',
      startsOn: '2026-12-01',
      endsOn: '2027-01-01',
      cancelledOn: null,
      planName: 'Month',
    },
  ],
  receipts: [],
  visits: [{ id: 'v1', localDate: '2026-12-20', verification: 'staff_verified' }],
  freezes: [],
  balance: { duePaise: 0, creditPaise: 0 },
};

test('a saved card is read back whole, with the time it was kept', async () => {
  const store = fixture();
  await saveCachedCard(store, card, () => Date.parse('2026-12-21T05:00:00.000Z'));
  expect(loadCachedCard(store, GYM)).toEqual({ card, cachedAt: '2026-12-21T05:00:00.000Z' });
});

test('there is one card per gym, and nothing for a gym that was never kept', async () => {
  const store = fixture();
  await saveCachedCard(store, card, () => 1);
  expect(loadCachedCard(store, OTHER_GYM)).toBeNull();
  expect(loadCachedCard(store, GYM.toUpperCase())).not.toBeNull();
});

test('a card that carries a staff-only field is not read back (H1)', async () => {
  const store = fixture();
  await store.saveDraft(`gym-card:v1:${GYM}`, {
    card: { ...card, memberNotes: 'owes us a favour', tags: ['vip'] },
    cachedAt: '2026-12-21T05:00:00.000Z',
  });
  expect(loadCachedCard(store, GYM)).toBeNull();
});

test('a stored card for another gym is not read back for this one', async () => {
  const store = fixture();
  await store.saveDraft(`gym-card:v1:${OTHER_GYM}`, { card, cachedAt: '2026-12-21T05:00:00.000Z' });
  expect(loadCachedCard(store, OTHER_GYM)).toBeNull();
});

test('garbage in the store reads as no card', async () => {
  const store = fixture();
  await store.saveDraft(`gym-card:v1:${GYM}`, 'not a card');
  expect(loadCachedCard(store, GYM)).toBeNull();
});

test('clearing removes the card, and the stored value is gone, not hidden', async () => {
  const store = fixture();
  await saveCachedCard(store, card, () => 1);
  await clearCachedCard(store, GYM);
  expect(loadCachedCard(store, GYM)).toBeNull();
  expect(JSON.stringify(store.getSnapshot().drafts)).not.toContain('Asha Rao');
});

describe('a removal outranks a save that was asked for before it (G19.cold)', () => {
  it('a card save still queued does not outlive a clear, even with nothing kept yet', async () => {
    const store = fixture();
    const saving = saveCachedCard(store, card);
    const clearing = clearCachedCard(store, GYM);
    await Promise.all([saving, clearing]);
    expect(loadCachedCard(store, GYM)).toBeNull();
  });

  it('a card read before the clear is not kept after it', async () => {
    const store = fixture();
    const since = removalMark();
    await clearCachedCard(store, GYM);
    await saveCachedCard(store, card, Date.now, since);
    expect(loadCachedCard(store, GYM)).toBeNull();
  });
});

it('clearing every card takes the first save of a gym still in the queue too (G19.cold)', async () => {
  const store = fixture();
  const saving = saveCachedCard(store, card);
  const clearing = clearCachedCards(store);
  await Promise.all([saving, clearing]);
  expect(loadCachedCard(store, GYM)).toBeNull();
});
