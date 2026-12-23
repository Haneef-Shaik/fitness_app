import { act, fireEvent, screen } from '@testing-library/react-native';
import { renderKit, schemes } from '@/ui/__tests__/kit-harness';
import { setCurrentLocale, t } from '@/lib/i18n';
import type { ShellValue } from '@/shell/ShellProvider';
import { GymCardScreen } from '../GymCardScreen';
import { parseWorkspaces } from '../workspaces';
import { WorkspaceScreen } from '../WorkspaceScreen';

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
const OTHER = '22222222-2222-4222-8222-222222222222';
const MEMBER = '33333333-3333-4333-8333-333333333333';

const mockPush = jest.fn();
const mockReplace = jest.fn();
let mockGymParam = GYM;
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    useRouter: () => ({
      push: mockPush,
      replace: mockReplace,
      back: jest.fn(),
      canGoBack: () => true,
    }),
    useLocalSearchParams: () => ({ gymId: mockGymParam }),
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
    Redirect: ({ href }: { href: unknown }) => {
      const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
      return <Text testID="redirect">{JSON.stringify(href)}</Text>;
    },
  };
});

let mockShell: ShellValue;
jest.mock('@/shell/ShellProvider', () => ({ useShell: () => mockShell }));
const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({ requireBackend: () => ({ rpc: mockRpc }) }));

const ready = <T,>(value: T) => ({ status: 'ready', value }) as const;
let currentGym: string | null = null;
function shell(overrides: Partial<ShellValue> = {}): ShellValue {
  return {
    userId: 'user-1',
    gyms: ready({ roles: new Map(), linked: new Map() }),
    consent: ready(new Set()),
    entitlements: { status: 'unavailable' },
    gymTab: 'linked',
    gymPilotEnabled: true,
    getCurrentGymId: () => currentGym,
    setCurrentGymId: (id) => {
      currentGym = id;
    },
    refresh: jest.fn(),
    ...overrides,
  };
}
const entry = (
  gymId: string,
  name: string,
  role: string | null,
  linkedMemberId: string | null,
) => ({
  gymId,
  name,
  code: name.slice(0, 3).toUpperCase(),
  timezone: 'Asia/Kolkata',
  role,
  linkedMemberId,
});

async function show(element: React.ReactElement, scheme: 'dark' | 'light' = 'dark') {
  const view = await renderKit(element, { scheme });
  await act(async () => {});
  return view;
}

beforeEach(() => {
  setCurrentLocale('en');
  currentGym = null;
  mockGymParam = GYM;
  mockShell = shell();
  mockRpc.mockResolvedValue({ data: [], error: null });
});

describe('parseWorkspaces: only active authorised gyms', () => {
  it('keeps staff gyms, member gyms and both, with the id lower-cased', () => {
    const list = parseWorkspaces([
      entry(GYM.toUpperCase(), 'Iron Works', 'owner', null),
      entry(OTHER, 'City Gym', null, MEMBER),
      entry('44444444-4444-4444-8444-444444444444', 'Both', 'front_desk', MEMBER),
    ]);
    expect(list.map((w) => [w.gymId, w.role, w.linkedMemberId])).toEqual([
      [GYM, 'owner', null],
      [OTHER, null, MEMBER],
      ['44444444-4444-4444-8444-444444444444', 'front_desk', MEMBER],
    ]);
  });

  it.each(['trainer', 'coach', '', 'OWNER'])(
    'leaves out a gym whose only role is %p and that holds no link',
    (role) => {
      expect(parseWorkspaces([entry(GYM, 'Iron Works', role, null)])).toEqual([]);
    },
  );

  it('leaves out a malformed entry and one with neither a role nor a link', () => {
    expect(
      parseWorkspaces([{ gymId: 'nope' }, null, 'x', entry(GYM, 'Empty', null, null)]),
    ).toEqual([]);
  });

  it('refuses a response that is not a list', () => {
    expect(() => parseWorkspaces({ gyms: [] })).toThrow();
    expect(() => parseWorkspaces(null)).toThrow();
  });
});

