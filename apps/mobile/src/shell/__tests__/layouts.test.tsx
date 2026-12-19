import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { t } from '@/lib/i18n';
import MemberTabsWeb from '@/app/(member)/_layout.tsx';
import MemberTabsNative from '@/app/(member)/_layout.native.tsx';
import StaffTabsWeb from '@/app/gym/[gymId]/(tabs)/_layout.tsx';
import StaffTabsNative from '@/app/gym/[gymId]/(tabs)/_layout.native.tsx';
import { tabsFor, type ShellTab } from '../tabs';
import type { GymTabState } from '../workspace';

jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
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
let mockGymTab: GymTabState = 'linked';
let mockRole = 'owner';
type GymsSource =
  | { status: 'ready'; value: unknown }
  | { status: 'unavailable' }
  | { status: 'loading' };
let mockGymsUnreadable = false;
let mockGymsLoading = false;
jest.mock('../ShellProvider', () => ({
  // The staff role comes from the shell's own gym memberships, the same data the route gate used.
  useShell: (): { gymTab: GymTabState; gyms: GymsSource } => ({
    gymTab: mockGymTab,
    gyms: mockGymsLoading
      ? { status: 'loading' }
      : mockGymsUnreadable
        ? { status: 'unavailable' }
        : {
            status: 'ready',
            value: {
              roles: new Map(mockRole ? [['11111111-1111-4111-8111-111111111111', mockRole]] : []),
              linked: new Map(),
            },
          },
  }),
}));
// A planted tab set, to prove a layout renders what the seam returns and not a list of its own.
let mockPlanted: readonly ShellTab[] | null = null;
jest.mock('../tabs', () => {
  const actual = jest.requireActual<typeof import('../tabs')>('../tabs');
  return {
    ...actual,
    tabsFor: (...args: Parameters<typeof actual.tabsFor>) => mockPlanted ?? actual.tabsFor(...args),
  };
});
beforeEach(() => {
  mockPlanted = null;
  mockGymsUnreadable = false;
  mockGymsLoading = false;
  mockGymTab = 'linked';
  mockRole = 'owner';
});

jest.mock('expo-router', () => {
  const { Text: RNText, View: RNView } =
    jest.requireActual<typeof import('react-native')>('react-native');
  const Screen = ({
    name,
    options,
  }: {
    name: string;
    options?: { title?: string; href?: null };
  }) => (
    <RNText testID={`screen-${name}`}>
      {options?.href === null ? 'hidden' : (options?.title ?? '')}
    </RNText>
  );
  const Tabs = Object.assign(
    ({ children }: { children?: ReactNode }) => <RNView>{children}</RNView>,
    { Screen },
  );
  return {
    Tabs,
    Redirect: ({ href }: { href: string }) => <RNText testID="redirect">{href}</RNText>,
    useLocalSearchParams: () => ({ gymId: '11111111-1111-4111-8111-111111111111' }),
  };
});
jest.mock('expo-router/unstable-native-tabs', () => {
  const { Text: RNText, View: RNView } =
    jest.requireActual<typeof import('react-native')>('react-native');
  const Trigger = Object.assign(
    ({ name, hidden, children }: { name: string; hidden?: boolean; children?: ReactNode }) => (
      <RNView testID={`trigger-${name}`} accessibilityState={{ disabled: !!hidden }}>
        {children}
      </RNView>
    ),
    {
      Label: ({ children }: { children?: ReactNode }) => <RNText>{children}</RNText>,
      Icon: () => null,
    },
  );
  const NativeTabs = Object.assign(
    ({ children }: { children?: ReactNode }) => <RNView>{children}</RNView>,
    {
      Trigger,
    },
  );
  return { NativeTabs };
});

const MEMBER_ROUTES = ['today', 'train', 'food', 'progress', 'gym'];
const STAFF_ROUTES = ['today', 'members', 'money', 'visits', 'more'];

function shownScreens(prefix: 'screen' | 'trigger', routes: string[]) {
  return routes.filter((route) => {
    const node = screen.queryByTestId(`${prefix}-${route}`);
    if (!node) return false;
    return prefix === 'screen'
      ? node.props.children !== 'hidden'
      : node.props.accessibilityState?.disabled !== true;
  });
}

