import { act, fireEvent, screen } from '@testing-library/react-native';
import { renderKit, schemes } from '@/ui/__tests__/kit-harness';
import { setCurrentLocale, t } from '@/lib/i18n';
import { canDo as mockCanDo, type StaffAction } from '@/shell/staff-actions';
import type { GymRole } from '../roles';
import { GymMoneyScreen, GymMoreScreen, GymTodayScreen, GymVisitsScreen } from '../GymHomeScreens';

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
jest.mock('expo-crypto', () => ({ randomUUID: () => 'fixed-reference-id' }));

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
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
  };
});
// One snapshot, so the screen's subscription to the store does not see a new value on every read.
const mockVisitsStore = {
  profile: { id: '00000000-0000-4000-8000-0000000000aa' },
  getSnapshot: (() => {
    const snapshot = { drafts: {} };
    return () => snapshot;
  })(),
  subscribe: () => () => undefined,
  saveDraft: jest.fn(),
  mutateDraft: jest.fn(),
};
jest.mock('@/data/MemberProvider', () => ({
  useMember: () => ({
    store: mockVisitsStore,
    profile: { id: '00000000-0000-4000-8000-0000000000aa' },
  }),
}));
jest.mock('@/data/gym-register-api', () => ({ loadRegister: jest.fn() }));
jest.mock('@/data/gym-outbox', () => ({ gymOperations: () => [], syncGymOutbox: jest.fn() }));

const GYM = '11111111-1111-4111-8111-111111111111';
const MEMBER = '33333333-3333-4333-8333-333333333333';
let mockRole: GymRole = 'owner';
jest.mock('../GymProvider', () => ({
  useGym: () => ({
    gym: { id: GYM, name: 'Iron Works', timezone: 'Asia/Kolkata' },
    plans: [],
    role: mockRole,
    can: (action: StaffAction) => mockCanDo(mockRole, action),
    refresh: jest.fn(),
  }),
}));

const mockRpc = jest.fn();
const mockVisitsRange = jest.fn();
jest.mock('@/lib/supabase', () => ({
  requireBackend: () => ({
    rpc: (...args: unknown[]) => mockRpc(...args),
    from: () => {
      const chain: Record<string, unknown> = {};
      for (const name of ['select', 'eq', 'order']) chain[name] = () => chain;
      chain.range = (...args: unknown[]) => mockVisitsRange(...args);
      // G19.app: the visits screen names the members of a page of visits.
      chain.in = async () => ({
        data: [{ id: '33333333-3333-4333-8333-333333333333', name: 'Asha', number: 12 }],
        error: null,
      });
      return chain;
    },
  }),
}));

const OWNER_DASHBOARD = {
  date: '2026-12-06',
  dueToday: 0,
  overdue: 0,
  totalDue: 150000,
  visitsToday: 7,
  activeMembers: 42,
  collections: 987500,
  recentPayments: [
    {
      id: '55555555-5555-4555-8555-555555555555',
      member_id: MEMBER,
      name: 'Asha',
      amount_paise: 250000,
      method: 'upi',
      received_at: '2026-12-06T08:30:00Z',
    },
  ],
};
const FRONT_DESK_DASHBOARD = { date: '2026-12-06', visitsToday: 7, activeMembers: 42 };

beforeEach(() => {
  setCurrentLocale('en');
  mockRole = 'owner';
  // G19.app: the visits screen reads gym_visits_v1; every other call answers with the dashboard, as before.
  mockRpc.mockImplementation(async (name: string, ...rest: unknown[]) =>
    name === 'gym_visits_v1'
      ? mockVisitsRange(name, ...rest)
      : { data: OWNER_DASHBOARD, error: null },
  );
  mockVisitsRange.mockResolvedValue({ data: { visits: [] }, error: null });
});

async function show(element: React.ReactElement, scheme: 'dark' | 'light' = 'dark') {
  const view = await renderKit(element, { scheme });
  await act(async () => {});
  // The visits screen asks twice in a row (the visits, then the members' names).
  await act(async () => {});
  return view;
}

