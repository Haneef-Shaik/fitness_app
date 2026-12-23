import { act, render } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { createMemberStore, type MemberStore } from '@/data/member-store';
import { emptyMemberData, type LocalCache } from '@/data/types';
import { loadAcceptedConsent, loadGymAccess } from '@/shell/access';
import { discardShellAccess } from '@/shell/access-prefetch';
import { ShellProvider, STALE_ACCESS_MS } from '@/shell/ShellProvider';
import { RosterSweeper } from '../RosterSweeper';

// AP-6 and PRD 20.1.1: the shell's own role read is how a revoked staff role or an offboarded gym is detected, so what the
// phone holds of that gym leaves then, whichever screen is showing. The store, the shell, the sweeper and the sweep are real.
jest.mock('@/shell/access', () => ({
  ...jest.requireActual<typeof import('@/shell/access')>('@/shell/access'),
  loadGymAccess: jest.fn(),
  loadAcceptedConsent: jest.fn(),
}));
const mockUserId = '00000000-0000-4000-8000-0000000000aa';
let mockStore: MemberStore;
jest.mock('@/data/MemberProvider', () => ({
  useMember: () => ({ profile: { id: mockUserId }, store: mockStore }),
}));

const LOST = '11111111-1111-4111-8111-111111111111';
const HELD = '22222222-2222-4222-8222-222222222222';
const MEMBER = '00000000-0000-4000-8000-000000000033';
const loadGyms = jest.mocked(loadGymAccess);
const access = (...staffGyms: string[]) => ({
  roles: new Map(staffGyms.map((id) => [id, 'front_desk'])),
  linked: new Map<string, string>(),
});

const command = (id: string, gymId: string, kind: string, status: string) => ({
  id,
  gymId,
  ownerId: mockUserId,
  kind,
  status,
});
const SYNCED_AT = new Date().toISOString();
const roster = (gymId: string) => ({
  userId: mockUserId,
  gymId,
  role: 'front_desk',
  syncedAt: SYNCED_AT,
  rows: [],
});
const unsent = [
  command('pay-pending', LOST, 'payment.record', 'pending'),
  command('visit-pending', LOST, 'visit.record', 'pending'),
  command('pay-rejected', LOST, 'payment.record', 'rejected'),
  command('visit-conflict', LOST, 'visit.record', 'conflict'),
];
const heldSent = command('held-sent', HELD, 'payment.record', 'confirmed');
const checkins = [{ id: 'mine', gymId: LOST, status: 'synced' }];
const seeded = (): Record<string, unknown> => ({
  [`gym-roster:v1:${LOST}`]: roster(LOST),
  [`gym-roster:v1:${HELD}`]: roster(HELD),
  [`gym:${LOST}:member:${MEMBER}`]: { phone: '+919800000001' },
  [`gym:${HELD}:member:${MEMBER}`]: { phone: '+919800000002' },
  [`gym:${LOST}:member:new`]: { name: 'Typed here' },
  'gym-outbox:v1': [...unsent, command('lost-sent', LOST, 'visit.record', 'confirmed'), heldSent],
  'gym-checkin:v1': checkins,
});

/** The member's store as a cold start finds it: the drafts are read from the file before any screen mounts. */
async function openStore(drafts: Record<string, unknown>) {
  const cache: LocalCache = {
    read: async () => ({ data: emptyMemberData(), operations: [], drafts }),
    write: async () => {},
    park: async () => 0,
    restoreParked: async () => 0,
    clear: async () => {},
    close: async () => {},
  };
  const store = createMemberStore(
    {
      id: mockUserId,
      displayName: 'Fixture',
      timezone: 'Asia/Kolkata',
      locale: 'en',
      weightUnit: 'kg',
      lengthUnit: 'cm',
      weeklyGoal: 3,
    },
    cache,
    { load: async () => emptyMemberData(), send: async () => ({}), assertOwner: async () => {} },
    () => MEMBER,
  );
  await store.initialize();
  return store;
}

const draft = (key: string) => mockStore.getSnapshot().drafts[key];
const commandIds = () => (draft('gym-outbox:v1') as { id: string }[]).map((o) => o.id);
// The store adds drafts of its own (the sync time, the kept gym links), so only what was seeded is compared.
const everythingKept = () => expect(mockStore.getSnapshot().drafts).toMatchObject(seeded());
const lostGymGone = () => {
  expect(draft(`gym-roster:v1:${LOST}`)).toBeNull();
  expect(draft(`gym:${LOST}:member:${MEMBER}`)).toBeUndefined();
  expect(commandIds()).toEqual([...unsent.map((o) => o.id), 'held-sent']);
  // Typed here or the member's own: not a copy of the gym's records.
  expect(draft(`gym:${LOST}:member:new`)).toEqual({ name: 'Typed here' });
  expect(draft('gym-checkin:v1')).toEqual(checkins);
  // The gym where the role is still held keeps everything.
  expect(draft(`gym-roster:v1:${HELD}`)).not.toBeNull();
  expect(draft(`gym:${HELD}:member:${MEMBER}`)).toEqual({ phone: '+919800000002' });
};

let listeners: ((state: string) => void)[] = [];
const toForeground = () => act(async () => listeners.forEach((listener) => listener('active')));
const start = async () => {
  const view = render(
    <ShellProvider>
      <RosterSweeper />
    </ShellProvider>,
  );
  await act(async () => {});
  return view;
};

beforeEach(async () => {
  discardShellAccess();
  listeners = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((
    _: string,
    listener: (state: string) => void,
  ) => {
    listeners = [...listeners, listener];
    return { remove: () => void (listeners = listeners.filter((other) => other !== listener)) };
  }) as never);
  jest.mocked(loadAcceptedConsent).mockResolvedValue(new Set());
  loadGyms.mockReset();
  mockStore = await openStore(seeded());
});
afterEach(() => jest.useRealTimers());

it('a role gone at a cold start takes that gym’s register, member forms and sent commands, with no gym screen open', async () => {
  loadGyms.mockResolvedValue(access(HELD));
  await start();
  lostGymGone();
});

it('a role gone while the app was in the background takes them when it returns', async () => {
  loadGyms.mockResolvedValue(access(LOST, HELD));
  await start();
  everythingKept();
  loadGyms.mockResolvedValue(access(HELD));
  await toForeground();
  lostGymGone();
});

it('a role still held keeps everything', async () => {
  loadGyms.mockResolvedValue(access(LOST, HELD));
  await start();
  await toForeground();
  everythingKept();
});

it('nothing is taken while the roles are still loading', async () => {
  loadGyms.mockReturnValue(new Promise(() => {}));
  await start();
  await toForeground();
  everythingKept();
});

it.each([
  ['the network is down', new Error('Network request failed')],
  ['the session is refused', Object.assign(new Error('JWT expired'), { status: 401 })],
])('nothing is taken when the role read fails: %s', async (_, error) => {
  loadGyms.mockRejectedValue(error);
  await start();
  await toForeground();
  everythingKept();
});

it('nothing is taken when a later read fails, during the grace or after it', async () => {
  jest.useFakeTimers();
  loadGyms.mockResolvedValue(access(LOST, HELD));
  await start();
  loadGyms.mockRejectedValue(new Error('Network request failed'));
  await toForeground();
  everythingKept();
  await act(async () => jest.advanceTimersByTime(STALE_ACCESS_MS + 1));
  await toForeground();
  everythingKept();
});
