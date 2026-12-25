import { act, fireEvent, screen } from '@testing-library/react-native';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { setCurrentLocale, t, tf } from '@/lib/i18n';
import { createMemberStore } from '@/data/member-store';
import { emptyMemberData, type LocalCache, type Profile } from '@/data/types';
import { gymOperations } from '@/data/gym-outbox';
import { gymCommand } from '@/data/gym-api';
import { loadRegister } from '@/data/gym-register-api';
import { loadRoster, refreshRoster } from '../../roster/roster-store';
import { ROSTER_MUTATION_STOP_MS } from '../../roster/roster-policy';
import { MarkVisitScreen } from '../MarkVisitScreen';

// G19.app: marking a visit. Online it asks the gym's own member list; without a connection it uses the list saved on the phone,
// which must be at most 24 hours old: past that the names stay readable and nothing can be marked.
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

const offline = () => Object.assign(new Error('TypeError: Network request failed'), { code: '' });
const page = (rows: unknown[]) =>
  ({ rows, limit: 30, nextCursor: null, today: '2026-12-21' }) as never;

beforeEach(() => {
  setCurrentLocale('en');
  mockStore = newStore();
  jest.mocked(gymCommand).mockClear();
  jest
    .mocked(loadRegister)
    .mockReset()
    .mockResolvedValue(page([row(ASHA, 12, 'Asha Rao'), row(RAVI, 13, 'Ravi Kumar')]));
});

describe('with a connection', () => {
  it('lists the gym’s members at once: nothing has to be downloaded first', async () => {
    await show();
    expect(screen.getByText('Asha Rao · #12')).toBeOnTheScreen();
    expect(screen.queryByText(t('ownRosterDownload'))).toBeNull();
    expect(jest.mocked(loadRegister).mock.calls[0]![1]).toMatchObject({ archived: 'active' });
  });

  it('a search asks the gym’s own list', async () => {
    jest.useFakeTimers();
    await show();
    fireEvent.changeText(screen.getByLabelText(t('searchMembers')), ' ravi ');
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(jest.mocked(loadRegister).mock.calls.at(-1)![1]).toMatchObject({ q: 'ravi' });
    jest.useRealTimers();
  });

  it('one tap marks the visit once: the row then says so and is no longer a button', async () => {
    await show();
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: /Asha Rao/ }));
    });
    const [operation] = gymOperations(mockStore);
    expect(operation).toMatchObject({ kind: 'visit.record', gymId: GYM, status: 'pending' });
    expect(operation!.payload).toMatchObject({ memberId: ASHA });
    // The gym's own list was used, so no saved list is named as the source.
    expect(operation!.payload.rosterSyncedAt).toBeUndefined();
    expect(screen.getByText(t('deskHereToday'))).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /Asha Rao/ })).toBeNull();
    fireEvent.press(screen.getByText('Asha Rao · #12'));
    expect(gymOperations(mockStore)).toHaveLength(1);
    expect(screen.getByRole('button', { name: /Ravi Kumar/ })).toBeOnTheScreen();
  });

  it('says a mark was taken once the gym has it', async () => {
    jest.mocked(gymCommand).mockResolvedValueOnce({ id: 'v' } as never);
    await show();
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: /Asha Rao/ }));
    });
    expect(await screen.findByText(tf('deskVisitDone', { name: 'Asha Rao' }))).toBeOnTheScreen();
  });

  it('a failed read that is not a lost connection offers another try, and no saved list', async () => {
    await seedRoster(1000);
    jest
      .mocked(loadRegister)
      .mockRejectedValueOnce(Object.assign(new Error('relation gym_members'), { code: '42P01' }));
    await show();
    expect(screen.getByText(t('errorTitle'))).toBeOnTheScreen();
    expect(screen.queryByText(/gym_members|Asha Rao/)).toBeNull();
    await act(async () => {
      fireEvent.press(screen.getByText(t('tryAgain')));
    });
    expect(screen.getByText('Asha Rao · #12')).toBeOnTheScreen();
  });
});

