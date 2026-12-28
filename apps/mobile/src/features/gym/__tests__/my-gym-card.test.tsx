import { act, fireEvent, screen } from '@testing-library/react-native';
import { formatMoney, setCurrentLocale, t, tf } from '@/lib/i18n';
import { renderKit, schemes } from '@/ui/__tests__/kit-harness';
import type { ShellValue } from '@/shell/ShellProvider';
import { GymCardScreen } from '../GymCardScreen';

// N-01, N-04 and N-10 for a linked member (G18.app): the card reads my_gym_card_v1 only; money, receipts, freezes and visits are
// the member's own; the check-in starts here (G19.app), there is no trainer, body-sharing or diet control, and no staff-only text.
import { dismissCheckin, resendCheckin } from '@/data/gym-checkin-outbox';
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

jest.mock('@/data/gym-checkin-outbox', () => ({
  ...jest.requireActual('@/data/gym-checkin-outbox'),
  resendCheckin: jest.fn(async () => undefined),
  dismissCheckin: jest.fn(async () => undefined),
}));
// G19.app: the card keeps its copy and lists check-ins in the member's own store.
jest.mock('@/data/MemberProvider', () => {
  const store = {
    profile: { id: '00000000-0000-4000-8000-0000000000aa' },
    snapshot: { drafts: {} },
    getSnapshot() {
      return store.snapshot;
    },
    subscribe: () => () => undefined,
    saveDraft: async () => undefined,
    mutateDraft: async () => undefined,
  };
  return {
    useMember: () => ({
      store,
      profile: {
        id: '00000000-0000-4000-8000-0000000000aa',
        locale: 'en',
        timezone: 'Asia/Kolkata',
      },
    }),
  };
});

