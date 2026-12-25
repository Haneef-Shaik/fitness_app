// Loaded first: the Reanimated fake and the motion module import each other, so the order matters.
import { fixedReducedMotionStore, ReducedMotionProvider } from '@/motion';
import { useEffect, useState } from 'react';
import { Text } from 'react-native';
import { Redirect, Stack } from 'expo-router';
import * as Linking from 'expo-linking';
import { act } from '@testing-library/react-native';
import { renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { ThemeProvider } from '@/theme';
import { createPreferenceStore } from '@/theme/preference-store';
import { shellScreenLayout } from '../ShellGate';
import { WorkspaceReady, WORKSPACE_WAIT_MS } from '../WorkspaceReady';
import StaffTabs from '@/app/gym/[gymId]/(tabs)/_layout';
import GymLayout from '@/app/gym/[gymId]/_layout';
import { gymTab, useGym } from '@/features/gym/GymProvider';
import type { ShellValue } from '../ShellProvider';

/**
 * MS-2 finding 1: a cold-start link into the staff workspace landed on member Today. The root layout shows a
 * loading view while fonts, the profile and the gym roles load, and the root `index` redirects to Today. The
 * link must still be what opens: the router resolves the workspace before any screen renders.
 */
jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);

const mockLoadGym = jest.fn();
jest.mock('expo-linking', () => ({
  ...jest.requireActual<typeof import('expo-linking')>('expo-linking'),
  getLinkingURL: jest.fn(() => null),
}));
const getLinkingURL = jest.mocked(Linking.getLinkingURL);
jest.mock('@/data/gym-api', () => ({ loadGym: (...args: unknown[]) => mockLoadGym(...args) }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'fixed-reference-id' }));

const GYM = '11111111-1111-4111-8111-111111111111';
const MEMBER = '33333333-3333-4333-8333-333333333333';

// A reactive stand-in for the provider: roles load after the first render, as they do on a cold start.
let mockShell: ShellValue;
const mockListeners = new Set<() => void>();
function setShell(next: ShellValue) {
  mockShell = next;
  mockListeners.forEach((listener) => listener());
}
jest.mock('../ShellProvider', () => {
  const { useSyncExternalStore: subscribeToShell } =
    jest.requireActual<typeof import('react')>('react');
  return {
    useShell: () =>
      subscribeToShell(
        (listener) => {
          mockListeners.add(listener);
          return () => mockListeners.delete(listener);
        },
        () => mockShell,
      ),
  };
});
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

const ready = <T,>(value: T) => ({ status: 'ready', value }) as const;
let currentGym: string | null = null;
function shell(overrides: Partial<ShellValue> = {}): ShellValue {
  return {
    userId: 'user-1',
    gyms: ready({ roles: new Map([[GYM, 'owner']]), linked: new Map() }),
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

const themeStore = createPreferenceStore({ getItem: async () => 'dark', setItem: async () => {} });

/** The real root layout's shape: a loading view until fonts and the profile are ready, then the gated Stack. */
function DelayedRoot() {
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLoaded(true), 50);
    return () => clearTimeout(timer);
  }, []);
  if (!loaded) return <Text testID="loading">loading</Text>;
  return (
    <ThemeProvider store={themeStore}>
      <ReducedMotionProvider store={fixedReducedMotionStore(false)}>
        <WorkspaceReady>
          <Stack screenLayout={shellScreenLayout} screenOptions={{ headerShown: false }} />
        </WorkspaceReady>
      </ReducedMotionProvider>
    </ThemeProvider>
  );
}

const tree = {
  _layout: DelayedRoot,
  index: () => <Redirect href="/today" />,
  today: () => <Text testID="personal-today">personal today</Text>,
  'gym/[gymId]/(tabs)/_layout': StaffTabs,
  'gym/[gymId]/(tabs)/today': () => <Text testID="staff-today">staff today</Text>,
  'gym/[gymId]/(tabs)/members': () => <Text testID="staff-members">members</Text>,
  'gym/[gymId]/(tabs)/money': () => <Text>money</Text>,
  'gym/[gymId]/(tabs)/visits': () => <Text>visits</Text>,
  'gym/[gymId]/(tabs)/more': () => <Text>more</Text>,
  'gym/[gymId]/dues': () => <Text testID="staff-dues">dues</Text>,
  'gym/[gymId]/staff': () => <Text testID="staff-staff">staff</Text>,
  'gym/[gymId]/import': () => <Text testID="staff-import">import</Text>,
  'gym/[gymId]/plans': () => <Text testID="staff-plans">staff plans</Text>,
  'gym/[gymId]/card': () => <Text testID="member-card">member card</Text>,
  '+not-found': () => <Text testID="not-found">not found</Text>,
};

