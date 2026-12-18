// Loaded first: the Reanimated fake and the motion module import each other, so the order matters.
import { fixedReducedMotionStore, ReducedMotionProvider } from '@/motion';
import { Text } from 'react-native';
import type { ReactNode } from 'react';
import { act } from '@testing-library/react-native';
import { renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { Stack } from 'expo-router';
import { ThemeProvider } from '@/theme';
import { createPreferenceStore } from '@/theme/preference-store';
import { setCurrentLocale, t } from '@/lib/i18n';
import { StaffSetupSkipProvider } from '@/features/auth/StaffSetupSkip';
import Index from '@/app/index';
import { shellScreenLayout } from '../ShellGate';
import { WorkspaceReady, WORKSPACE_WAIT_MS } from '../WorkspaceReady';
import { START_WAIT_MS } from '../StartScreen';
import type { ShellValue } from '../ShellProvider';

/**
 * SC-5.staff box 1: gym staff that skipped the member setup open the gym workspace from a normal start and from a link.
 * The real `src/app/index` runs here, inside the real shell gate; only the shell's data and the screens are stand-ins.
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

const GYM = '11111111-1111-4111-8111-111111111111';
const GYM_B = '22222222-2222-4222-8222-222222222222';
let mockShell: ShellValue;
jest.mock('../ShellProvider', () => ({ useShell: () => mockShell }));

const ready = <T,>(value: T) => ({ status: 'ready', value }) as const;
let currentGym: string | null = null;
function shell(roles: [string, string][], overrides: Partial<ShellValue> = {}): ShellValue {
  return {
    userId: 'user-1',
    gyms: ready({ roles: new Map(roles), linked: new Map() }),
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

let skipped = true;
function Root() {
  return (
    <ThemeProvider store={themeStore}>
      <ReducedMotionProvider store={fixedReducedMotionStore(false)}>
        <StaffSetupSkipProvider value={skipped}>
          <WorkspaceReady>
            <Stack screenLayout={shellScreenLayout} screenOptions={{ headerShown: false }} />
          </WorkspaceReady>
        </StaffSetupSkipProvider>
      </ReducedMotionProvider>
    </ThemeProvider>
  );
}
const page = (id: string): (() => ReactNode) => {
  const Page = () => <Text testID={id}>{id}</Text>;
  return Page;
};
const tree = {
  _layout: Root,
  index: Index,
  today: page('personal-today'),
  gyms: page('switcher'),
  'gym/[gymId]/today': page('staff-today'),
  'gym/[gymId]/members': page('staff-members'),
  '+not-found': page('not-found'),
};

beforeEach(() => {
  currentGym = null;
  skipped = true;
  setCurrentLocale('en');
  mockShell = shell([[GYM, 'front_desk']]);
});
afterEach(() => {
  jest.useRealTimers();
  setCurrentLocale(undefined);
});

describe('a normal start (no link)', () => {
  it('opens the gym Today for staff that skipped the member setup', async () => {
    const app = renderRouter(tree, { initialUrl: '/' });
    await waitFor(() => expect(screen.getByTestId('staff-today')).toBeOnTheScreen());
    expect(app.getPathname()).toBe(`/gym/${GYM}/today`);
    expect(screen.queryByTestId('personal-today')).toBeNull();
  });

  it('opens the workspace switcher for staff of several gyms', async () => {
    mockShell = shell([
      [GYM, 'owner'],
      [GYM_B, 'manager'],
    ]);
    const app = renderRouter(tree, { initialUrl: '/' });
    await waitFor(() => expect(screen.getByTestId('switcher')).toBeOnTheScreen());
    expect(app.getPathname()).toBe('/gyms');
  });

  it('opens personal Today for an account that did the member setup, even if it holds a staff role', async () => {
    skipped = false;
    const app = renderRouter(tree, { initialUrl: '/' });
    await waitFor(() => expect(screen.getByTestId('personal-today')).toBeOnTheScreen());
    expect(app.getPathname()).toBe('/today');
  });

  it('shows the checking panel while the roles load, then the gym Today', async () => {
    const loaded = mockShell;
    mockShell = { ...loaded, gyms: { status: 'loading' } };
    renderRouter(tree, { initialUrl: '/' });
    await waitFor(() => expect(screen.getByText(t('checkingAccess'))).toBeOnTheScreen());
    expect(screen.queryByTestId('personal-today')).toBeNull();
    mockShell = loaded;
    await act(async () => {});
  });

  it('falls back to personal Today when the roles never arrive', async () => {
    jest.useFakeTimers();
    mockShell = { ...shell([]), gyms: { status: 'loading' } };
    const app = renderRouter(tree, { initialUrl: '/' });
    // The navigator waits for the roles first (WORKSPACE_WAIT_MS), and only then does the start begin to wait.
    await act(async () => {
      jest.advanceTimersByTime(WORKSPACE_WAIT_MS + 100);
    });
    await act(async () => {
      jest.advanceTimersByTime(START_WAIT_MS + 100);
    });
    jest.useRealTimers();
    await waitFor(() => expect(screen.getByTestId('personal-today')).toBeOnTheScreen());
    expect(app.getPathname()).toBe('/today');
  });

  it('falls back to personal Today when the roles cannot be read', async () => {
    mockShell = { ...shell([]), gyms: { status: 'unavailable' } };
    renderRouter(tree, { initialUrl: '/' });
    await waitFor(() => expect(screen.getByTestId('personal-today')).toBeOnTheScreen());
  });
});

describe('a link into the gym workspace (not swallowed by the start)', () => {
  it('opens the linked gym screen for staff that skipped the member setup', async () => {
    const app = renderRouter(tree, { initialUrl: `/gym/${GYM}/members` });
    await waitFor(() => expect(screen.getByTestId('staff-members')).toBeOnTheScreen());
    expect(app.getPathname()).toBe(`/gym/${GYM}/members`);
    expect(screen.queryByTestId('personal-today')).toBeNull();
  });
});
