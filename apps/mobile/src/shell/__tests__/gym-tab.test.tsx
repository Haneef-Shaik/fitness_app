import { fireEvent, screen } from '@testing-library/react-native';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { t } from '@/lib/i18n';
import { GymTabScreen, GymTabView, firstLinkedGym } from '../GymTabScreen';
import { gymTabState } from '../ShellProvider';
import type { GymAccess, Source } from '../deep-link';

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
const mockPush = jest.fn();
const mockRouter = { push: (...args: unknown[]) => mockPush(...args) };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
let mockShell: {
  gyms: Source<GymAccess>;
  cachedLinked?: ReadonlyMap<string, string> | null;
  refresh: () => void;
};
jest.mock('../ShellProvider', () => ({
  ...jest.requireActual<typeof import('../ShellProvider')>('../ShellProvider'),
  useShell: () => mockShell,
}));
jest.mock('@/data/MemberProvider', () => ({ useMember: () => ({ profile: { id: 'u' } }) }));
jest.mock('@/features/gym/GymCardScreen', () => {
  const { Text: Label } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    GymCard: ({ gymId }: { gymId: string }) => <Label testID="gym-card">{gymId}</Label>,
  };
});
jest.mock('../access', () => ({
  loadGymAccess: jest.fn(),
  loadAcceptedConsent: jest.fn(),
}));

const none: GymAccess = { roles: new Map(), linked: new Map() };
const linked = (...ids: string[]): GymAccess => ({
  roles: new Map(),
  linked: new Map(ids.map((id, i) => [id, `m${i}`])),
});

describe('GymTabView', () => {
  it('shows Join gym, in words and with an icon, to an unlinked member, not an empty gym card', async () => {
    await renderKit(
      <GymTabView
        gyms={{ status: 'ready', value: none }}
        onRetry={jest.fn()}
        onOpenCard={jest.fn()}
        onJoin={jest.fn()}
      />,
    );
    expect(screen.getByRole('header', { name: t('joinGym') })).toBeOnTheScreen();
    expect(screen.getByText(t('joinGymBody'))).toBeOnTheScreen();
  });

  it('G18.app: the one control on Join gym enters an invite code, and it does what it says', async () => {
    const onJoin = jest.fn();
    await renderKit(
      <GymTabView
        gyms={{ status: 'ready', value: none }}
        onRetry={jest.fn()}
        onOpenCard={jest.fn()}
        onJoin={onJoin}
      />,
    );
    expect(screen.getAllByRole('button')).toHaveLength(1);
    fireEvent.press(screen.getByRole('button', { name: t('joinEnterCode') }));
    expect(onJoin).toHaveBeenCalledTimes(1);
  });

  it('opens the gym card for a linked member', async () => {
    const onOpenCard = jest.fn();
    await renderKit(
      <GymTabView
        gyms={{ status: 'ready', value: linked('gym-b', 'gym-a') }}
        onRetry={jest.fn()}
        onOpenCard={onOpenCard}
        onJoin={jest.fn()}
      />,
    );
    fireEvent.press(screen.getByRole('button', { name: t('gymOpenCard') }));
    expect(onOpenCard).toHaveBeenCalledWith('gym-a');
  });

  it('offers a retry when memberships cannot be read', async () => {
    const onRetry = jest.fn();
    await renderKit(
      <GymTabView
        gyms={{ status: 'unavailable' }}
        onRetry={onRetry}
        onOpenCard={jest.fn()}
        onJoin={jest.fn()}
      />,
    );
    fireEvent.press(screen.getByRole('button', { name: t('retry') }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('shows a loading state while memberships load', async () => {
    await renderKit(
      <GymTabView
        gyms={{ status: 'loading' }}
        onRetry={jest.fn()}
        onOpenCard={jest.fn()}
        onJoin={jest.fn()}
      />,
    );
    expect(screen.getByText(t('loadingData'))).toBeOnTheScreen();
  });
});

describe('a staff account on the Gym tab', () => {
  const staff: GymAccess = { roles: new Map([['gym-s', 'owner']]), linked: new Map() };

  it('is offered its gym workspace, never told to join', async () => {
    const onOpenWorkspace = jest.fn();
    await renderKit(
      <GymTabView
        gyms={{ status: 'ready', value: staff }}
        onRetry={jest.fn()}
        onOpenCard={jest.fn()}
        onOpenWorkspace={onOpenWorkspace}
        onJoin={jest.fn()}
      />,
    );
    expect(screen.queryByText(t('joinGym'))).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: t('gymOpenWorkspace') }));
    expect(onOpenWorkspace).toHaveBeenCalledWith('gym-s');
  });

  it('pushes the gym’s Today from the screen', async () => {
    mockPush.mockReset();
    mockShell = { gyms: { status: 'ready', value: staff }, refresh: jest.fn() };
    await renderKit(<GymTabScreen />);
    fireEvent.press(screen.getByRole('button', { name: t('gymOpenWorkspace') }));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/gym/[gymId]/today',
      params: { gymId: 'gym-s' },
    });
  });

  it('labels the tab Gym, not Join gym', () => {
    expect(gymTabState(true, { status: 'ready', value: staff })).toBe('linked');
  });

  it('who is also a member gets the card first and the workspace beside it', async () => {
    await renderKit(
      <GymTabView
        gyms={{ status: 'ready', value: { ...staff, linked: new Map([['gym-a', 'm']]) } }}
        onRetry={jest.fn()}
        onOpenCard={jest.fn()}
        onOpenWorkspace={jest.fn()}
        onJoin={jest.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: t('gymOpenCard') })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: t('gymOpenWorkspace') })).toBeOnTheScreen();
  });
});

