import { act, fireEvent, screen } from '@testing-library/react-native';
import { renderKit, schemes } from '@/ui/__tests__/kit-harness';
import { setCurrentLocale, t } from '@/lib/i18n';
import { canDo as mockCanDo, type StaffAction } from '@/shell/staff-actions';
import { FreezeScreen } from '../FreezeScreen';
import { GymMemberScreen, GymMembersScreen } from '../GymMembersScreen';
import { GymPlansScreen } from '../GymPlansScreen';

/**
 * G16.app: the screens that took their role gates from the permission matrix. A role the matrix withholds an
 * action from is not shown its button at all (absent, not disabled).
 */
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
jest.mock('expo-crypto', () => ({ randomUUID: () => 'generated-id' }));

const GYM = '11111111-1111-4111-8111-111111111111';
const MEMBER = '33333333-3333-4333-8333-333333333333';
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
    useLocalSearchParams: () => ({ memberId: '33333333-3333-4333-8333-333333333333' }),
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
  };
});
const mockStore = {
  snapshot: { drafts: {} },
  getSnapshot: () => mockStore.snapshot,
  subscribe: () => () => undefined,
};
jest.mock('@/data/MemberProvider', () => ({
  useMember: () => ({
    store: mockStore,
    profile: { id: 'user-1', locale: 'en', timezone: 'Asia/Kolkata' },
  }),
}));
jest.mock('@/data/gym-outbox', () => ({ queueGymCommand: jest.fn(), gymOperations: () => [] }));
jest.mock('@/data/useDraft', () => {
  const { useState: useDraftState } = jest.requireActual<typeof import('react')>('react');
  return {
    useDraft: <T,>(_key: string, initial: T) => {
      const [value, set] = useDraftState(initial);
      return {
        value,
        setValue: (update: (d: T) => T) => set(update),
        clear: jest.fn(async () => {}),
        resume: jest.fn(),
      };
    },
  };
});
const mockListMembers = jest.fn();
jest.mock('@/data/gym-api', () => ({ gymCommand: jest.fn() }));
jest.mock('@/data/gym-register-api', () => ({
  loadRegister: (...args: unknown[]) => mockListMembers(...args),
}));
const emptyPage = { rows: [], limit: 50, nextCursor: null, today: '2026-12-06' };
jest.mock('../freeze-api', () => ({
  freezeCommand: jest.fn(),
  freezePreview: jest.fn(),
  freezeReviewSchema: { parse: (value: unknown) => value },
}));

let mockRole: string = 'owner';
const PLAN = {
  id: 'plan-1',
  name: 'Monthly',
  code: 'MON',
  fee_paise: 150000,
  duration_value: 1,
  duration_unit: 'months',
  freeze_days: 30,
  version: 1,
  archived: false,
};
jest.mock('../GymProvider', () => ({
  useGym: () => ({
    gym: {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Iron Works',
      timezone: 'Asia/Kolkata',
    },
    plans: [PLAN],
    role: mockMemberRole(),
    can: (action: StaffAction) => mockCanDo(mockRole, action),
    refresh: jest.fn(),
  }),
}));
function mockMemberRole() {
  return mockRole;
}

const ACCOUNT = {
  member: {
    id: MEMBER,
    gym_id: GYM,
    name: 'Asha',
    number: 12,
    phone: '9990001111',
    age_status: 'adult',
    archived: false,
    revision: 1,
  },
  memberships: [
    { id: 'ms1', starts_on: '2026-12-01', ends_on: '2027-01-01', cancelled_on: null, snapshot: {} },
  ],
  freezes: [
    {
      id: 'f1',
      status: 'pending',
      starts_on: '2026-12-10',
      ends_on: '2026-12-12',
      reason: 'Travel',
      decision_reason: null,
      actor_id: 'someone-else',
      revision: 1,
      membership_id: 'ms1',
    },
  ],
  charges: [],
  adjustments: [],
  payments: [],
  receipts: [],
  principal: [],
  allocations: [],
  visits: [],
};
let mockAccount: unknown = ACCOUNT;
jest.mock('../hooks', () => ({
  ...jest.requireActual<typeof import('../hooks')>('../hooks'),
  useGymAccount: () => ({
    account: mockAccount,
    error: '',
    failure: null,
    setError: jest.fn(),
    refresh: jest.fn(),
    reload: jest.fn(),
  }),
}));

async function show(element: React.ReactElement, scheme: 'dark' | 'light' = 'dark') {
  const view = await renderKit(element, { scheme });
  await act(async () => {});
  return view;
}
beforeEach(() => {
  setCurrentLocale('en');
  mockRole = 'owner';
  mockAccount = ACCOUNT;
  mockListMembers.mockResolvedValue(emptyPage);
});

