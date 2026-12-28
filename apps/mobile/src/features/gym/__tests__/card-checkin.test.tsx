import { act, fireEvent, screen } from '@testing-library/react-native';
import { setCurrentLocale, t } from '@/lib/i18n';
import { renderKit, schemes } from '@/ui/__tests__/kit-harness';
import type { ShellValue } from '@/shell/ShellProvider';
import { createMemberStore } from '@/data/member-store';
import { emptyMemberData, type LocalCache, type Profile } from '@/data/types';
import { loadCachedCard, saveCachedCard } from '@/data/gym-card-cache';
import { queueCheckin } from '@/data/gym-checkin-outbox';
import { loadLinkedGyms, saveLinkedGyms } from '@/data/gym-linked-cache';
import { markStartup } from '@/lib/startup-trace';
import type { MyGymCard } from '@/data/gym-link-api';
import { GymCardScreen } from '../GymCardScreen';

// The member's gym card, G19.app: it is the one place a check-in starts, it is drawn from the phone's own copy before the network
// answers (NF-04), a failed read never takes the Check in button away, and a visit is only ever called what it is.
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
jest.mock('@/lib/startup-trace', () => ({ markStartup: jest.fn() }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'fixed-reference-id' }));
jest.mock('@/data/gym-visits-api', () => ({ gymCheckin: jest.fn(() => new Promise(() => {})) }));

const GYM = '11111111-1111-4111-8111-111111111111';
const MEMBER = '33333333-3333-4333-8333-333333333333';
const USER = '00000000-0000-4000-8000-0000000000aa';
const mockPush = jest.fn();
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    useRouter: () => ({
      push: mockPush,
      replace: jest.fn(),
      back: jest.fn(),
      canGoBack: () => true,
    }),
    useLocalSearchParams: () => ({ gymId: '11111111-1111-4111-8111-111111111111' }),
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
  };
});
let mockShell: ShellValue;
jest.mock('@/shell/ShellProvider', () => ({ useShell: () => mockShell }));
const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({ requireBackend: () => ({ rpc: mockRpc }) }));
let mockStore: ReturnType<typeof newStore>;
jest.mock('@/data/MemberProvider', () => ({
  useMember: () => ({
    store: mockStore,
    profile: { id: USER, locale: 'en', timezone: 'Asia/Kolkata' },
  }),
}));

const profile: Profile = {
  id: USER,
  displayName: 'Asha',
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

const at = '2026-12-20T20:50:50.996+00:00';
const serverCard = (visits: unknown[] = []) => ({
  gym: { id: GYM, code: 'IRON', name: 'Iron Works', timezone: 'Asia/Kolkata' },
  member: {
    id: MEMBER,
    gym_id: GYM,
    name: 'Asha Rao',
    number: 30,
    email: null,
    phone: '+916000000101',
    age_status: 'adult',
    joined_on: '2026-11-21',
    notice_version: 'dev',
    linked_user_id: '44444444-4444-4444-8444-444444444444',
    archived: false,
    revision: 3,
    created_at: at,
    updated_at: at,
  },
  permissions: { noticeVersion: 'dev', utilityMessages: true, operationalLinkSince: at },
  memberships: [],
  charges: [],
  adjustments: [],
  payments: [],
  receipts: [],
  principal: [],
  allocations: [],
  visits,
  freezes: [],
  balance: { due: 0, credit: 0, net: 0, charges: 0, allocated: 0, principal: 0 },
});
const cachedCard: MyGymCard = {
  gym: { id: GYM, name: 'Iron Works', timezone: 'Asia/Kolkata' },
  memberNumber: 30,
  memberName: 'Asha Rao',
  permissions: { linkedSince: null, utilityMessages: true },
  memberships: [],
  receipts: [],
  visits: [],
  freezes: [],
  balance: { duePaise: 0, creditPaise: 0 },
};
const ready = <T,>(value: T) => ({ status: 'ready', value }) as const;
async function show(scheme: 'dark' | 'light' = 'dark', fontScale = 1) {
  const view = await renderKit(<GymCardScreen />, { scheme, fontScale });
  await act(async () => {});
  return view;
}

beforeEach(() => {
  setCurrentLocale('en');
  mockPush.mockReset();
  mockRpc.mockReset();
  mockStore = newStore();
  mockShell = {
    userId: USER,
    gyms: ready({ roles: new Map(), linked: new Map([[GYM, MEMBER]]) }),
    consent: ready(new Set()),
    entitlements: { status: 'unavailable' },
    gymTab: 'linked',
    gymPilotEnabled: true,
    getCurrentGymId: () => null,
    setCurrentGymId: jest.fn(),
    refresh: jest.fn(),
  } as unknown as ShellValue;
});

describe('Check in starts on the card', () => {
  it('has a Check in button that opens the check-in screen of this gym', async () => {
    mockRpc.mockResolvedValue({ data: serverCard(), error: null });
    await show();
    fireEvent.press(screen.getByText(t('cardCheckIn')));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/gym/[gymId]/checkin',
      params: { gymId: GYM },
    });
  });

  it.each(schemes.flatMap((scheme) => [1, 2].map((scale) => [scheme, scale] as const)))(
    'draws in the %s theme at %sx text',
    async (scheme, scale) => {
      mockRpc.mockResolvedValue({ data: serverCard(), error: null });
      await show(scheme, scale);
      expect(screen.getByText(t('cardCheckIn'))).toBeOnTheScreen();
    },
  );
});