describe.each([
  ['web', MemberTabsWeb, 'screen'],
  ['native', MemberTabsNative, 'trigger'],
] as const)(
  'member tab layout (%s) renders exactly what tabsFor returns',
  (_name, Layout, prefix) => {
    it.each(['hidden', 'unlinked', 'linked'] as const)('with the gym tab %s', async (gymTab) => {
      mockGymTab = gymTab;
      await renderKit(<Layout />);
      const expected = tabsFor({ kind: 'personal', gym: gymTab }, 'member').map((tab) => tab.route);
      expect(shownScreens(prefix, MEMBER_ROUTES)).toEqual(expected);
      // A route tabsFor leaves out is declared hidden, so expo-router does not add it back as a tab.
      for (const route of MEMBER_ROUTES.filter((r) => !expected.includes(r))) {
        expect(screen.getByTestId(`${prefix}-${route}`)).toBeOnTheScreen();
      }
    });

    it('labels the Gym tab Join gym for an unlinked member', async () => {
      mockGymTab = 'unlinked';
      await renderKit(<Layout />);
      expect(screen.getByText(t('joinGym'))).toBeOnTheScreen();
    });

    it('has no Gym tab at all until the pilot is enabled', async () => {
      mockGymTab = 'hidden';
      await renderKit(<Layout />);
      expect(shownScreens(prefix, MEMBER_ROUTES)).not.toContain('gym');
      expect(screen.queryByText(t('gym'))).toBeNull();
      expect(screen.queryByText(t('joinGym'))).toBeNull();
    });

    it('renders the tabs and labels the seam returns, not a list of its own', async () => {
      const real = tabsFor({ kind: 'personal', gym: 'linked' }, 'member');
      const train = real.find((tab) => tab.id === 'train');
      const food = real.find((tab) => tab.id === 'food');
      if (!train || !food) throw new Error('member tabs changed');
      mockPlanted = [{ ...train, labelKey: 'progress' }, food];
      await renderKit(<Layout />);
      expect(shownScreens(prefix, MEMBER_ROUTES)).toEqual(['train', 'food']);
      expect(screen.getByText(t('progress'))).toBeOnTheScreen();
      expect(screen.queryByText(t('train'))).toBeNull();
    });
  },
);

describe.each([
  ['web', StaffTabsWeb, 'screen'],
  ['native', StaffTabsNative, 'trigger'],
] as const)(
  'staff tab layout (%s) renders exactly what tabsFor returns',
  (_name, Layout, prefix) => {
    it.each(['owner', 'manager', 'front_desk'])('for %s', async (role) => {
      mockRole = role;
      await renderKit(<Layout />);
      const expected = tabsFor({ kind: 'gym', gymId: GYM }, role).map((tab) => tab.route);
      expect(expected).toEqual(STAFF_ROUTES);
      expect(shownScreens(prefix, STAFF_ROUTES)).toEqual(expected);
      expect(screen.queryByTestId('redirect')).toBeNull();
    });

    it.each(['member', 'trainer', ''])(
      'shows no tab and goes back to the personal workspace for %p',
      async (role) => {
        mockRole = role;
        await renderKit(<Layout />);
        expect(shownScreens(prefix, STAFF_ROUTES)).toEqual([]);
        expect(screen.getByTestId('redirect')).toHaveTextContent('/today');
      },
    );

    it('shows no tab and goes back to the personal workspace when the gym memberships cannot be read', async () => {
      mockGymsUnreadable = true;
      await renderKit(<Layout />);
      expect(shownScreens(prefix, STAFF_ROUTES)).toEqual([]);
      expect(screen.getByTestId('redirect')).toHaveTextContent('/today');
    });

    it('waits, and does not redirect, while the gym memberships are still loading (cold start)', async () => {
      mockGymsLoading = true;
      await renderKit(<Layout />);
      expect(shownScreens(prefix, STAFF_ROUTES)).toEqual([]);
      expect(screen.queryByTestId('redirect')).toBeNull();
      expect(screen.getByText(t('checkingAccess'))).toBeOnTheScreen();
    });

    it('renders the tabs and labels the seam returns, not a list of its own', async () => {
      const real = tabsFor({ kind: 'gym', gymId: GYM }, 'owner');
      const members = real.find((tab) => tab.id === 'members');
      const more = real.find((tab) => tab.id === 'more');
      if (!members || !more) throw new Error('staff tabs changed');
      mockPlanted = [{ ...members, labelKey: 'visits' }, more];
      await renderKit(<Layout />);
      expect(shownScreens(prefix, STAFF_ROUTES)).toEqual(['members', 'more']);
      expect(screen.getByText(t('visits'))).toBeOnTheScreen();
      expect(screen.queryByText(t('members'))).toBeNull();
    });
  },
);

describe('no layout hard-codes a tab', () => {
  const files = [
    ['..', '..', 'app', '(member)', '_layout.tsx'],
    ['..', '..', 'app', '(member)', '_layout.native.tsx'],
    ['..', '..', 'app', 'gym', '[gymId]', '(tabs)', '_layout.tsx'],
    ['..', '..', 'app', 'gym', '[gymId]', '(tabs)', '_layout.native.tsx'],
  ];
  it.each(files)('%s names no tab route or label', (...parts) => {
    const source = readFileSync(join(__dirname, ...parts), 'utf8');
    expect(source).not.toMatch(
      /name=["'](today|train|food|progress|gym|members|money|visits|more)["']/,
    );
    expect(source).not.toMatch(
      /t\(['"](today|train|food|progress|gym|members|money|visits|more)['"]\)/,
    );
    expect(source).toMatch(/use(Member|Staff)Tabs/);
  });
});