beforeEach(() => {
  getLinkingURL.mockReturnValue(null);
  currentGym = null;
  mockShell = shell();
});

describe('cold start through a link into the staff workspace', () => {
  it('opens the staff Today when the root layout is slow to mount', async () => {
    jest.useFakeTimers();
    const app = renderRouter(tree, { initialUrl: `/gym/${GYM}/today` });
    await act(async () => {
      jest.advanceTimersByTime(200);
    });
    jest.useRealTimers();
    await waitFor(() => expect(screen.getByTestId('staff-today')).toBeOnTheScreen());
    expect(app.getPathname()).toBe(`/gym/${GYM}/today`);
    expect(screen.queryByTestId('personal-today')).toBeNull();
  });

  it('waits for the gym roles to load, then opens the staff Today, not the member one', async () => {
    const loadedRoles = shell();
    mockShell = { ...loadedRoles, gyms: { status: 'loading' } };
    jest.useFakeTimers();
    const app = renderRouter(tree, { initialUrl: `/gym/${GYM}/today` });
    await act(async () => {
      jest.advanceTimersByTime(200);
    });
    jest.useRealTimers();
    await act(async () => {
      setShell(loadedRoles);
    });
    await waitFor(() => expect(screen.getByTestId('staff-today')).toBeOnTheScreen());
    expect(app.getPathname()).toBe(`/gym/${GYM}/today`);
    expect(screen.queryByTestId('personal-today')).toBeNull();
  });

  it('opens a deeper staff link, not the workspace home', async () => {
    jest.useFakeTimers();
    renderRouter(tree, { initialUrl: `/gym/${GYM}/plans` });
    await act(async () => {
      jest.advanceTimersByTime(200);
    });
    jest.useRealTimers();
    await waitFor(() => expect(screen.getByTestId('staff-plans')).toBeOnTheScreen());
  });

  it('still lands on Today with no link at all', async () => {
    jest.useFakeTimers();
    renderRouter(tree, { initialUrl: '/' });
    await act(async () => {
      jest.advanceTimersByTime(200);
    });
    jest.useRealTimers();
    await waitFor(() => expect(screen.getByTestId('personal-today')).toBeOnTheScreen());
  });
});

async function startAt(url: string) {
  jest.useFakeTimers();
  const app = renderRouter(tree, { initialUrl: url });
  await act(async () => {
    jest.advanceTimersByTime(200);
  });
  jest.useRealTimers();
  return app;
}
const rolesOf = (role: string) =>
  shell({ gyms: ready({ roles: new Map([[GYM, role]]), linked: new Map() }) });

describe('cold start: a link the account may not open still ends on its own workspace', () => {
  it.each([
    ['a retired trainer role', rolesOf('trainer')],
    ['no role at all', shell({ gyms: ready({ roles: new Map(), linked: new Map() }) })],
    ['gym roles that cannot be read', shell({ gyms: { status: 'unavailable' } })],
  ])('lands on personal Today for %s, and never mounts the staff screen', async (_, value) => {
    mockShell = { ...value, gyms: { status: 'loading' } };
    const app = await startAt(`/gym/${GYM}/today`);
    await act(async () => {
      setShell(value);
    });
    await waitFor(() => expect(screen.getByTestId('personal-today')).toBeOnTheScreen());
    expect(screen.queryByTestId('staff-today')).toBeNull();
    expect(app.getPathname()).toBe('/today');
  });

  it('denies a cold link to Membership plans for front desk', async () => {
    mockShell = rolesOf('front_desk');
    await startAt(`/gym/${GYM}/plans`);
    await waitFor(() => expect(screen.getByTestId('personal-today')).toBeOnTheScreen());
    expect(screen.queryByTestId('staff-plans')).toBeNull();
  });

  it('opens the staff Today for an owner through the same path, so the denials above are the roles', async () => {
    mockShell = rolesOf('owner');
    await startAt(`/gym/${GYM}/today`);
    await waitFor(() => expect(screen.getByTestId('staff-today')).toBeOnTheScreen());
  });
});