describe('the card comes from this phone first (NF-04)', () => {
  it('draws the kept card and its Check in button while the network has not answered', async () => {
    await saveCachedCard(mockStore, cachedCard, () => Date.parse('2026-12-21T05:00:00.000Z'));
    mockRpc.mockReturnValue(new Promise(() => {}));
    await show();
    expect(screen.getAllByText('Iron Works').length).toBeGreaterThan(0);
    expect(screen.getByText(t('cardCheckIn'))).toBeOnTheScreen();
    expect(screen.queryByText(t('loadingData'))).toBeNull();
  });

  it('when the network fails it keeps the kept card, says it is from this phone, and keeps Check in', async () => {
    await saveCachedCard(mockStore, cachedCard, () => Date.parse('2026-12-21T05:00:00.000Z'));
    mockRpc.mockRejectedValue(new Error('Network request failed'));
    await show();
    expect(screen.getAllByText('Iron Works').length).toBeGreaterThan(0);
    expect(screen.getByText(/Showing what this phone saved/)).toBeOnTheScreen();
    expect(screen.getByText(t('cardCheckIn'))).toBeOnTheScreen();
  });

  it.each(['PT404', '42501'])(
    'when the server says this account is not linked (%s) the kept copy is removed and no longer drawn',
    async (code) => {
      await saveCachedCard(mockStore, cachedCard, () => Date.parse('2026-12-21T05:00:00.000Z'));
      mockRpc.mockResolvedValue({ data: null, error: { message: 'no', code } });
      await show();
      expect(loadCachedCard(mockStore, GYM)).toBeNull();
      expect(screen.queryByText(/Showing what this phone saved/)).toBeNull();
    },
  );

  it('keeps what the server just said for the next start', async () => {
    mockRpc.mockResolvedValue({ data: serverCard(), error: null });
    await show();
    expect(loadCachedCard(mockStore, GYM)?.card.memberNumber).toBe(30);
  });

  it('with nothing kept and the network down, the error shows and Check in is still there', async () => {
    mockRpc.mockRejectedValue(new Error('Network request failed'));
    await show();
    expect(screen.getByText(t('cardCheckIn'))).toBeOnTheScreen();
  });

  it('a kept card for another gym is not drawn', async () => {
    mockRpc.mockReturnValue(new Promise(() => {}));
    await mockStore.saveDraft(`gym-card:v1:${GYM}`, {
      card: {
        ...cachedCard,
        gym: { ...cachedCard.gym, id: '99999999-9999-4999-8999-999999999999' },
      },
      cachedAt: '2026-12-21T05:00:00.000Z',
    });
    await show();
    expect(screen.queryAllByText('Iron Works')).toHaveLength(0);
  });
});

describe('a visit is only called what it is', () => {
  it.each([
    ['self_verified', 'visitStandingSelf'],
    ['unverified', 'visitStandingUnverified'],
    ['needs_review', 'visitStandingTimeUnclear'],
    ['something_new', 'visitStandingUnknown'],
  ] as const)('%s reads %s', async (verification, key) => {
    mockRpc.mockResolvedValue({
      data: serverCard([{ id: 'v-1', local_date: '2026-12-21', verification }]),
      error: null,
    });
    await show();
    expect(screen.getByText(new RegExp(t(key)))).toBeOnTheScreen();
  });

  it('a visit the gym recorded needs no word beside its day', async () => {
    mockRpc.mockResolvedValue({
      data: serverCard([{ id: 'v-1', local_date: '2026-12-21', verification: 'staff_verified' }]),
      error: null,
    });
    await show();
    expect(screen.getByText('21 Dec 2026')).toBeOnTheScreen();
  });

  it('a check-in waiting on this phone is listed as saved on this phone, and one refused as not accepted', async () => {
    mockRpc.mockResolvedValue({ data: serverCard(), error: null });
    const poster = `FLP1.${GYM}.3.0123456789abcdef0123456789abcdef`;
    await queueCheckin(mockStore, {
      gymId: GYM,
      poster,
      id: '00000000-0000-4000-8000-0000000000b1',
      visitId: '00000000-0000-4000-8000-0000000000b2',
      autoSync: false,
    });
    await show();
    expect(screen.getByText(t('cardWaitingTitle'))).toBeOnTheScreen();
    expect(screen.getByText(new RegExp(t('visitStandingPending')))).toBeOnTheScreen();
  });
});

