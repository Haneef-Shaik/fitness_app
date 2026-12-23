import { act, fireEvent, screen } from '@testing-library/react-native';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { setCurrentLocale, t } from '@/lib/i18n';
import { createMemberStore } from '@/data/member-store';
import { emptyMemberData, type LocalCache, type Profile } from '@/data/types';
import { gymOperations } from '@/data/gym-outbox';
import { gymCommand } from '@/data/gym-api';
import { refreshRoster } from '../../roster/roster-store';
import { ROSTER_MUTATION_STOP_MS } from '../../roster/roster-policy';
import { MarkVisitScreen } from '../MarkVisitScreen';

// G19.app: marking a visit from the downloaded member list. Online or off, the list must be at most 24 hours old; past that the
// names stay readable and nothing can be marked.
jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 411, height: 914, scale: 2.625, fontScale: 1 })),
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
jest.mock('react-native-svg', () => {
  const Nothing = () => null;
  return {
    __esModule: true,
    default: Nothing,
    SvgXml: Nothing,
    Circle: Nothing,
    Line: Nothing,
    Path: Nothing,
  };
});
let mockUuid = 0;
jest.mock('expo-crypto', () => ({
  randomUUID: () => `00000000-0000-4000-8000-${String(++mockUuid).padStart(12, '5')}`,
}));
jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: () => true,
  }),
}));
jest.mock('@/data/gym-api', () => ({ gymCommand: jest.fn(() => new Promise(() => {})) }));
jest.mock('@/data/gym-register-api', () => ({ loadRegister: jest.fn() }));
const GYM = '11111111-1111-4111-8111-111111111111';
const USER = '00000000-0000-4000-8000-0000000000aa';
let mockStore: ReturnType<typeof newStore>;
jest.mock('@/data/MemberProvider', () => ({
  useMember: () => ({
    store: mockStore,
    profile: { id: USER, locale: 'en', timezone: 'Asia/Kolkata' },
  }),
}));
jest.mock('../../GymProvider', () => ({
  useGym: () => ({
    gym: {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Iron Works',
      timezone: 'Asia/Kolkata',
    },
    plans: [],
    role: 'front_desk',
    can: () => true,
    refresh: jest.fn(),
  }),
}));
const profile: Profile = {
  id: USER,
  displayName: 'Desk',
  timezone: 'Asia/Kolkata',
  locale: 'en',
  weightUnit: 'kg',
  lengthUnit: 'cm',
  weeklyGoal: 3,
};
function newStore() {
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
    () => '00000000-0000-4000-8000-000000000999',
  );
}
const row = (id: string, number: number, name: string, archived = false) => ({
  id,
  number,
  name,
  ageStatus: 'adult',
  archived,
  linkState: 'unlinked',
  revision: 1,
  status: 'active',
  validThrough: null,
  dueAmountPaise: 0,
  overdueAmountPaise: 0,
  creditAmountPaise: 0,
  pendingRequest: false,
  phone: '+919876500001',
  email: null,
  joinedOn: '2026-01-01',
  tags: ['staff-only'],
  externalId: 'EXT-9',
});
const ASHA = '33333333-3333-4333-8333-333333333301';
const RAVI = '33333333-3333-4333-8333-333333333302';
const OLD = '33333333-3333-4333-8333-333333333303';
async function seedRoster(ageMs: number) {
  const now = Date.now();
  await refreshRoster({
    store: mockStore,
    userId: USER,
    gymId: GYM,
    role: 'front_desk',
    now: () => now - ageMs,
    load: async () =>
      ({
        rows: [
          row(ASHA, 12, 'Asha Rao'),
          row(RAVI, 13, 'Ravi Kumar'),
          row(OLD, 14, 'Old Member', true),
        ],
        limit: 100,
        nextCursor: null,
        today: '2026-12-21',
      }) as never,
  });
}
async function show() {
  const view = await renderKit(<MarkVisitScreen />);
  await act(async () => {});
  return view;
}

beforeEach(() => {
  setCurrentLocale('en');
  mockStore = newStore();
  jest.mocked(gymCommand).mockClear();
});

it('with no list on the phone, says to download it and offers the download', async () => {
  await show();
  expect(screen.getByText(t('visitMarkNoRoster'))).toBeOnTheScreen();
  expect(screen.getByText(t('ownRosterDownload'))).toBeOnTheScreen();
});

it('with a fresh list, shows the members who are not archived, and a search narrows them', async () => {
  await seedRoster(1000);
  await show();
  expect(screen.getByText(/Asha Rao/)).toBeOnTheScreen();
  expect(screen.getByText(/Ravi Kumar/)).toBeOnTheScreen();
  expect(screen.queryByText(/Old Member/)).toBeNull();
  fireEvent.changeText(screen.getByLabelText(t('visitMarkSearch')), 'ravi');
  expect(screen.queryByText(/Asha Rao/)).toBeNull();
  fireEvent.changeText(screen.getByLabelText(t('visitMarkSearch')), '12');
  expect(screen.getByText(/Asha Rao/)).toBeOnTheScreen();
});

it('marking saves the visit on the phone, with the time of the mark and when the list was synced', async () => {
  await seedRoster(1000);
  await show();
  await act(async () => {
    fireEvent.press(screen.getByText(/Asha Rao/));
  });
  const [operation] = gymOperations(mockStore);
  expect(operation).toMatchObject({ kind: 'visit.record', gymId: GYM, status: 'pending' });
  expect(operation!.payload).toMatchObject({ memberId: ASHA });
  expect(typeof operation!.payload.rosterSyncedAt).toBe('string');
  expect(screen.getByText(t('visitMarkSaved'))).toBeOnTheScreen();
});

it('a list more than 24 hours old says so, keeps the names, and marks nothing', async () => {
  await seedRoster(ROSTER_MUTATION_STOP_MS + 60_000);
  await show();
  expect(screen.getByText(t('visitMarkStale'))).toBeOnTheScreen();
  expect(screen.getByText(/Asha Rao/)).toBeOnTheScreen();
  await act(async () => {
    fireEvent.press(screen.getByText(/Asha Rao/));
  });
  expect(gymOperations(mockStore)).toHaveLength(0);
});

it('never shows a phone number, tag or external id from the list', async () => {
  await seedRoster(1000);
  await show();
  const text = JSON.stringify(screen.toJSON());
  expect(text).not.toMatch(/9876500001|staff-only|EXT-9/);
});