describe('WorkspaceScreen (O-01b)', () => {
  it('lists Personal and each permitted gym with the role in plain words', async () => {
    mockRpc.mockResolvedValue({
      data: [entry(GYM, 'Iron Works', 'front_desk', null), entry(OTHER, 'City Gym', null, MEMBER)],
      error: null,
    });
    await show(<WorkspaceScreen />);
    expect(screen.getByText(t('personalWorkspace'))).toBeOnTheScreen();
    expect(screen.getByText('Iron Works')).toBeOnTheScreen();
    expect(screen.getByText(t('roleFrontDesk'))).toBeOnTheScreen();
    expect(screen.getByText('City Gym')).toBeOnTheScreen();
    expect(screen.getByText(t('roleMember'))).toBeOnTheScreen();
    expect(screen.queryByText(/front_desk/)).toBeNull();
  });

  it('opens a staff gym on its Today and a member-only gym on the gym card', async () => {
    mockRpc.mockResolvedValue({
      data: [entry(GYM, 'Iron Works', 'manager', null), entry(OTHER, 'City Gym', null, MEMBER)],
      error: null,
    });
    await show(<WorkspaceScreen />);
    fireEvent.press(screen.getByText('Iron Works'));
    expect(mockPush).toHaveBeenLastCalledWith({
      pathname: '/gym/[gymId]/today',
      params: { gymId: GYM },
    });
    fireEvent.press(screen.getByText('City Gym'));
    expect(mockPush).toHaveBeenLastCalledWith({
      pathname: '/gym/[gymId]/card',
      params: { gymId: OTHER },
    });
  });

  it('returns to the personal workspace from the Personal row', async () => {
    await show(<WorkspaceScreen />);
    fireEvent.press(screen.getByText(t('personalWorkspace')));
    expect(mockReplace).toHaveBeenCalledWith('/today');
  });

  it('marks the workspace the member is in', async () => {
    currentGym = GYM;
    mockRpc.mockResolvedValue({ data: [entry(GYM, 'Iron Works', 'owner', null)], error: null });
    await show(<WorkspaceScreen />);
    expect(screen.getAllByText(t('selected'))).toHaveLength(1);
  });

  it('a gym whose role is retired is not listed and cannot be opened', async () => {
    mockRpc.mockResolvedValue({
      data: [entry(GYM, 'Old Trainer Gym', 'trainer', null)],
      error: null,
    });
    await show(<WorkspaceScreen />);
    expect(screen.queryByText('Old Trainer Gym')).toBeNull();
    expect(screen.getByText(t('noGym'))).toBeOnTheScreen();
  });

  it('says there is no gym yet, and still offers Create gym', async () => {
    await show(<WorkspaceScreen />);
    expect(screen.getByText(t('noGym'))).toBeOnTheScreen();
    expect(screen.getByText(t('workspacesEmptyBody'))).toBeOnTheScreen();
    fireEvent.press(screen.getByText(t('createGym')));
    expect(mockPush).toHaveBeenCalledWith('/gym-new');
  });

  it('shows loading, then a recoverable error with no raw message, and retries', async () => {
    mockRpc.mockResolvedValueOnce({ data: null, error: new Error('relation "gyms" (PGRST205)') });
    await show(<WorkspaceScreen />);
    expect(screen.getByText(t('errorTitle'))).toBeOnTheScreen();
    expect(screen.queryByText(/PGRST205/)).toBeNull();
    // Personal stays reachable while the list fails.
    expect(screen.getByText(t('personalWorkspace'))).toBeOnTheScreen();
    mockRpc.mockResolvedValueOnce({ data: [entry(GYM, 'Iron Works', 'owner', null)], error: null });
    await act(async () => {
      fireEvent.press(screen.getByText(t('tryAgain')));
    });
    expect(screen.getByText('Iron Works')).toBeOnTheScreen();
  });

  it('shows a loading panel while the list is read', async () => {
    mockRpc.mockReturnValue(new Promise(() => {}));
    await show(<WorkspaceScreen />);
    expect(screen.getByText(t('loadingData'))).toBeOnTheScreen();
  });

  it.each(['en', 'hi'] as const)('is complete in %s, in both themes', async (locale) => {
    setCurrentLocale(locale);
    mockRpc.mockResolvedValue({ data: [entry(GYM, 'Iron Works', 'owner', MEMBER)], error: null });
    for (const scheme of schemes) {
      const view = await show(<WorkspaceScreen />, scheme);
      expect(screen.getByText(t('personalWorkspace'))).toBeOnTheScreen();
      expect(screen.getByText(`${t('roleOwner')} · ${t('roleMember')}`)).toBeOnTheScreen();
      expect(screen.getByText(t('createGym'))).toBeOnTheScreen();
      view.unmount();
    }
  });
});

describe('WorkspaceScreen: join with an invite code (G18.app)', () => {
  it('offers it with the pilot on, and it opens the join screen', async () => {
    await show(<WorkspaceScreen />);
    fireEvent.press(screen.getByText(t('joinFromSwitcher')));
    expect(mockPush).toHaveBeenCalledWith('/gym-join');
  });

  it('does not offer it when the pilot is off', async () => {
    mockShell = shell({ gymPilotEnabled: false });
    await show(<WorkspaceScreen />);
    expect(screen.queryByText(t('joinFromSwitcher'))).toBeNull();
  });
});

describe('GymCardScreen', () => {
  it('reads the member’s own card (G18.app: no longer the staff member screen), for the gym the shell links them to', async () => {
    mockShell = shell({ gyms: ready({ roles: new Map(), linked: new Map([[GYM, MEMBER]]) }) });
    await show(<GymCardScreen />);
    expect(screen.queryByTestId('redirect')).toBeNull();
    expect(mockRpc).toHaveBeenCalledWith('my_gym_card_v1', { p_gym: GYM });
  });

  it('shows not found, never another member’s card, for a gym the account is not linked to', async () => {
    mockShell = shell({ gyms: ready({ roles: new Map(), linked: new Map([[OTHER, MEMBER]]) }) });
    await show(<GymCardScreen />);
    expect(screen.getByText(t('notFound'))).toBeOnTheScreen();
    expect(screen.queryByTestId('redirect')).toBeNull();
    expect(mockRpc).not.toHaveBeenCalledWith('my_gym_card_v1', expect.anything());
  });

  it('waits while the account’s gyms load', async () => {
    mockShell = shell({ gyms: { status: 'loading' } });
    await show(<GymCardScreen />);
    expect(screen.getByText(t('loadingData'))).toBeOnTheScreen();
  });
});