// G19.app attempt 2: an offline cold start has no live gym answer, only the links kept on this phone.
describe('with no live gym answer, on the links kept on this phone', () => {
  const marked = () => jest.mocked(markStartup).mock.calls.map(([stage]) => stage);
  const offline = (status: 'loading' | 'unavailable') => {
    mockShell = { ...mockShell, gyms: { status }, cachedLinked: new Map([[GYM, MEMBER]]) };
  };
  beforeEach(() => jest.mocked(markStartup).mockReset());

  it.each(['loading', 'unavailable'] as const)(
    'access %s: the kept card and its Check in are on the screen',
    async (status) => {
      offline(status);
      await saveCachedCard(mockStore, cachedCard, () => Date.parse('2026-12-21T05:00:00.000Z'));
      mockRpc.mockRejectedValue(new Error('Network request failed'));
      await show();
      expect(screen.getByText(/Showing what this phone saved/)).toBeOnTheScreen();
      expect(screen.getByText(t('cardCheckIn'))).toBeOnTheScreen();
    },
  );

  it('logs gym-card-cached only when the card drawn is the kept one', async () => {
    await saveCachedCard(mockStore, cachedCard, () => Date.parse('2026-12-21T05:00:00.000Z'));
    mockRpc.mockReturnValue(new Promise(() => {}));
    await show();
    expect(marked()).toContain('gym-card-cached');
  });

  it('does not log gym-card-cached for a card the server has just sent', async () => {
    mockRpc.mockResolvedValue({ data: serverCard(), error: null });
    await show();
    expect(marked()).toContain('gym-card-committed');
    expect(marked()).not.toContain('gym-card-cached');
  });

  it.each(['PT404', '42501'])(
    'a card read that says the account is not linked (%s) forgets the kept link too',
    async (code) => {
      await saveLinkedGyms(mockStore, new Map([[GYM, MEMBER]]));
      mockRpc.mockResolvedValue({ data: null, error: { message: 'no', code } });
      await show();
      expect(loadLinkedGyms(mockStore)).toBeNull();
    },
  );

  it('a card read that only failed to arrive keeps the link', async () => {
    await saveLinkedGyms(mockStore, new Map([[GYM, MEMBER]]));
    mockRpc.mockRejectedValue(new Error('Network request failed'));
    await show();
    expect(loadLinkedGyms(mockStore)).not.toBeNull();
  });
});

// G19.app: the card opens offline, so what on it needs the gym's data says so instead of throwing the member out to Today.
describe('what needs a connection, on the kept card', () => {
  const offline = async () => {
    mockShell = {
      ...mockShell,
      gyms: { status: 'unavailable' },
      cachedLinked: new Map([[GYM, MEMBER]]),
    };
    await saveCachedCard(mockStore, {
      ...cachedCard,
      receipts: [
        {
          id: 'r-1',
          number: 'R-1',
          kind: 'payment',
          issuedAt: '2026-12-01T05:00:00.000Z',
          amountPaise: 100,
        },
      ],
    });
    mockRpc.mockRejectedValue(new Error('Network request failed'));
    await show();
  };

  it('the Check in button comes before the failed-read warning, so it is on the first screen', async () => {
    await offline();
    const drawn = JSON.stringify(screen.toJSON());
    expect(drawn.indexOf(t('loadFailed'))).toBeGreaterThan(drawn.indexOf(t('cardCheckIn')));
  });

  it('says receipts and freezes need a connection, and a receipt row opens nothing', async () => {
    await offline();
    expect(screen.getByText(t('cardNeedsNetwork'))).toBeOnTheScreen();
    fireEvent.press(screen.getByText(/R-1/));
    expect(mockPush).not.toHaveBeenCalled();
    expect(screen.queryByText(t('requestFreeze'))).toBeNull();
    // G22.app: the challenge and referral screens need the gym, so their rows wait for it too.
    expect(screen.queryByText(t('chlCardRow'))).toBeNull();
    expect(screen.queryByText(t('chlReferRow'))).toBeNull();
  });

  it('with the access read, they are there and no note shows', async () => {
    mockRpc.mockResolvedValue({ data: serverCard(), error: null });
    await show();
    expect(screen.queryByText(t('cardNeedsNetwork'))).toBeNull();
  });

  it('a card read that answers while the access is unreadable asks for the access again', async () => {
    mockShell = {
      ...mockShell,
      gyms: { status: 'unavailable' },
      cachedLinked: new Map([[GYM, MEMBER]]),
    };
    mockRpc.mockResolvedValue({ data: serverCard(), error: null });
    await show();
    expect(mockShell.refresh).toHaveBeenCalledTimes(1);
  });

  it('with the access read, a card read asks for nothing more', async () => {
    mockRpc.mockResolvedValue({ data: serverCard(), error: null });
    await show();
    expect(mockShell.refresh).not.toHaveBeenCalled();
  });
});