describe('cold start on a device: the router first reports the bare gym path (no screen yet)', () => {
  // Seen on the emulator (docs/evidence/G16.app): the root route carries only the gym id, so the path is
  // `/gym/<id>`, which is no screen. It is the entry to that workspace, not a missing route.
  it.each(['owner', 'manager', 'front_desk'])('opens the staff Today for %s', async (role) => {
    mockShell = rolesOf(role);
    const app = await startAt(`/gym/${GYM}`);
    await waitFor(() => expect(screen.getByTestId('staff-today')).toBeOnTheScreen());
    expect(app.getPathname()).toBe(`/gym/${GYM}/today`);
    expect(screen.queryByTestId('personal-today')).toBeNull();
  });

  it.each([
    ['a retired trainer role', rolesOf('trainer')],
    ['no role at all', shell({ gyms: ready({ roles: new Map(), linked: new Map() }) })],
    ['gym roles that cannot be read', shell({ gyms: { status: 'unavailable' } })],
  ])('lands on personal Today for %s, and never mounts the staff screen', async (_, value) => {
    mockShell = value;
    const app = await startAt(`/gym/${GYM}`);
    await waitFor(() => expect(screen.getByTestId('personal-today')).toBeOnTheScreen());
    expect(screen.queryByTestId('staff-today')).toBeNull();
    expect(app.getPathname()).toBe('/today');
  });

  it('opens the gym card of a linked member, not the staff Today', async () => {
    mockShell = shell({
      gyms: ready({ roles: new Map(), linked: new Map([[GYM, MEMBER]]) }),
    });
    const app = await startAt(`/gym/${GYM}`);
    await waitFor(() => expect(app.getPathname()).toBe(`/gym/${GYM}/card`));
    expect(screen.queryByTestId('staff-today')).toBeNull();
  });
});

describe('cold start on a device, with the gym roles slower than the navigator wait', () => {
  it('holds the bare gym path while the roles load, then opens the staff Today', async () => {
    const loadedRoles = shell();
    mockShell = { ...loadedRoles, gyms: { status: 'loading' } };
    jest.useFakeTimers();
    const app = renderRouter(tree, { initialUrl: `/gym/${GYM}` });
    await act(async () => {
      jest.advanceTimersByTime(100);
    });
    await act(async () => {
      jest.advanceTimersByTime(WORKSPACE_WAIT_MS);
    });
    jest.useRealTimers();
    expect(screen.queryByTestId('personal-today')).toBeNull();
    expect(screen.queryByTestId('staff-today')).toBeNull();
    await act(async () => {
      setShell(loadedRoles);
    });
    await waitFor(() => expect(screen.getByTestId('staff-today')).toBeOnTheScreen());
    expect(app.getPathname()).toBe(`/gym/${GYM}/today`);
  });
});

describe('the navigator does not wait for ever on a slow role lookup', () => {
  it('mounts after the wait, so a personal link is not held behind a gym lookup', async () => {
    mockShell = { ...shell(), gyms: { status: 'loading' } };
    jest.useFakeTimers();
    renderRouter(tree, { initialUrl: '/today' });
    await act(async () => {
      jest.advanceTimersByTime(100);
    });
    expect(screen.queryByTestId('personal-today')).toBeNull();
    await act(async () => {
      jest.advanceTimersByTime(WORKSPACE_WAIT_MS);
    });
    jest.useRealTimers();
    await waitFor(() => expect(screen.getByTestId('personal-today')).toBeOnTheScreen());
  });
});