describe('Today: restricted figures are absent for front desk, not disabled', () => {
  it('owner sees the dues and collections report, the role by name and the date formatted', async () => {
    await show(<GymTodayScreen />);
    expect(screen.getByText(t('dues'))).toBeOnTheScreen();
    expect(screen.getByText(t('ownCollectedAllTime'))).toBeOnTheScreen();
    expect(screen.getByText(`${t('roleOwner')} · 6 Dec 2026`)).toBeOnTheScreen();
    expect(screen.queryByText(/2026-12-06|front_desk/)).toBeNull();
    expect(screen.getByText('Asha')).toBeOnTheScreen();
  });

  it('front desk sees the counts only: no dues, no collections, no payments', async () => {
    mockRole = 'front_desk';
    mockRpc.mockResolvedValue({ data: FRONT_DESK_DASHBOARD, error: null });
    await show(<GymTodayScreen />);
    expect(screen.getByText(t('visitsToday'))).toBeOnTheScreen();
    expect(screen.getByText(t('activeRegister'))).toBeOnTheScreen();
    expect(screen.queryByText(t('dues'))).toBeNull();
    expect(screen.queryByText(t('ownCollectedAllTime'))).toBeNull();
    expect(screen.queryByText('Asha')).toBeNull();
    expect(screen.getByText(t('frontDeskTodayNote'))).toBeOnTheScreen();
    expect(screen.getByText(`${t('roleFrontDesk')} · 6 Dec 2026`)).toBeOnTheScreen();
  });

  it('front desk is shown no money even if a response carried it', async () => {
    mockRole = 'front_desk';
    await show(<GymTodayScreen />);
    expect(screen.queryByText(t('dues'))).toBeNull();
    expect(screen.queryByText(t('ownCollectedAllTime'))).toBeNull();
    expect(screen.queryByText('Asha')).toBeNull();
  });

  it('shows a loading panel, then a recoverable error with no raw message, and retries', async () => {
    mockRpc.mockResolvedValueOnce({ data: null, error: new Error('permission denied (42501)') });
    await show(<GymTodayScreen />);
    expect(screen.getByText(t('errorTitle'))).toBeOnTheScreen();
    expect(screen.queryByText(/42501|permission denied/)).toBeNull();
    await act(async () => {
      fireEvent.press(screen.getByText(t('tryAgain')));
    });
    expect(screen.getByText(t('dues'))).toBeOnTheScreen();
  });

  it('refuses a dashboard that breaks the contract as an error, not as zeros', async () => {
    mockRpc.mockResolvedValueOnce({ data: { date: 'soon' }, error: null });
    await show(<GymTodayScreen />);
    expect(screen.getByText(t('errorTitle'))).toBeOnTheScreen();
  });

  it.each(['en', 'hi'] as const)('reads in %s in both themes', async (locale) => {
    setCurrentLocale(locale);
    for (const scheme of schemes) {
      const view = await show(<GymTodayScreen />, scheme);
      expect(screen.getByText(t('dues'))).toBeOnTheScreen();
      expect(screen.getByText(new RegExp(t('roleOwner')))).toBeOnTheScreen();
      expect(screen.queryByText(/2026-12-06/)).toBeNull();
      view.unmount();
    }
  });
});

describe('Money', () => {
  it('owner and manager read the report and may record a payment', async () => {
    for (const role of ['owner', 'manager'] as const) {
      mockRole = role;
      const view = await show(<GymMoneyScreen />);
      expect(screen.getByText(t('dues'))).toBeOnTheScreen();
      expect(screen.getByText(t('recordPayment'))).toBeOnTheScreen();
      view.unmount();
    }
  });

  it('front desk records payments but has no report, and the screen asks for none', async () => {
    mockRole = 'front_desk';
    await show(<GymMoneyScreen />);
    expect(screen.queryByText(t('dues'))).toBeNull();
    expect(screen.queryByText(t('ownCollectedAllTime'))).toBeNull();
    expect(screen.getByText(t('frontDeskMoneyNote'))).toBeOnTheScreen();
    expect(screen.getByText(t('recordPayment'))).toBeOnTheScreen();
  });

  it('a retired role is offered neither the report nor a payment', async () => {
    mockRole = 'trainer' as GymRole;
    await show(<GymMoneyScreen />);
    expect(screen.queryByText(t('dues'))).toBeNull();
    expect(screen.queryByText(t('recordPayment'))).toBeNull();
  });
});

describe('More', () => {
  it.each(['owner', 'manager'] as const)('%s is offered Membership plans', async (role) => {
    mockRole = role;
    await show(<GymMoreScreen />);
    expect(screen.getByText(t('plans'))).toBeOnTheScreen();
    fireEvent.press(screen.getByText(t('plans')));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/gym/[gymId]/plans',
      params: { gymId: GYM },
    });
  });

  it('front desk is not offered Membership plans, and the role reads by name', async () => {
    mockRole = 'front_desk';
    await show(<GymMoreScreen />);
    expect(screen.queryByText(t('plans'))).toBeNull();
    expect(screen.getByText(t('workspaces'))).toBeOnTheScreen();
    expect(screen.getByText(t('roleFrontDesk'))).toBeOnTheScreen();
    expect(screen.queryByText(/Asia\/Kolkata/)).toBeNull();
    expect(screen.queryByText(/front_desk/)).toBeNull();
  });

  it.each(['en', 'hi'] as const)('is complete in %s, in both themes', async (locale) => {
    setCurrentLocale(locale);
    for (const scheme of schemes) {
      const view = await show(<GymMoreScreen />, scheme);
      expect(screen.getByText(t('plans'))).toBeOnTheScreen();
      expect(screen.getByText(t('pendingOperations'))).toBeOnTheScreen();
      view.unmount();
    }
  });
});

