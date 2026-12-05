// Loaded first: the Reanimated fake and the motion module import each other, so the order matters.
import { fixedReducedMotionStore, ReducedMotionProvider } from '@/motion';
import { useEffect, useState } from 'react';
import { Text } from 'react-native';
import { Redirect, Stack } from 'expo-router';
import { act } from '@testing-library/react-native';
import { renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { ThemeProvider } from '@/theme';
import { createPreferenceStore } from '@/theme/preference-store';
import { shellScreenLayout } from '../ShellGate';
import { WorkspaceReady } from '../WorkspaceReady';
import StaffTabs from '@/app/gym/[gymId]/(tabs)/_layout';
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

const GYM = '11111111-1111-4111-8111-111111111111';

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
  'gym/[gymId]/(tabs)/members': () => <Text>members</Text>,
  'gym/[gymId]/(tabs)/money': () => <Text>money</Text>,
  'gym/[gymId]/(tabs)/visits': () => <Text>visits</Text>,
  'gym/[gymId]/(tabs)/more': () => <Text>more</Text>,
  'gym/[gymId]/plans': () => <Text testID="staff-plans">staff plans</Text>,
  '+not-found': () => <Text testID="not-found">not found</Text>,
};

beforeEach(() => {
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