describe('role revocation while a staff screen is open', () => {
  it('a manager downgraded to front desk leaves Membership plans for Today', async () => {
    mockShell = rolesOf('manager');
    const app = await startAt(`/gym/${GYM}/plans`);
    await waitFor(() => expect(screen.getByTestId('staff-plans')).toBeOnTheScreen());
    await act(async () => {
      setShell(rolesOf('front_desk'));
    });
    await waitFor(() => expect(app.getPathname()).not.toBe(`/gym/${GYM}/plans`));
    expect(screen.queryByTestId('staff-plans')).toBeNull();
  });

  it('an owner whose role is revoked leaves the staff Today for the personal one', async () => {
    mockShell = rolesOf('owner');
    const app = await startAt(`/gym/${GYM}/today`);
    await waitFor(() => expect(screen.getByTestId('staff-today')).toBeOnTheScreen());
    await act(async () => {
      setShell(shell({ gyms: ready({ roles: new Map(), linked: new Map() }) }));
    });
    await waitFor(() => expect(screen.getByTestId('personal-today')).toBeOnTheScreen());
    expect(screen.queryByTestId('staff-today')).toBeNull();
    expect(app.getPathname()).toBe('/today');
    expect(currentGym).toBeNull();
  });
});

describe('G17.app screens through a cold link and through revocation', () => {
  it.each(['owner', 'manager', 'front_desk'])(
    'a cold link to the member register opens it for %s',
    async (role) => {
      mockShell = rolesOf(role);
      const app = await startAt(`/gym/${GYM}/members`);
      await waitFor(() => expect(screen.getByTestId('staff-members')).toBeOnTheScreen());
      expect(app.getPathname()).toBe(`/gym/${GYM}/members`);
    },
  );

  it.each([
    ['dues', 'staff-dues', ['owner', 'manager']],
    ['import', 'staff-import', ['owner', 'manager', 'front_desk']],
    ['staff', 'staff-staff', ['owner']],
  ])(
    'a cold link to %s opens only for %j, and for no one else is a missing route',
    async (route, id, allowed) => {
      for (const role of ['owner', 'manager', 'front_desk']) {
        mockShell = rolesOf(role);
        currentGym = null;
        const app = await startAt(`/gym/${GYM}/${route}`);
        if (allowed.includes(role)) {
          await waitFor(() => expect(screen.getByTestId(id)).toBeOnTheScreen());
          expect(app.getPathname()).toBe(`/gym/${GYM}/${route}`);
        } else {
          await waitFor(() => expect(app.getPathname()).not.toBe(`/gym/${GYM}/${route}`));
          expect(screen.queryByTestId(id)).toBeNull();
          expect(screen.queryByTestId('not-found')).toBeNull();
        }
        screen.unmount();
      }
    },
  );

  it('front desk revoked while on the import screen leaves it for personal Today', async () => {
    mockShell = rolesOf('front_desk');
    const app = await startAt(`/gym/${GYM}/import`);
    await waitFor(() => expect(screen.getByTestId('staff-import')).toBeOnTheScreen());
    await act(async () => {
      setShell(shell({ gyms: ready({ roles: new Map(), linked: new Map() }) }));
    });
    await waitFor(() => expect(screen.getByTestId('personal-today')).toBeOnTheScreen());
    expect(screen.queryByTestId('staff-import')).toBeNull();
    expect(app.getPathname()).toBe('/today');
  });

  it('a manager downgraded to front desk leaves Dues, and an owner downgraded to manager leaves Staff', async () => {
    mockShell = rolesOf('manager');
    const first = await startAt(`/gym/${GYM}/dues`);
    await waitFor(() => expect(screen.getByTestId('staff-dues')).toBeOnTheScreen());
    await act(async () => {
      setShell(rolesOf('front_desk'));
    });
    await waitFor(() => expect(first.getPathname()).not.toBe(`/gym/${GYM}/dues`));
    expect(screen.queryByTestId('staff-dues')).toBeNull();
    screen.unmount();

    mockShell = rolesOf('owner');
    const second = await startAt(`/gym/${GYM}/staff`);
    await waitFor(() => expect(screen.getByTestId('staff-staff')).toBeOnTheScreen());
    await act(async () => {
      setShell(rolesOf('manager'));
    });
    await waitFor(() => expect(second.getPathname()).not.toBe(`/gym/${GYM}/staff`));
    expect(screen.queryByTestId('staff-staff')).toBeNull();
  });

  it('a linked member who loses the link leaves the gym card', async () => {
    mockShell = shell({ gyms: ready({ roles: new Map(), linked: new Map([[GYM, MEMBER]]) }) });
    const app = await startAt(`/gym/${GYM}/card`);
    await waitFor(() => expect(screen.getByTestId('member-card')).toBeOnTheScreen());
    await act(async () => {
      setShell(shell({ gyms: ready({ roles: new Map(), linked: new Map() }) }));
    });
    await waitFor(() => expect(screen.getByTestId('personal-today')).toBeOnTheScreen());
    expect(screen.queryByTestId('member-card')).toBeNull();
    expect(app.getPathname()).toBe('/today');
  });
});

