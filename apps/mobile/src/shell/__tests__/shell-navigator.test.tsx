// Loaded first: the Reanimated fake and the motion module import each other, so the order matters.
import { fixedReducedMotionStore, ReducedMotionProvider } from '@/motion';
import { Text } from 'react-native';
import { Stack } from 'expo-router';
import { renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { ThemeProvider } from '@/theme';
import { createPreferenceStore } from '@/theme/preference-store';
import { shellScreenLayout } from '../ShellGate';
import type { ShellValue } from '../ShellProvider';

/**
 * The gate against a real navigator (expo-router's own test harness), not a mocked router: a denied link must
 * land on the current workspace, with the navigator staying mounted, and the denied screen must never mount.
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
const OTHER_GYM = '22222222-2222-4222-8222-222222222222';

let mockShell: ShellValue;
jest.mock('../ShellProvider', () => ({ useShell: () => mockShell }));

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
const staffScreenMounted = jest.fn();
function StaffToday() {
  staffScreenMounted();
  return <Text testID="staff-today">staff today</Text>;
}
const tree = {
  _layout: () => (
    <ThemeProvider store={themeStore}>
      <ReducedMotionProvider store={fixedReducedMotionStore(false)}>
        <Stack screenLayout={shellScreenLayout} screenOptions={{ headerShown: false }} />
      </ReducedMotionProvider>
    </ThemeProvider>
  ),
  today: () => <Text testID="personal-today">personal today</Text>,
  'gym/[gymId]/today': StaffToday,
  '+not-found': () => <Text testID="not-found">not found</Text>,
};

beforeEach(() => {
  currentGym = null;
  mockShell = shell();
});

describe('shell gate in a real navigator', () => {
  it('opens a staff route for staff of that gym', async () => {
    renderRouter(tree, { initialUrl: `/gym/${GYM}/today` });
    expect(await screen.findByTestId('staff-today')).toBeOnTheScreen();
  });

  it('sends a link to a foreign gym to the personal workspace, and never mounts the staff screen', async () => {
    const app = renderRouter(tree, { initialUrl: `/gym/${OTHER_GYM}/today` });
    expect(await screen.findByTestId('personal-today')).toBeOnTheScreen();
    expect(staffScreenMounted).not.toHaveBeenCalled();
    expect(app.getPathname()).toBe('/today');
  });

  it('sends a route that does not exist to the personal workspace', async () => {
    const app = renderRouter(tree, { initialUrl: '/no/such/route' });
    await waitFor(() => expect(app.getPathname()).toBe('/today'));
    expect(await screen.findByTestId('personal-today')).toBeOnTheScreen();
    expect(screen.queryByTestId('not-found')).toBeNull();
  });

  it('fails closed when gym memberships are unreadable', async () => {
    mockShell = shell({ gyms: { status: 'unavailable' } });
    renderRouter(tree, { initialUrl: `/gym/${GYM}/today` });
    expect(await screen.findByTestId('personal-today')).toBeOnTheScreen();
    expect(staffScreenMounted).not.toHaveBeenCalled();
  });

  it('leaves a gym workspace for the personal one when its role can no longer be read', async () => {
    currentGym = GYM;
    mockShell = shell({ gyms: { status: 'unavailable' } });
    const app = renderRouter(tree, { initialUrl: `/gym/${GYM}/today` });
    expect(await screen.findByTestId('personal-today')).toBeOnTheScreen();
    expect(staffScreenMounted).not.toHaveBeenCalled();
    expect(app.getPathname()).toBe('/today');
  });

  it.each([
    ['a retired trainer role', 'trainer'],
    ['an unknown role', 'coach'],
  ])('never opens a gym workspace for %s, even as the stored current workspace', async (_, raw) => {
    currentGym = GYM;
    mockShell = shell({ gyms: ready({ roles: new Map([[GYM, raw]]), linked: new Map() }) });
    const app = renderRouter(tree, { initialUrl: `/gym/${GYM}/today` });
    expect(await screen.findByTestId('personal-today')).toBeOnTheScreen();
    expect(staffScreenMounted).not.toHaveBeenCalled();
    expect(app.getPathname()).toBe('/today');
    expect(currentGym).toBeNull();
  });

  it.each(['trainer', 'trainers', 'coach', 'clients'])(
    'a direct link to a trainer route (%s) lands on the current workspace, with no screen',
    async (route) => {
      const app = renderRouter(tree, { initialUrl: `/gym/${GYM}/${route}` });
      expect(await screen.findByTestId('personal-today')).toBeOnTheScreen();
      expect(screen.queryByTestId('not-found')).toBeNull();
      expect(app.getPathname()).toBe('/today');
    },
  );
});
