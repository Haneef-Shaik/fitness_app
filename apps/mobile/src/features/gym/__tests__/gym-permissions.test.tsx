import { act, fireEvent, screen } from '@testing-library/react-native';
import { setCurrentLocale, t, tf } from '@/lib/i18n';
import { renderKit, schemes } from '@/ui/__tests__/kit-harness';
import type { ShellValue } from '@/shell/ShellProvider';
import { GymPermissionsScreen } from '../GymPermissionsScreen';

// N-05 (G18.app): Gym permissions. It explains what the gym runs and what stays private, offers the one operational choice that
// exists (utility messages) and leaving the gym. There is no health-sharing, trainer, body or diet switch (PRD 16.1, GT03).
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
jest.mock('@/data/MemberProvider', () => {
  const store = {
    profile: { id: '00000000-0000-4000-8000-0000000000aa' },
    snapshot: {
      drafts: {
        'gym-card:v1:11111111-1111-4111-8111-111111111111': { kept: true },
        'gym-linked:v1': {
          userId: '00000000-0000-4000-8000-0000000000aa',
          savedAt: '2026-12-21T05:00:00.000Z',
          linked: [{ gymId: '11111111-1111-4111-8111-111111111111', memberId: 'm' }],
        },
      },
    },
    getSnapshot() {
      return store.snapshot;
    },
    subscribe: () => () => undefined,
    saveDraft: async () => undefined,
    mutateDraft: jest.fn(async () => undefined),
  };
  return { useMember: () => ({ store }) };
});