const GYM = '11111111-1111-4111-8111-111111111111';
const MEMBER = '33333333-3333-4333-8333-333333333333';
const mockPush = jest.fn();
const mockReplace = jest.fn();
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    useRouter: () => ({
      push: mockPush,
      replace: mockReplace,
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

const at = '2026-12-20T20:50:50.996+00:00';
const card = (over: Record<string, unknown> = {}) => ({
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
  memberships: [
    {
      id: 'ms-1',
      starts_on: '2020-01-01',
      ends_on: '2999-01-01',
      cancelled_on: null,
      snapshot: { name: 'One month' },
    },
  ],
  charges: [],
  adjustments: [],
  payments: [],
  receipts: [
    {
      id: 'rc-1',
      kind: 'payment',
      number: 'IRON/2026/RC/000001',
      issued_at: at,
      snapshot: { amountPaise: 120000 },
    },
  ],
  principal: [],
  allocations: [],
  visits: [{ id: 'v-1', local_date: '2026-12-21', verification: 'staff_verified' }],
  freezes: [{ id: 'f-1', status: 'pending', starts_on: '2026-12-22', ends_on: '2026-12-24' }],
  balance: { due: 25000, credit: 0, net: 25000, charges: 0, allocated: 0, principal: 0 },
  ...over,
});

const ready = <T,>(value: T) => ({ status: 'ready', value }) as const;
function shell(over: Partial<ShellValue> = {}): ShellValue {
  return {
    userId: 'user-1',
    gyms: ready({ roles: new Map(), linked: new Map([[GYM, MEMBER]]) }),
    consent: ready(new Set()),
    entitlements: { status: 'unavailable' },
    gymTab: 'linked',
    gymPilotEnabled: true,
    getCurrentGymId: () => null,
    setCurrentGymId: jest.fn(),
    refresh: jest.fn(),
    ...over,
  };
}
async function show(scheme: 'dark' | 'light' = 'dark', fontScale = 1) {
  const view = await renderKit(<GymCardScreen />, { scheme, fontScale });
  await act(async () => {});
  return view;
}

beforeEach(() => {
  setCurrentLocale('en');
  mockPush.mockReset();
  mockReplace.mockReset();
  mockRpc.mockReset();
  mockRpc.mockResolvedValue({ data: card(), error: null });
  mockShell = shell();
});

describe('the member’s gym card', () => {
  it('opens the member’s programme offers without reading them on the card', async () => {
    await show();
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: new RegExp(t('moCardTitle')) }));
    });
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/gym/[gymId]/offer',
      params: { gymId: GYM },
    });
    expect(mockRpc).toHaveBeenCalledTimes(1);
  });

  it('reads only my_gym_card_v1, for the gym in the route', async () => {
    await show();
    expect(mockRpc).toHaveBeenCalledTimes(1);
    expect(mockRpc).toHaveBeenCalledWith('my_gym_card_v1', { p_gym: GYM });
  });

  it('shows the gym, the member number, the standing and what is due', async () => {
    await show();
    expect(screen.getAllByText('Iron Works').length).toBeGreaterThan(0);
    expect(screen.getByText(tf('cardMemberLine', { number: 30 }))).toBeOnTheScreen();
    expect(screen.getByText(/Active until/)).toBeOnTheScreen();
    expect(screen.getByText(formatMoney(25000, { wholeUnits: true }))).toBeOnTheScreen();
  });

  it('says nothing is due when nothing is, and that there is no membership when there is none', async () => {
    mockRpc.mockResolvedValue({
      data: card({ memberships: [], balance: { due: 0, credit: 0 } }),
      error: null,
    });
    await show();
    expect(screen.getByText(t('cardNothingDue'))).toBeOnTheScreen();
    expect(screen.getByText(t('cardNoMembership'))).toBeOnTheScreen();
  });

  it('lists receipts (N-04) and opens one on the shared receipt screen', async () => {
    await show();
    fireEvent.press(screen.getByText(/IRON\/2026\/RC\/000001/));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/gym/[gymId]/receipt',
      params: { gymId: GYM, memberId: MEMBER, receiptId: 'rc-1' },
    });
  });

  it('lists freezes with their state (N-10) and opens the freeze screen', async () => {
    await show();
    expect(screen.getByText(t('freezePending'), { exact: false })).toBeOnTheScreen();
    fireEvent.press(screen.getByText(t('requestFreeze')));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/gym/[gymId]/freezes',
      params: { gymId: GYM, memberId: MEMBER },
    });
  });

  it('opens Gym permissions (N-05)', async () => {
    await show();
    fireEvent.press(screen.getByText(t('cardPermissions')));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/gym/[gymId]/permissions',
      params: { gymId: GYM },
    });
  });

  it('has no staff action, no trainer, body-sharing or diet control', async () => {
    await show();
    const all = JSON.stringify(screen.toJSON());
    expect(screen.queryAllByRole('switch')).toHaveLength(0);
    for (const label of [
      'recordPayment',
      'issueMembership',
      'markVisit',
      'edit',
      'archive',
    ] as const)
      expect(screen.queryByText(t(label))).toBeNull();
    expect(all).not.toMatch(/trainer|coach|diet|share (my|your)/i);
  });

  it('shows the visits it holds, and says so when there are none', async () => {
    await show();
    expect(screen.queryByText(t('noVisitsYet'))).toBeNull();
    expect(screen.queryByText(/verified/i)).toBeNull();
    mockRpc.mockResolvedValue({ data: card({ visits: [] }), error: null });
    await show();
    expect(screen.getByText(t('noVisitsYet'))).toBeOnTheScreen();
  });

  it('a gym the account is not linked to is not found, and nothing is asked of the server', async () => {
    mockShell = shell({ gyms: ready({ roles: new Map(), linked: new Map() }) });
    await show();
    expect(mockRpc).not.toHaveBeenCalled();
    expect(screen.getByText(t('notFound'))).toBeOnTheScreen();
  });

  it('waits while access loads, and fails closed when it cannot be read', async () => {
    mockShell = shell({ gyms: { status: 'loading' } });
    await show();
    expect(screen.getByText(t('loadingData'))).toBeOnTheScreen();
    expect(mockRpc).not.toHaveBeenCalled();
    mockShell = shell({ gyms: { status: 'unavailable' } });
    await show();
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('a failed read is a recoverable error with a support reference, never a stack trace', async () => {
    mockRpc.mockResolvedValueOnce({
      data: null,
      error: { message: 'secret internals', code: 'XX000' },
      status: 500,
    });
    await show();
    expect(screen.getByText(t('errorTitle'))).toBeOnTheScreen();
    expect(screen.queryByText(/secret internals/)).toBeNull();
    fireEvent.press(screen.getByText(t('tryAgain')));
    await act(async () => {});
    expect(screen.getAllByText('Iron Works').length).toBeGreaterThan(0);
  });

  it('a card the contract refuses (an unknown member field) is an error, not a card', async () => {
    const c = card();
    mockRpc.mockResolvedValue({
      data: { ...c, member: { ...c.member, notes: 'STAFF-ONLY-SENTINEL' } },
      error: null,
    });
    await show();
    expect(screen.getByText(t('errorTitle'))).toBeOnTheScreen();
    expect(JSON.stringify(screen.toJSON())).not.toContain('STAFF-ONLY-SENTINEL');
  });

  it.each(schemes)('renders in %s at 200% text', async (scheme) => {
    await show(scheme, 2);
    expect(screen.getByText(t('cardPermissions'))).toBeOnTheScreen();
  });
});