describe('W1: a staff tab opened by its address, with the real gym layout loading the gym first', () => {
  const Members = gymTab(() => <Text testID="staff-members">{useGym().gym.name}</Text>);
  const Money = gymTab(() => <Text testID="staff-money">{useGym().gym.name}</Text>);
  const gymTree = {
    ...tree,
    'gym/[gymId]/_layout': GymLayout,
    'gym/[gymId]/(tabs)/members': Members,
    'gym/[gymId]/(tabs)/money': Money,
  };
  let gymArrives: (value: unknown) => void;
  beforeEach(() => {
    mockLoadGym.mockReset().mockReturnValue(new Promise((resolve) => (gymArrives = resolve)));
  });
  async function openAt(url: string, ms = 200) {
    jest.useFakeTimers();
    const app = renderRouter(gymTree, { initialUrl: url });
    // The root layout's own delay first: the navigator's wait starts only after it.
    await act(async () => {
      jest.advanceTimersByTime(100);
    });
    await act(async () => {
      jest.advanceTimersByTime(ms);
    });
    jest.useRealTimers();
    return app;
  }
  const arrive = () =>
    act(async () => gymArrives({ gym: { id: GYM, name: 'Northwind' }, plans: [] }));

  it.each(['members', 'money'])('stays on %s while the gym loads and after', async (tab) => {
    const app = await openAt(`/gym/${GYM}/${tab}`);
    expect(app.getPathname()).toBe(`/gym/${GYM}/${tab}`);
    expect(screen.queryByTestId(`staff-${tab}`)).toBeNull();
    await arrive();
    await waitFor(() => expect(screen.getByTestId(`staff-${tab}`)).toHaveTextContent('Northwind'));
    expect(app.getPathname()).toBe(`/gym/${GYM}/${tab}`);
  });

  it('keeps the address when the roles take longer than a personal start waits', async () => {
    const loadedRoles = shell();
    mockShell = { ...loadedRoles, gyms: { status: 'loading' } };
    getLinkingURL.mockReturnValue(`fitlog://gym/${GYM}/members`);
    const app = await openAt(`/gym/${GYM}/members`, WORKSPACE_WAIT_MS + 500);
    expect(mockLoadGym).not.toHaveBeenCalled();
    await act(async () => {
      setShell(loadedRoles);
    });
    await arrive();
    await waitFor(() => expect(screen.getByTestId('staff-members')).toBeOnTheScreen());
    expect(app.getPathname()).toBe(`/gym/${GYM}/members`);
  });

  it.each([
    ['no role', '/today', shell({ gyms: ready({ roles: new Map(), linked: new Map() }) })],
    [
      'a link but no role',
      `/gym/${GYM}/card`,
      shell({ gyms: ready({ roles: new Map(), linked: new Map([[GYM, MEMBER]]) }) }),
    ],
    ['roles that cannot be read', '/today', shell({ gyms: { status: 'unavailable' } })],
  ])('asks for no gym data and shows none with %s', async (_, lands, value) => {
    mockShell = value;
    const app = await openAt(`/gym/${GYM}/members`);
    await waitFor(() => expect(app.getPathname()).toBe(lands));
    expect(mockLoadGym).not.toHaveBeenCalled();
    expect(screen.queryByTestId('staff-members')).toBeNull();
  });
});
