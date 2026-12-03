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
// Expo's real Metro config loads ESM Jest does not transform; its own cache version stands in.
jest.mock('expo/metro-config', () => ({
  getDefaultConfig: () => ({ cacheVersion: '1.0', transformer: {} }),
}));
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

  // Verifier finding (attempt 2): behind a function call the flag could not be folded, so both
  // production bundles kept the specimen. The test must be the literal comparison, and the module
  // must be required only inside it, so Metro's constant folding drops it from normal builds.
  // Proof on the bundle: the export grep in docs/plan/runs/DS-2/handoff.md.
  it('reaches the specimen only through an inline flag comparison the bundler can fold away', () => {
    const fs = jest.requireActual<{ readFileSync(path: string, encoding: 'utf8'): string }>('fs');
    const path = jest.requireActual<{ join(...parts: string[]): string }>('path');
    const source = fs.readFileSync(path.join(__dirname, '../../app/_layout.tsx'), 'utf8');
    // A type-only import is erased; any other import would put the module in every bundle.
    expect(source).not.toMatch(/^import (?!type )[^;]*['"]@\/ui\/TypeSpecimen['"]/m);
    expect(source.split("require('@/ui/TypeSpecimen')")).toHaveLength(2);
    expect(source).toMatch(
      /process\.env\.EXPO_PUBLIC_TYPE_SPECIMEN === '1'\s*\?\s*\(\(\) => \{[^;]*?require\('@\/ui\/TypeSpecimen'\)/,
    );
  });

  // Code review, attempt 3: babel-preset-expo inlines EXPO_PUBLIC_ values, but they are not in
  // Metro's transform cache key, so a normal build after a specimen build reused the folded
  // '1' === '1' layout and opened on the specimen. The Metro config keys the cache on the flag.
  it('keys the Metro transform cache on the specimen flag, so a cached specimen layout is never reused', () => {
    const versionWith = (value: string | undefined) => {
      setFlag(value);
      let version: unknown;
      jest.isolateModules(() => {
        version = jest.requireActual<{ cacheVersion?: string }>(
          '../../../metro.config.js',
        ).cacheVersion;
      });
      return version;
    };
    const normal = versionWith(undefined);
    const specimen = versionWith('1');
    expect(typeof normal).toBe('string');
    expect(specimen).not.toBe(normal);
    expect(versionWith('')).toBe(normal);
  });

  it('renders only the type specimen in a specimen build', async () => {
    const Layout = layoutBuiltWith('1');
    render(<Layout />);
    expect(await screen.findByTestId('specimen-font-scale')).toBeOnTheScreen();
    expect(screen.queryByTestId('app-stack')).toBeNull();
  });
});