describe('what the marks are made from', () => {
  afterEach(() => jest.restoreAllMocks());
  const tap = (name: RegExp) =>
    act(async () => {
      fireEvent.press(screen.getByRole('button', { name }));
    });

  it('a screen left open for more than a day reads the list again and marks nothing from the old one', async () => {
    await show();
    const later = Date.now() + ROSTER_MUTATION_STOP_MS + 60_000;
    jest.spyOn(Date, 'now').mockReturnValue(later);
    jest.mocked(loadRegister).mockRejectedValue(offline());
    await tap(/Asha Rao/);
    expect(gymOperations(mockStore)).toHaveLength(0);
    expect(screen.getByText(t('deskOfflineNoList'))).toBeOnTheScreen();
  });

  it('says the old list was read again, so that tap is not lost without a word', async () => {
    await show();
    const later = Date.now() + ROSTER_MUTATION_STOP_MS + 60_000;
    jest.spyOn(Date, 'now').mockReturnValue(later);
    await tap(/Asha Rao/);
    expect(gymOperations(mockStore)).toHaveLength(0);
    expect(screen.getByText(t('deskListReread'))).toBeOnTheScreen();
    await tap(/Asha Rao/);
    expect(gymOperations(mockStore)).toHaveLength(1);
    expect(screen.queryByText(t('deskListReread'))).toBeNull();
  });

  it('a saved list read within the last hour is not downloaded again', async () => {
    await seedRoster(30 * 60_000);
    await show();
    // The one read is the list on this screen.
    expect(loadRegister).toHaveBeenCalledTimes(1);
  });

  it('a second member tapped while the first is being saved is marked too', async () => {
    await show();
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: /Asha Rao/ }));
      fireEvent.press(screen.getByRole('button', { name: /Ravi Kumar/ }));
      fireEvent.press(screen.getByRole('button', { name: /Ravi Kumar/ }));
    });
    expect(gymOperations(mockStore).map((o) => o.payload.memberId)).toEqual([ASHA, RAVI]);
  });

  it('a list saved for offline use is brought up to date here, and none is saved unasked', async () => {
    const saved = () => loadRoster(mockStore, { userId: USER, gymId: GYM }, Date.now()).roster;
    const first = await show();
    expect(saved()).toBeNull();
    first.unmount();
    await seedRoster(ROSTER_MUTATION_STOP_MS - 60_000);
    const before = saved()!.syncedAt;
    await show();
    expect(Date.parse(saved()!.syncedAt)).toBeGreaterThan(Date.parse(before));
  });

  it('when only the next page cannot be read, the members on show stay, once', async () => {
    await seedRoster(1000);
    jest
      .mocked(loadRegister)
      .mockImplementation(async (_gym, query) =>
        query?.after !== undefined
          ? Promise.reject(offline())
          : ({ ...(page([row(ASHA, 12, 'Asha Rao')]) as object), nextCursor: 12 } as never),
      );
    await show();
    await act(async () => {
      fireEvent.press(screen.getByText(t('ownLoadMore')));
    });
    expect(screen.getAllByText('Asha Rao · #12')).toHaveLength(1);
    expect(screen.queryByText(t('deskOfflineList'))).toBeNull();
  });
});

describe('without a connection', () => {
  const showOffline = async () => {
    jest.mocked(loadRegister).mockRejectedValue(offline());
    return show();
  };

  it('with no list on the phone, says how to get one', async () => {
    await showOffline();
    expect(screen.getByText(t('deskOfflineNoList'))).toBeOnTheScreen();
  });

  it('with a fresh list, shows the members who are not archived, and a search narrows them', async () => {
    await seedRoster(1000);
    await showOffline();
    expect(screen.getByText(t('deskOfflineList'))).toBeOnTheScreen();
    expect(screen.getByText(/Asha Rao/)).toBeOnTheScreen();
    expect(screen.getByText(/Ravi Kumar/)).toBeOnTheScreen();
    expect(screen.queryByText(/Old Member/)).toBeNull();
    fireEvent.changeText(screen.getByLabelText(t('searchMembers')), 'ravi');
    expect(screen.queryByText(/Asha Rao/)).toBeNull();
    fireEvent.changeText(screen.getByLabelText(t('searchMembers')), '12');
    expect(screen.getByText(/Asha Rao/)).toBeOnTheScreen();
  });

  it('marking saves the visit on the phone, with the time of the mark and when the list was synced', async () => {
    await seedRoster(1000);
    await showOffline();
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: /Asha Rao/ }));
    });
    const [operation] = gymOperations(mockStore);
    expect(operation).toMatchObject({ kind: 'visit.record', gymId: GYM, status: 'pending' });
    expect(operation!.payload).toMatchObject({ memberId: ASHA });
    expect(typeof operation!.payload.rosterSyncedAt).toBe('string');
    expect(screen.getByText(t('deskVisitWaiting'))).toBeOnTheScreen();
  });

  it('a list more than 24 hours old says so, keeps the names, and marks nothing', async () => {
    await seedRoster(ROSTER_MUTATION_STOP_MS + 60_000);
    await showOffline();
    expect(screen.getByText(t('visitMarkStale'))).toBeOnTheScreen();
    expect(screen.getByText(/Asha Rao/)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /Asha Rao/ })).toBeNull();
    fireEvent.press(screen.getByText(/Asha Rao/));
    expect(gymOperations(mockStore)).toHaveLength(0);
  });
});

it.each(['online', 'offline'])(
  'never shows a phone number, tag or external id (%s)',
  async (mode) => {
    await seedRoster(1000);
    if (mode === 'offline') jest.mocked(loadRegister).mockRejectedValue(offline());
    await show();
    expect(screen.getByText(/Asha Rao/)).toBeOnTheScreen();
    const text = JSON.stringify(screen.toJSON());
    expect(text).not.toMatch(/9876500001|staff-only|EXT-9/);
  },
);
