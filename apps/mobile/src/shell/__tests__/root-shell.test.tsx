import { render, screen, within } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { View as MockView } from 'react-native';
import RootLayout from '@/app/_layout';

/**
 * DS-5: the root layout resolves every route through the shell gate before its screen mounts. The gate is the
 * stack's `screenLayout`, so it wraps every screen and the navigator stays mounted; it sits inside the member
 * provider (identity is already settled) and the shell provider (its data).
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
jest.mock('expo-font', () => ({ useFonts: jest.fn(() => [true, null]) }));
jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: jest.fn(async () => {}),
  hideAsync: jest.fn(async () => {}),
}));
jest.mock('expo-system-ui', () => ({ setBackgroundColorAsync: jest.fn(async () => {}) }));
jest.mock('expo/metro-config', () => ({
  getDefaultConfig: () => ({ cacheVersion: '1.0', transformer: {} }),
}));
jest.mock('expo-router', () => {
  const { View: RNView } = jest.requireActual<typeof import('react-native')>('react-native');
  // The stack hands each screen to its `screenLayout`, as a real navigator does.
  return {
    Stack: ({ screenLayout }: { screenLayout?: (props: unknown) => ReactNode }) => (
      <RNView testID="app-stack">
        {screenLayout?.({
          navigation: { isFocused: () => true },
          children: <RNView testID="screen" />,
        })}
      </RNView>
    ),
  };
});
// SC-6's reminder upkeep reads the member workspace, which this test replaces; it is tested on its own.
// AP-10's weight sync upkeep, the same way (features/health/__tests__).
jest.mock('@/features/health/HealthUpkeep', () => ({ HealthUpkeep: () => null }));
jest.mock('@/features/settings/ReminderUpkeep', () => ({ ReminderUpkeep: () => null }));
// AP-6's sweep of the gym copies reads it too; `roster-sweeper-shell.test.tsx` covers it.
jest.mock('@/features/gym/roster/RosterSweeper', () => ({ RosterSweeper: () => null }));
// AP-8's widget upkeep and account watch, the same way (features/widgets/__tests__).
jest.mock('@/features/widgets/WidgetUpkeep', () => ({ WidgetUpkeep: () => null }));
jest.mock('@/features/widgets/WidgetAccountWatch', () => ({ WidgetAccountWatch: () => null }));
// The new-release notice has its own tests (features/update/__tests__); here only its place matters.
jest.mock('@/features/update/UpdateNotice', () => ({
  UpdateNotice: () => <MockView testID="update-notice" />,
}));
jest.mock('@/data/MemberProvider', () => ({
  MemberProvider: ({ children }: { children: ReactNode }) => (
    <MockView testID="member">{children}</MockView>
  ),
}));
let mockGymsStatus: 'loading' | 'ready' = 'ready';
jest.mock('@/shell/ShellProvider', () => ({
  ShellProvider: ({ children }: { children: ReactNode }) => (
    <MockView testID="shell-provider">{children}</MockView>
  ),
  useShell: () => ({ gyms: { status: mockGymsStatus } }),
}));
jest.mock('@/shell/ShellGate', () => ({
  shellScreenLayout: ({ children }: { children: ReactNode }) => (
    <MockView testID="shell-gate">{children}</MockView>
  ),
}));

beforeEach(() => {
  mockGymsStatus = 'ready';
});

describe('root layout', () => {
  it('hands every screen to the shell gate, inside the shell provider, inside the member provider', async () => {
    render(<RootLayout />);
    const member = await screen.findByTestId('member');
    const provider = within(member).getByTestId('shell-provider');
    const stack = within(provider).getByTestId('app-stack');
    const gate = within(stack).getByTestId('shell-gate');
    expect(within(gate).getByTestId('screen')).toBeOnTheScreen();
  });

  it('puts the new-release notice beside the screens, inside the member provider', async () => {
    render(<RootLayout />);
    const member = await screen.findByTestId('member');
    expect(within(member).getByTestId('update-notice')).toBeOnTheScreen();
    expect(within(screen.getByTestId('app-stack')).queryByTestId('update-notice')).toBeNull();
  });

  it('holds the navigator back until the gym roles are known, so a cold-start link keeps its route', async () => {
    mockGymsStatus = 'loading';
    render(<RootLayout />);
    const provider = within(await screen.findByTestId('member')).getByTestId('shell-provider');
    expect(within(provider).queryByTestId('app-stack')).toBeNull();
  });
});