describe('GymTabScreen', () => {
  it('shows a member their card at once, with nothing to open first', async () => {
    mockShell = { gyms: { status: 'ready', value: linked('gym-b', 'gym-a') }, refresh: jest.fn() };
    await renderKit(<GymTabScreen />);
    expect(screen.getByTestId('gym-card')).toHaveTextContent('gym-a');
    expect(screen.queryByRole('button', { name: t('gymOpenCard') })).toBeNull();
  });

  it.each(['loading', 'unavailable'] as const)(
    'shows the card from the link kept on this phone while the access is %s',
    async (status) => {
      mockShell = {
        gyms: { status },
        cachedLinked: new Map([['gym-k', 'm']]),
        refresh: jest.fn(),
      };
      await renderKit(<GymTabScreen />);
      expect(screen.getByTestId('gym-card')).toHaveTextContent('gym-k');
    },
  );

  it('a live answer without the link wins over the one kept on this phone', async () => {
    mockShell = {
      gyms: { status: 'ready', value: none },
      cachedLinked: new Map([['gym-k', 'm']]),
      refresh: jest.fn(),
    };
    await renderKit(<GymTabScreen />);
    expect(screen.queryByTestId('gym-card')).toBeNull();
    expect(screen.getByRole('button', { name: t('joinEnterCode') })).toBeOnTheScreen();
  });

  it('staff who are also members choose, and the card opens with the gym id as a route param', async () => {
    mockShell = {
      gyms: {
        status: 'ready',
        value: { roles: new Map([['gym-s', 'owner']]), linked: new Map([['gym-a', 'm']]) },
      },
      refresh: jest.fn(),
    };
    await renderKit(<GymTabScreen />);
    expect(screen.queryByTestId('gym-card')).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: t('gymOpenCard') }));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/gym/[gymId]/card',
      params: { gymId: 'gym-a' },
    });
  });

  it('G18.app: Join gym opens the join screen', async () => {
    mockShell = { gyms: { status: 'ready', value: none }, refresh: jest.fn() };
    await renderKit(<GymTabScreen />);
    fireEvent.press(screen.getByRole('button', { name: t('joinEnterCode') }));
    expect(mockPush).toHaveBeenCalledWith('/gym-join');
  });

  it('retries by refreshing the shell', async () => {
    const refresh = jest.fn();
    mockShell = { gyms: { status: 'unavailable' }, refresh };
    await renderKit(<GymTabScreen />);
    fireEvent.press(screen.getByRole('button', { name: t('retry') }));
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

describe('firstLinkedGym', () => {
  it('is null with no link and the lowest id otherwise', () => {
    expect(firstLinkedGym(none)).toBeNull();
    expect(firstLinkedGym(linked('b', 'a'))).toBe('a');
  });
});

describe('gymTabState (PRD 19.1, DEC-01)', () => {
  const ready = (value: GymAccess) => ({ status: 'ready', value }) as const;
  it('is hidden whatever the member’s links when the pilot is off', () => {
    expect(gymTabState(false, ready(linked('a')))).toBe('hidden');
    expect(gymTabState(false, ready(none))).toBe('hidden');
    expect(gymTabState(false, { status: 'loading' })).toBe('hidden');
  });

  it('is Join gym for an unlinked member and the gym for a linked one once the pilot is on', () => {
    expect(gymTabState(true, ready(none))).toBe('unlinked');
    expect(gymTabState(true, ready(linked('a')))).toBe('linked');
  });

  it('shows the plain Gym tab while links are unknown, so a linked member is never told to join', () => {
    expect(gymTabState(true, { status: 'loading' })).toBe('linked');
    expect(gymTabState(true, { status: 'unavailable' })).toBe('linked');
  });
});

// G19.app: offline, a member linked on this phone still has a way to their card.
describe('GymTabScreen with no live gym answer', () => {
  it('unreadable with nothing kept still offers the retry, not a card', async () => {
    mockShell = { gyms: { status: 'unavailable' }, cachedLinked: null, refresh: jest.fn() };
    await renderKit(<GymTabScreen />);
    expect(screen.getByRole('button', { name: t('retry') })).toBeOnTheScreen();
  });
});
