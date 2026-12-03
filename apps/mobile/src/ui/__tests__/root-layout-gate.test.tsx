import { render, screen } from '@testing-library/react-native';
import type { ComponentType } from 'react';
import { useFonts } from 'expo-font';
import RootLayout from '@/app/_layout';
import { t } from '@/lib/i18n';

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
jest.mock('expo-router', () => {
  const { Text } = jest.requireActual('react-native');
  return { Stack: () => <Text testID="app-stack">app</Text> };
});
jest.mock('@/data/MemberProvider', () => ({
  MemberProvider: ({ children }: { children: React.ReactNode }) => children,
}));

const original = process.env.EXPO_PUBLIC_TYPE_SPECIMEN;

function setFlag(value: string | undefined) {
  if (value === undefined) delete process.env.EXPO_PUBLIC_TYPE_SPECIMEN;
  else process.env.EXPO_PUBLIC_TYPE_SPECIMEN = value;
}

/** The root layout as a build with the flag set to `value` renders it (the bundler inlines the value). */
function layoutBuiltWith(value: string | undefined): ComponentType {
  setFlag(value);
  return RootLayout;
}

describe('root layout specimen gate', () => {
  afterEach(() => setFlag(original));

  it('renders the app, not the type specimen, in a normal build', async () => {
    const Layout = layoutBuiltWith(undefined);
    render(<Layout />);
    expect(await screen.findByTestId('app-stack')).toBeOnTheScreen();
    expect(screen.queryByTestId('specimen-font-scale')).toBeNull();
  });

  it('renders the app when the flag is anything but exactly 1', async () => {
    const Layout = layoutBuiltWith('true');
    render(<Layout />);
    expect(await screen.findByTestId('app-stack')).toBeOnTheScreen();
    expect(screen.queryByTestId('specimen-font-scale')).toBeNull();
  });

  it('waits for the bundled fonts before showing the specimen, so captures never use fallback fonts', async () => {
    jest.mocked(useFonts).mockReturnValue([false, null]);
    const Layout = layoutBuiltWith('1');
    render(<Layout />);
    expect(await screen.findByLabelText(t('loading'))).toBeOnTheScreen();
    expect(screen.queryByTestId('specimen-font-scale')).toBeNull();
    jest.mocked(useFonts).mockReturnValue([true, null]);
  });

  it('renders only the type specimen in a specimen build', async () => {
    const Layout = layoutBuiltWith('1');
    render(<Layout />);
    expect(await screen.findByTestId('specimen-font-scale')).toBeOnTheScreen();
    expect(screen.queryByTestId('app-stack')).toBeNull();
  });
});