describe('Visits', () => {
  it('shows the empty state when no visit is recorded', async () => {
    await show(<GymVisitsScreen />);
    expect(screen.getByText(t('noVisitsYet'))).toBeOnTheScreen();
  });

  it('shows a visit with the time in the gym’s own zone, not an engine default', async () => {
    mockVisitsRange.mockResolvedValue({
      data: {
        visits: [
          {
            id: '55555555-5555-4555-8555-555555555555',
            memberId: MEMBER,
            occurredAt: '2026-12-06T08:30:00.000Z',
            localDate: '2026-12-06',
            receivedAt: '2026-12-06T08:30:00.000Z',
            source: 'staff',
            verification: 'staff_verified',
            counted: true,
            eligible: true,
            eligibilityVersion: 1,
            reasons: [],
            review: null,
            locationBand: null,
            posterVersion: null,
            deviceId: null,
            externalEventId: null,
            actorId: null,
            reconciledFrom: null,
            versions: [],
          },
        ],
      },
      error: null,
    });
    await show(<GymVisitsScreen />);
    expect(screen.getByText(/Asha · #12/)).toBeOnTheScreen();
    expect(screen.getByText(/6 Dec 2026, 2:00 pm/)).toBeOnTheScreen();
  });

  it('shows a recoverable error, never the raw message', async () => {
    mockVisitsRange.mockResolvedValueOnce({ data: null, error: new Error('JWT expired') });
    await show(<GymVisitsScreen />);
    expect(screen.getByText(t('errorTitle'))).toBeOnTheScreen();
    expect(screen.queryByText(/JWT/)).toBeNull();
    await act(async () => {
      fireEvent.press(screen.getByText(t('tryAgain')));
    });
    expect(screen.getByText(t('noVisitsYet'))).toBeOnTheScreen();
  });

  it('front desk may mark a visit; a retired role may not', async () => {
    mockRole = 'front_desk';
    const view = await show(<GymVisitsScreen />);
    expect(screen.getByText(t('markVisit'))).toBeOnTheScreen();
    view.unmount();
    mockRole = 'trainer' as GymRole;
    await show(<GymVisitsScreen />);
    expect(screen.queryByText(t('markVisit'))).toBeNull();
  });
});

describe('Today and Money: manager, loading, payment methods and bad money', () => {
  it('manager sees the same report as the owner', async () => {
    mockRole = 'manager';
    await show(<GymTodayScreen />);
    expect(screen.getByText(t('dues'))).toBeOnTheScreen();
    expect(screen.getByText(t('ownCollectedAllTime'))).toBeOnTheScreen();
    expect(screen.getByText(`${t('roleManager')} · 6 Dec 2026`)).toBeOnTheScreen();
  });

  it('shows a loading panel until the dashboard arrives', async () => {
    mockRpc.mockReturnValue(new Promise(() => {}));
    await renderKit(<GymTodayScreen />);
    expect(screen.getByText(t('loadingData'))).toBeOnTheScreen();
  });

  it('names a payment method in words, in both languages', async () => {
    for (const locale of ['en', 'hi'] as const) {
      setCurrentLocale(locale);
      const view = await show(<GymTodayScreen />);
      expect(screen.getByText(new RegExp(t('upi')))).toBeOnTheScreen();
      expect(screen.queryByText(/card_external/)).toBeNull();
      view.unmount();
    }
  });

  it('reads an unknown payment method as Other, never as the database word', async () => {
    mockRpc.mockResolvedValue({
      data: {
        ...OWNER_DASHBOARD,
        recentPayments: [{ ...OWNER_DASHBOARD.recentPayments[0], method: 'barter_v2' }],
      },
      error: null,
    });
    await show(<GymTodayScreen />);
    expect(screen.getByText(new RegExp(t('other')))).toBeOnTheScreen();
    expect(screen.queryByText(/barter_v2/)).toBeNull();
  });

  it('shows an error, not a crash, when the server sends money that is not whole paise', async () => {
    mockRpc.mockResolvedValue({
      data: { ...OWNER_DASHBOARD, totalDue: 1050.5 },
      error: null,
    });
    await show(<GymTodayScreen />);
    expect(screen.getByText(t('errorTitle'))).toBeOnTheScreen();
    expect(screen.queryByText(t('frontDeskTodayNote'))).toBeNull();
  });

  it('front desk on the Money screen asks for no dashboard at all', async () => {
    mockRole = 'front_desk';
    await show(<GymMoneyScreen />);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it.each(['en', 'hi'] as const)('front desk Today reads in %s in both themes', async (locale) => {
    setCurrentLocale(locale);
    mockRole = 'front_desk';
    mockRpc.mockResolvedValue({ data: FRONT_DESK_DASHBOARD, error: null });
    for (const scheme of schemes) {
      const view = await show(<GymTodayScreen />, scheme);
      expect(screen.getByText(t('frontDeskTodayNote'))).toBeOnTheScreen();
      expect(screen.queryByText(t('dues'))).toBeNull();
      view.unmount();
    }
  });
});