const GYM = '11111111-1111-4111-8111-111111111111';
const MEMBER = '33333333-3333-4333-8333-333333333333';
const mockReplace = jest.fn();
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    useRouter: () => ({
      push: jest.fn(),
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
const card = (utilityMessages = true) => ({
  gym: { id: GYM, code: 'IRON', name: 'Iron Works', timezone: 'Asia/Kolkata' },
  member: {
    id: MEMBER,
    gym_id: GYM,
    name: 'Asha Rao',
    number: 30,
    email: null,
    phone: null,
    age_status: 'adult',
    joined_on: '2026-11-21',
    notice_version: 'dev',
    linked_user_id: '44444444-4444-4444-8444-444444444444',
    archived: false,
    revision: 3,
    created_at: at,
    updated_at: at,
  },
  permissions: { noticeVersion: 'dev', utilityMessages, operationalLinkSince: at },
  memberships: [],
  charges: [],
  adjustments: [],
  payments: [],
  receipts: [],
  principal: [],
  allocations: [],
  visits: [],
  freezes: [],
  balance: { due: 0, credit: 0 },
});
const answers = (extra: Record<string, unknown> = {}) =>
  mockRpc.mockImplementation(async (name: string, args: Record<string, unknown>) => {
    if (name in extra) return extra[name];
    if (name === 'my_gym_card_v1') return { data: card(), error: null };
    if (name === 'gym_utility_set_v1')
      return { data: { gymId: GYM, utilityMessages: args.p_enabled }, error: null };
    if (name === 'gym_unlink_v1') return { data: { gymId: GYM, status: 'unlinked' }, error: null };
    throw new Error(`unexpected rpc ${name}`);
  });

const ready = <T,>(value: T) => ({ status: 'ready', value }) as const;
const refresh = jest.fn();
const shell = (over: Partial<ShellValue> = {}): ShellValue => ({
  userId: 'user-1',
  gyms: ready({ roles: new Map(), linked: new Map([[GYM, MEMBER]]) }),
  consent: ready(new Set()),
  entitlements: { status: 'unavailable' },
  gymTab: 'linked',
  gymPilotEnabled: true,
  getCurrentGymId: () => null,
  setCurrentGymId: jest.fn(),
  refresh,
  ...over,
});
async function show(scheme: 'dark' | 'light' = 'dark', fontScale = 1) {
  const view = await renderKit(<GymPermissionsScreen />, { scheme, fontScale });
  await act(async () => {});
  return view;
}
const press = async (label: string) => {
  fireEvent.press(screen.getByText(label));
  await act(async () => {});
};

beforeEach(() => {
  setCurrentLocale('en');
  mockRpc.mockReset();
  mockReplace.mockReset();
  refresh.mockReset();
  answers();
  mockShell = shell();
});

describe('N-05: operational ownership and the private boundary', () => {
  it('says the gym owns its records and that the member’s own data stays private, naming the gym', async () => {
    await show();
    expect(screen.getByText(t('permTitle'))).toBeOnTheScreen();
    expect(screen.getByText(tf('permGymBody', { gym: 'Iron Works' }))).toBeOnTheScreen();
    expect(screen.getByText(tf('permPrivateBody', { gym: 'Iron Works' }))).toBeOnTheScreen();
    expect(screen.getByText(tf('permSince', { date: '21 Dec 2026' }))).toBeOnTheScreen();
  });

  it('says the same in Hindi: the gym keeps its records, the private data stays private, and the gym is named', async () => {
    const english = tf('permPrivateBody', { gym: 'Iron Works' });
    setCurrentLocale('hi');
    await show();
    const hindi = tf('permPrivateBody', { gym: 'Iron Works' });
    expect(hindi).not.toBe(english);
    expect(hindi).toMatch(/[\u0900-\u097F]/);
    expect(hindi).toContain('Iron Works');
    expect(screen.getByText(hindi)).toBeOnTheScreen();
    expect(screen.getByText(tf('permGymBody', { gym: 'Iron Works' }))).toBeOnTheScreen();
    expect(screen.getByText(t('permPrivateTitle'))).toBeOnTheScreen();
    expect(t('permPrivateTitle')).toMatch(/[\u0900-\u097F]/);
  });

  it.each(schemes)('reads in %s at 200% text', async (scheme) => {
    await show(scheme, 2);
    expect(screen.getByText(tf('permPrivateBody', { gym: 'Iron Works' }))).toBeOnTheScreen();
  });
});

describe('the one operational choice: gym messages', () => {
  it('is the only switch on the screen, and it shows what the server holds', async () => {
    await show();
    const switches = screen.getAllByRole('switch');
    expect(switches).toHaveLength(1);
    expect(switches[0]).toHaveProp(
      'accessibilityState',
      expect.objectContaining({ checked: true }),
    );
  });

  it('turning it off sends the choice for this gym and shows what comes back', async () => {
    await show();
    await act(async () => {
      fireEvent.press(screen.getByRole('switch'));
    });
    expect(mockRpc).toHaveBeenCalledWith('gym_utility_set_v1', { p_gym: GYM, p_enabled: false });
    expect(screen.getByRole('switch')).toHaveProp(
      'accessibilityState',
      expect.objectContaining({ checked: false }),
    );
  });

  it('a failure leaves the switch where it was and says so', async () => {
    answers({ gym_utility_set_v1: { data: null, error: { message: 'down' }, status: 500 } });
    await show();
    await act(async () => {
      fireEvent.press(screen.getByRole('switch'));
    });
    expect(screen.getByRole('switch')).toHaveProp(
      'accessibilityState',
      expect.objectContaining({ checked: true }),
    );
    expect(screen.getByText(t('gymLinkErrGeneral'))).toBeOnTheScreen();
  });
});

describe('leaving the gym', () => {
  it('asks first, and cancelling changes nothing', async () => {
    await show();
    await press(tf('permLeave', { gym: 'Iron Works' }));
    expect(screen.getByText(tf('permLeaveConfirmTitle', { gym: 'Iron Works' }))).toBeOnTheScreen();
    await press(t('permStay'));
    expect(mockRpc).not.toHaveBeenCalledWith('gym_unlink_v1', expect.anything());
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('confirming ends the link, refreshes access and returns to the personal app', async () => {
    await show();
    await press(tf('permLeave', { gym: 'Iron Works' }));
    await press(t('permLeaveConfirm'));
    expect(mockRpc).toHaveBeenCalledWith('gym_unlink_v1', { p_gym: GYM });
    expect(refresh).toHaveBeenCalled();
    expect(mockReplace).toHaveBeenCalledWith('/today');
  });

  it('leaving removes the copy of the card kept on this phone, and a refused unlink keeps it', async () => {
    const { useMember } = jest.requireMock('@/data/MemberProvider');
    const kept = useMember().store.mutateDraft as jest.Mock;
    kept.mockClear();
    answers({ gym_unlink_v1: { data: null, error: { message: 'no' }, status: 500 } });
    await show();
    await press(tf('permLeave', { gym: 'Iron Works' }));
    await press(t('permLeaveConfirm'));
    expect(kept).not.toHaveBeenCalled();
    answers({});
    await show();
    await press(tf('permLeave', { gym: 'Iron Works' }));
    await press(t('permLeaveConfirm'));
    expect(kept).toHaveBeenCalledWith(`gym-card:v1:${GYM}`, expect.any(Function));
  });

  it('a refused unlink keeps the member linked, on this screen, with the reason in words', async () => {
    answers({ gym_unlink_v1: { data: null, error: { message: 'no' }, status: 500 } });
    await show();
    await press(tf('permLeave', { gym: 'Iron Works' }));
    await press(t('permLeaveConfirm'));
    expect(refresh).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
    expect(screen.getByText(t('gymLinkErrGeneral'))).toBeOnTheScreen();
  });
});

describe('no trainer, body-sharing, diet or health control (GT03 removed)', () => {
  it('has one switch, no consent or share control, and no such words as a control', async () => {
    await show();
    expect(screen.getAllByRole('switch')).toHaveLength(1);
    const labels = JSON.stringify(screen.toJSON());
    expect(labels).not.toMatch(/trainer|coach|diet|nutrition plan|share (my|your)|health sharing/i);
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
  });

  it('a gym the account is not linked to is not found', async () => {
    mockShell = shell({ gyms: ready({ roles: new Map(), linked: new Map() }) });
    await show();
    expect(mockRpc).not.toHaveBeenCalled();
    expect(screen.getByText(t('notFound'))).toBeOnTheScreen();
  });
});

describe('the links kept on this phone (G19.app)', () => {
  it('with no live gym answer, a kept link opens the screen: it asks for the card, not Not found', async () => {
    mockShell = shell({ gyms: { status: 'unavailable' }, cachedLinked: new Map([[GYM, MEMBER]]) });
    await show();
    expect(mockRpc).toHaveBeenCalledWith('my_gym_card_v1', expect.anything());
  });

  it('leaving the gym forgets the kept link', async () => {
    const { useMember } =
      jest.requireMock<typeof import('@/data/MemberProvider')>('@/data/MemberProvider');
    const dropped = jest.mocked(useMember().store.mutateDraft);
    dropped.mockClear();
    await show();
    await press(tf('permLeave', { gym: 'Iron Works' }));
    await press(t('permLeaveConfirm'));
    expect(dropped).toHaveBeenCalledWith('gym-linked:v1', expect.any(Function));
  });
});

describe('a card read on this screen that says the account is not linked (G19.app)', () => {
  it.each(['PT404', '42501'])('%s forgets the kept link and card', async (code) => {
    const { useMember } =
      jest.requireMock<typeof import('@/data/MemberProvider')>('@/data/MemberProvider');
    const changed = jest.mocked(useMember().store.mutateDraft);
    changed.mockClear();
    answers({ my_gym_card_v1: { data: null, error: { message: 'no', code } } });
    await show();
    const keys = changed.mock.calls.map(([key]) => key);
    expect(keys).toContain('gym-linked:v1');
    expect(keys).toContain('gym-card:v1:11111111-1111-4111-8111-111111111111');
  });
});