describe('the card’s way to challenges and referrals (G22.app)', () => {
  it.each([
    ['chlCardRow', '/gym/[gymId]/challenge'],
    ['chlReferRow', '/gym/[gymId]/refer'],
  ] as const)('opens %s without reading anything more', async (key, pathname) => {
    await show();
    fireEvent.press(screen.getByText(t(key)));
    expect(mockPush).toHaveBeenCalledWith({ pathname, params: { gymId: GYM } });
    expect(mockRpc.mock.calls.map(([name]) => name)).toEqual(['my_gym_card_v1']);
  });
});

describe('a check-in refused earlier, found again on the card', () => {
  const ENTRY = '44444444-4444-4444-8444-444444444444';
  const stored = (over: Record<string, unknown> = {}) => ({
    id: ENTRY,
    visitId: '55555555-5555-4555-8555-555555555555',
    gymId: GYM,
    ownerId: '00000000-0000-4000-8000-0000000000aa',
    occurredAt: '2026-12-20T05:00:00.000Z',
    locationBand: 'unknown',
    createdAt: '2026-12-20T05:00:00.000Z',
    status: 'needs_attention',
    hint: 'other',
    result: null,
    ...over,
  });
  const member = () =>
    jest
      .requireMock<{
        useMember: () => { store: { snapshot: { drafts: object } } };
      }>('@/data/MemberProvider')
      .useMember();
  const keep = (entry: Record<string, unknown>) => {
    member().store.snapshot = { drafts: { 'gym-checkin:v1': [entry] } };
  };
  afterEach(() => {
    member().store.snapshot = { drafts: {} };
  });

  it('can be sent again or removed, with its reason in words', async () => {
    keep(stored());
    await show();
    expect(screen.getByText(t('checkinHintOther'))).toBeOnTheScreen();
    await act(async () => {
      fireEvent.press(screen.getByText(t('visitSendAgain')));
    });
    expect(resendCheckin).toHaveBeenCalledWith(expect.anything(), ENTRY);
    await act(async () => {
      fireEvent.press(screen.getByText(t('checkinRemove')));
    });
    expect(dismissCheckin).toHaveBeenCalledWith(expect.anything(), ENTRY);
  });

  it('a named reason is said on the card', async () => {
    keep(stored({ hint: 'link_revoked' }));
    await show();
    expect(screen.getByText(t('checkinHintLinkRevoked'))).toBeOnTheScreen();
    expect(screen.getByText(new RegExp(` · ${t('visitStandingRefused')}$`))).toBeOnTheScreen();
  });

  it.each([
    ['a named reason', { hint: 'link_revoked' }],
    ['another account’s entry', { ownerId: MEMBER }],
  ])('offers only Remove for %s', async (_name, over) => {
    keep(stored(over));
    await show();
    expect(screen.getByText(t('checkinRemove'))).toBeOnTheScreen();
    expect(screen.queryByText(t('visitSendAgain'))).toBeNull();
  });

  it('a check-in still waiting has neither control', async () => {
    keep(stored({ status: 'pending', hint: undefined }));
    await show();
    expect(screen.getByText(t('cardWaitingTitle'))).toBeOnTheScreen();
    expect(screen.queryByText(t('checkinRemove'))).toBeNull();
    expect(screen.queryByText(t('visitSendAgain'))).toBeNull();
  });
});