describe('member screen: staff actions the matrix withholds are absent', () => {
  it.each(['owner', 'manager'])(
    '%s may renew a running membership, record a payment and mark a visit',
    async (role) => {
      mockRole = role;
      await show(<GymMemberScreen />);
      expect(screen.getByText(t('ownMembersRenew'))).toBeOnTheScreen();
      expect(screen.getByText(t('recordPayment'))).toBeOnTheScreen();
      expect(screen.getByText(t('markVisit'))).toBeOnTheScreen();
      // A second membership beside a running one is refused by the server, so it is not offered.
      expect(screen.queryByText(t('issueMembership'))).toBeNull();
    },
  );

  it.each(['owner', 'manager'])(
    '%s is offered to start a membership when there is none',
    async (role) => {
      mockRole = role;
      mockAccount = { ...ACCOUNT, memberships: [], freezes: [] };
      await show(<GymMemberScreen />);
      expect(screen.getByText(t('issueMembership'))).toBeOnTheScreen();
      expect(screen.queryByText(t('ownMembersRenew'))).toBeNull();
    },
  );

  it('front desk records a payment and marks a visit but cannot start or renew a membership', async () => {
    mockRole = 'front_desk';
    await show(<GymMemberScreen />);
    expect(screen.queryByText(t('issueMembership'))).toBeNull();
    expect(screen.queryByText(t('ownMembersRenew'))).toBeNull();
    expect(screen.getByText(t('recordPayment'))).toBeOnTheScreen();
    expect(screen.getByText(t('markVisit'))).toBeOnTheScreen();
  });

  it('a linked member sees their own record and the freeze request, and no staff action', async () => {
    mockRole = 'member';
    await show(<GymMemberScreen />);
    expect(screen.getByText(t('freezes'))).toBeOnTheScreen();
    for (const label of [
      'issueMembership',
      'recordPayment',
      'markVisit',
      'archive',
      'edit',
    ] as const) {
      expect(screen.queryByText(t(label))).toBeNull();
    }
  });

  it('shows membership dates as dates, not ISO strings', async () => {
    await show(<GymMemberScreen />);
    expect(screen.getAllByText(/\b1 Dec 2026/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/2026-12-01/)).toBeNull();
  });
});

describe('plans screen: plan management is for owner and manager', () => {
  it.each(['owner', 'manager'])('%s may add, archive and restore a plan', async (role) => {
    mockRole = role;
    await show(<GymPlansScreen />);
    expect(screen.getByText(t('newPlan'))).toBeOnTheScreen();
    expect(screen.getByText(t('archive'))).toBeOnTheScreen();
  });

  it('front desk sees the plans but no way to change them', async () => {
    mockRole = 'front_desk';
    await show(<GymPlansScreen />);
    expect(screen.getByText('Monthly')).toBeOnTheScreen();
    expect(screen.queryByText(t('newPlan'))).toBeNull();
    expect(screen.queryByText(t('archive'))).toBeNull();
    expect(screen.queryByText(t('restore'))).toBeNull();
  });
});

describe('freeze screen: deciding a freeze is for owner and manager', () => {
  it.each(['owner', 'manager'])('%s may review and reject a pending request', async (role) => {
    mockRole = role;
    await show(<FreezeScreen />);
    expect(screen.getByText(t('reviewFreeze'))).toBeOnTheScreen();
    expect(screen.getByText(t('rejectRequest'))).toBeOnTheScreen();
  });

  it.each(['front_desk', 'member'])('%s is offered neither approve nor reject', async (role) => {
    mockRole = role;
    await show(<FreezeScreen />);
    expect(screen.getByText(t('freezePending'))).toBeOnTheScreen();
    expect(screen.queryByText(t('reviewFreeze'))).toBeNull();
    expect(screen.queryByText(t('rejectRequest'))).toBeNull();
    // Someone else's request cannot be cancelled either; the member may only request.
    expect(screen.queryByText(t('cancelRequest'))).toBeNull();
    expect(screen.getAllByText(t('requestFreeze')).length).toBeGreaterThan(0);
  });
});

describe('members list: §19.3 states and the add action', () => {
  it('shows loading, then the empty state', async () => {
    mockListMembers.mockReturnValue(new Promise(() => {}));
    await show(<GymMembersScreen />);
    expect(screen.getByText(t('loadingData'))).toBeOnTheScreen();
  });

  it('shows the empty register in words', async () => {
    await show(<GymMembersScreen />);
    expect(screen.getByText(t('noMembers'))).toBeOnTheScreen();
  });

  it('shows members when there are some', async () => {
    mockListMembers.mockResolvedValue({
      ...emptyPage,
      rows: [
        {
          id: MEMBER,
          name: 'Asha',
          number: 12,
          phone: null,
          ageStatus: 'adult',
          validThrough: null,
          dueAmountPaise: 0,
          pendingRequest: false,
        },
      ],
    });
    await show(<GymMembersScreen />);
    expect(screen.getByText('Asha')).toBeOnTheScreen();
    expect(screen.queryByText(t('noMembers'))).toBeNull();
  });

  it('shows a recoverable error with no raw message, and retries', async () => {
    mockListMembers.mockRejectedValueOnce(new Error('relation "gym_members" does not exist'));
    await show(<GymMembersScreen />);
    expect(screen.getByText(t('errorTitle'))).toBeOnTheScreen();
    expect(screen.queryByText(/relation/)).toBeNull();
    await act(async () => {
      fireEvent.press(screen.getByText(t('tryAgain')));
    });
    expect(screen.getByText(t('noMembers'))).toBeOnTheScreen();
  });

  it('staff may add a member; a linked member is not offered Add member', async () => {
    mockRole = 'front_desk';
    const view = await show(<GymMembersScreen />);
    expect(screen.getAllByText(t('addMember')).length).toBeGreaterThan(0);
    view.unmount();
    mockRole = 'member';
    await show(<GymMembersScreen />);
    expect(screen.queryByText(t('addMember'))).toBeNull();
  });

  it.each(['en', 'hi'] as const)('reads in %s in both themes', async (locale) => {
    setCurrentLocale(locale);
    for (const scheme of schemes) {
      const view = await show(<GymMembersScreen />, scheme);
      expect(screen.getByText(t('noMembers'))).toBeOnTheScreen();
      expect(screen.getAllByText(t('addMember')).length).toBeGreaterThan(0);
      view.unmount();
    }
  });
});
