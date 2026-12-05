import { render, screen, within } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { View as MockView } from 'react-native';
import RootLayout from '@/app/_layout';

/**
 * DS-5: the root layout resolves every route through the shell gate before the navigator shows it. The gate sits
 * inside the member provider (identity is already settled) and the shell provider (its data), and around the
 * stack, so no screen is reachable except through it.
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
  return { Stack: () => <RNView testID="app-stack" /> };
});
jest.mock('@/data/MemberProvider', () => ({
  MemberProvider: ({ children }: { children: ReactNode }) => (
    <MockView testID="member">{children}</MockView>
  ),
}));
jest.mock('@/shell/ShellProvider', () => ({
  ShellProvider: ({ children }: { children: ReactNode }) => (
    <MockView testID="shell-provider">{children}</MockView>
  ),
}));
jest.mock('@/shell/ShellGate', () => ({
  ShellGate: ({ children }: { children: ReactNode }) => (
    <MockView testID="shell-gate">{children}</MockView>
  ),
}));

describe('root layout', () => {
  it('wraps the stack in the shell gate, inside the shell provider, inside the member provider', async () => {
    render(<RootLayout />);
    const member = await screen.findByTestId('member');
    const provider = within(member).getByTestId('shell-provider');
    const gate = within(provider).getByTestId('shell-gate');
    expect(within(gate).getByTestId('app-stack')).toBeOnTheScreen();
  });
});
