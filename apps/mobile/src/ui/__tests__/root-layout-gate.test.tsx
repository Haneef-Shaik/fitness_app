import { render, screen } from '@testing-library/react-native';
import type { ComponentType } from 'react';
import { useFonts } from 'expo-font';
import RootLayout from '@/app/_layout';
import { t } from '@/lib/i18n';

// Reanimated needs its native worklets runtime, which Jest lacks; DS-3's deterministic fake stands in.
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
const mockStack: {
  screenOptions?: ((args: { route: { name: string } }) => Record<string, unknown>) | undefined;
} = {};
jest.mock('expo-router', () => {
  const { Text } = jest.requireActual('react-native');
  return {
    Stack: (props: typeof mockStack) => {
      mockStack.screenOptions = props.screenOptions;
      return <Text testID="app-stack">app</Text>;
    },
  };
});
// Expo's real Metro config loads ESM Jest does not transform; its own cache version stands in.
jest.mock('expo/metro-config', () => ({
  getDefaultConfig: () => ({ cacheVersion: '1.0', transformer: {} }),
}));
// SC-6's reminder upkeep reads the member workspace, which this test replaces; it is tested on its own.
jest.mock('@/features/settings/ReminderUpkeep', () => ({ ReminderUpkeep: () => null }));
// AP-8's widget upkeep and account watch, the same way (features/widgets/__tests__).
const mockWidgetUpkeep = jest.fn(() => null);
const mockWidgetWatch = jest.fn(() => null);
jest.mock('@/features/widgets/WidgetUpkeep', () => ({ WidgetUpkeep: () => mockWidgetUpkeep() }));
jest.mock('@/features/widgets/WidgetAccountWatch', () => ({
  WidgetAccountWatch: () => mockWidgetWatch(),
}));
// PL-6's push upkeep is mounted beside it; a stub shows it is there.
const mockPushUpkeep = jest.fn(() => null);
jest.mock('@/features/settings/PushUpkeep', () => ({ PushUpkeep: () => mockPushUpkeep() }));
const mockPushTaps = jest.fn(() => null);
jest.mock('@/features/settings/PushTaps', () => ({ PushTaps: () => mockPushTaps() }));
// AP-10's weight sync upkeep, the same way.
const mockHealthUpkeep = jest.fn(() => null);
jest.mock('@/features/health/HealthUpkeep', () => ({ HealthUpkeep: () => mockHealthUpkeep() }));
// AP-6: the sweep of the gym copies is mounted at the shell, so it runs whichever screen is open; a stub shows it is there.
const mockRosterSweeper = jest.fn(() => null);
jest.mock('@/features/gym/roster/RosterSweeper', () => ({
  RosterSweeper: () => mockRosterSweeper(),
}));
jest.mock('@/data/MemberProvider', () => ({
  MemberProvider: ({ children }: { children: React.ReactNode }) => children,
}));
// The shell (DS-5) reads the member and the backend; its own tests cover it. Here it only passes children through.
jest.mock('@/shell/ShellProvider', () => ({
  ShellProvider: ({ children }: { children: React.ReactNode }) => children,
  useShell: () => ({ gyms: { status: 'ready' } }),
}));
jest.mock('@/shell/ShellGate', () => ({
  shellScreenLayout: ({ children }: { children: React.ReactNode }) => children,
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
    expect(mockPushUpkeep).toHaveBeenCalled();
    expect(mockPushTaps).toHaveBeenCalled();
    expect(mockRosterSweeper).toHaveBeenCalled();
    expect(mockWidgetUpkeep).toHaveBeenCalled();
    expect(mockWidgetWatch).toHaveBeenCalled();
    expect(mockHealthUpkeep).toHaveBeenCalled();
  });

  it('gives the root stack its per-screen options: the start route and the member tabs open without an animation (QA-3.cold)', async () => {
    const Layout = layoutBuiltWith(undefined);
    render(<Layout />);
    await screen.findByTestId('app-stack');
    expect(mockStack.screenOptions?.({ route: { name: '(member)' } }).animation).toBe('none');
    expect(mockStack.screenOptions?.({ route: { name: 'index' } }).animation).toBe('none');
    expect(mockStack.screenOptions?.({ route: { name: 'settings' } }).animation).toBeUndefined();
    expect(mockStack.screenOptions?.({ route: { name: 'settings' } }).headerShown).toBe(false);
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

  // DS-4: the kit gallery is gated the same way, so the release-build captures can open on it and a
  // normal build never does.
  describe('kit gallery gate', () => {
    const originalGallery = process.env.EXPO_PUBLIC_KIT_GALLERY;
    const setGallery = (value: string | undefined) => {
      if (value === undefined) delete process.env.EXPO_PUBLIC_KIT_GALLERY;
      else process.env.EXPO_PUBLIC_KIT_GALLERY = value;
    };
    afterEach(() => setGallery(originalGallery));

    it('renders the app, not the gallery, in a normal build and for any flag but exactly 1', async () => {
      for (const value of [undefined, 'true', '']) {
        setGallery(value);
        const view = render(<RootLayout />);
        expect(await screen.findByTestId('app-stack')).toBeOnTheScreen();
        expect(screen.queryByTestId('kit-gallery')).toBeNull();
        view.unmount();
      }
    });

    it('renders only the gallery in a gallery build', async () => {
      setGallery('1');
      render(<RootLayout />);
      expect(await screen.findByTestId('kit-gallery')).toBeOnTheScreen();
      expect(screen.queryByTestId('app-stack')).toBeNull();
    }, 30000);

    it('waits for the bundled fonts, so captures never use fallback fonts', async () => {
      jest.mocked(useFonts).mockReturnValue([false, null]);
      setGallery('1');
      render(<RootLayout />);
      expect(await screen.findByLabelText(t('loading'))).toBeOnTheScreen();
      expect(screen.queryByTestId('kit-gallery')).toBeNull();
      jest.mocked(useFonts).mockReturnValue([true, null]);
    });

    it('reaches the gallery only through an inline flag comparison the bundler can fold away', () => {
      const fs = jest.requireActual<{ readFileSync(path: string, encoding: 'utf8'): string }>('fs');
      const path = jest.requireActual<{ join(...parts: string[]): string }>('path');
      const source = fs.readFileSync(path.join(__dirname, '../../app/_layout.tsx'), 'utf8');
      expect(source).not.toMatch(/^import (?!type )[^;]*['"]@\/ui\/KitGallery['"]/m);
      expect(source.split("require('@/ui/KitGallery')")).toHaveLength(2);
      expect(source).toMatch(
        /process\.env\.EXPO_PUBLIC_KIT_GALLERY === '1'\s*\?\s*\(\(\) => \{[^;]*?require\('@\/ui\/KitGallery'\)/,
      );
    });

    // SC-7: the states gallery rides on the same flag with the value `states`, so it reuses the cache key.
    it('shows the states gallery only for the value states, and never in a normal or kit-gallery build', async () => {
      for (const value of [undefined, '1', 'true', '']) {
        setGallery(value);
        const view = render(<RootLayout />);
        await screen.findByTestId(value === '1' ? 'kit-gallery' : 'app-stack');
        expect(screen.queryByTestId('states-gallery')).toBeNull();
        view.unmount();
      }
      setGallery('states');
      render(<RootLayout />);
      expect(await screen.findByTestId('states-gallery')).toBeOnTheScreen();
      expect(screen.queryByTestId('app-stack')).toBeNull();
      expect(screen.queryByTestId('kit-gallery')).toBeNull();
    }, 30000);

    it('reaches the states gallery only through an inline flag comparison the bundler can fold away', () => {
      const fs = jest.requireActual<{ readFileSync(path: string, encoding: 'utf8'): string }>('fs');
      const path = jest.requireActual<{ join(...parts: string[]): string }>('path');
      const source = fs.readFileSync(path.join(__dirname, '../../app/_layout.tsx'), 'utf8');
      expect(source).not.toMatch(/^import (?!type )[^;]*['"]@\/states\/StatesGallery['"]/m);
      expect(source.split("require('@/states/StatesGallery')")).toHaveLength(2);
      expect(source).toMatch(
        /process\.env\.EXPO_PUBLIC_KIT_GALLERY === 'states'\s*\?\s*\(\(\) => \{[^;]*?require\('@\/states\/StatesGallery'\)/,
      );
    });

    it('keys the Metro transform cache on the gallery flag, apart from the specimen flag', () => {
      const versionWith = (value: string | undefined) => {
        setGallery(value);
        let version: unknown;
        jest.isolateModules(() => {
          version = jest.requireActual<{ cacheVersion?: string }>(
            '../../../metro.config.js',
          ).cacheVersion;
        });
        return version;
      };
      const normal = versionWith(undefined);
      expect(versionWith('1')).not.toBe(normal);
      expect(versionWith('states')).not.toBe(normal);
      expect(versionWith('states')).not.toBe(versionWith('1'));
      expect(versionWith('')).toBe(normal);
    });
  });
});
