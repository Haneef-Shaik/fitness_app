import { act, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { useEffect, useState } from 'react';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { t } from '@/lib/i18n';
import { linkFor, shellScreenLayout } from '../ShellGate';
import type { ShellValue } from '../ShellProvider';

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
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);

const mockReplace = jest.fn();
let mockPathname = '/today';
let mockParams: Record<string, string | string[]> = {};
// The real router is one module-level object, so the mock returns one too.
const mockRouter = { replace: (...args: unknown[]) => mockReplace(...args) };
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  usePathname: () => mockPathname,
  useGlobalSearchParams: () => mockParams,
}));

const GYM = '11111111-1111-4111-8111-111111111111';
const OTHER_GYM = '22222222-2222-4222-8222-222222222222';
const MEMBER = '33333333-3333-4333-8333-333333333333';
const OTHER_MEMBER = '44444444-4444-4444-8444-444444444444';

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

const mounted = jest.fn();
function Content() {
  useEffect(() => {
    mounted();
  }, []);
  return <Text testID="content">content</Text>;
}

let focused = true;
const rerenderListeners = new Set<() => void>();
const rerenderGate = () => rerenderListeners.forEach((listener) => listener());
function Harness() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const listener = () => setTick((n) => n + 1);
    rerenderListeners.add(listener);
    return () => {
      rerenderListeners.delete(listener);
    };
  }, []);
  return shellScreenLayout({ navigation: { isFocused: () => focused }, children: <Content /> });
}
const renderGate = () => renderKit(<Harness />);

beforeEach(() => {
  mockPathname = '/today';
  mockParams = {};
  focused = true;
  currentGym = null;
  mockShell = shell();
});

describe('ShellScreenGate', () => {
  it('shows a personal route at once, with no gym data needed', async () => {
    mockShell = shell({ gyms: { status: 'unavailable' }, consent: { status: 'loading' } });
    await renderGate();
    expect(screen.getByTestId('content')).toBeOnTheScreen();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('shows a staff route to staff of that gym', async () => {
    mockPathname = `/gym/${GYM}/money`;
    await renderGate();
    expect(screen.getByTestId('content')).toBeOnTheScreen();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('never mounts a foreign gym’s route, and sends the member to their workspace once', async () => {
    mockPathname = `/gym/${OTHER_GYM}/money`;
    await renderGate();
    expect(screen.queryByTestId('content')).toBeNull();
    expect(mounted).not.toHaveBeenCalled();
    expect(screen.getByText(t('checkingAccess'))).toBeOnTheScreen();
    act(() => rerenderGate());
    act(() => rerenderGate());
    expect(mockReplace).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith('/today');
  });

  it('shows a loading panel, not the content, while gym memberships load, and does not redirect yet', async () => {
    mockPathname = `/gym/${GYM}/members`;
    mockShell = shell({ gyms: { status: 'loading' } });
    await renderGate();
    expect(screen.queryByTestId('content')).toBeNull();
    expect(mockReplace).not.toHaveBeenCalled();
    expect(mounted).not.toHaveBeenCalled();
  });

  it('fails closed when gym memberships could not be read', async () => {
    mockPathname = `/gym/${GYM}/members`;
    mockShell = shell({ gyms: { status: 'unavailable' } });
    await renderGate();
    expect(screen.queryByTestId('content')).toBeNull();
    expect(mockReplace).toHaveBeenCalledWith('/today');
  });

  describe('a stale workspace preference (the gym the member was last in)', () => {
    it.each([
      ['revoked: no role row any more', new Map<string, string>()],
      ['retired trainer value', new Map([[GYM, 'trainer']])],
      ['unknown value', new Map([[GYM, 'coach']])],
    ])('is dropped and never reopened when the role is %s', async (_, roles) => {
      currentGym = GYM;
      mockPathname = `/gym/${GYM}/today`;
      mockShell = shell({ gyms: ready({ roles, linked: new Map() }) });
      await renderGate();
      expect(screen.queryByTestId('content')).toBeNull();
      expect(mounted).not.toHaveBeenCalled();
      expect(mockReplace).toHaveBeenCalledTimes(1);
      expect(mockReplace).toHaveBeenCalledWith('/today');
      expect(currentGym).toBeNull();
    });

    it('is kept while the roles cannot be read at all (unavailable)', async () => {
      currentGym = GYM;
      mockPathname = `/gym/${GYM}/today`;
      mockShell = shell({ gyms: { status: 'unavailable' } });
      await renderGate();
      expect(currentGym).toBe(GYM);
    });

    it.each(['/gyms', '/gym-new'])(
      'is kept when the member opens %s from inside the gym, and left by any other personal route',
      async (path) => {
        currentGym = GYM;
        mockPathname = path;
        await renderGate();
        expect(screen.getByTestId('content')).toBeOnTheScreen();
        expect(currentGym).toBe(GYM);
        mockPathname = '/today';
        act(() => rerenderGate());
        expect(currentGym).toBeNull();
      },
    );

    it('is kept while the role is still held, and while it cannot yet be read', async () => {
      currentGym = GYM;
      mockPathname = `/gym/${GYM}/today`;
      await renderGate();
      expect(currentGym).toBe(GYM);
      mockShell = shell({ gyms: { status: 'loading' } });
      act(() => rerenderGate());
      expect(currentGym).toBe(GYM);
    });
  });

  it('sends a route that does not exist to the current workspace', async () => {
    mockPathname = '/no/such/route';
    await renderGate();
    expect(screen.queryByTestId('content')).toBeNull();
    expect(mockReplace).toHaveBeenCalledWith('/today');
  });

  it('denies a linked member a staff route', async () => {
    mockPathname = `/gym/${GYM}/money`;
    mockShell = shell({ gyms: ready({ roles: new Map(), linked: new Map([[GYM, MEMBER]]) }) });
    await renderGate();
    expect(screen.queryByTestId('content')).toBeNull();
    expect(mockReplace).toHaveBeenCalledWith('/today');
  });

  it('lets a linked member open their own record and denies another member’s', async () => {
    mockPathname = `/gym/${GYM}/member`;
    mockShell = shell({ gyms: ready({ roles: new Map(), linked: new Map([[GYM, MEMBER]]) }) });
    mockParams = { memberId: MEMBER };
    await renderGate();
    expect(screen.getByTestId('content')).toBeOnTheScreen();
    expect(mockReplace).not.toHaveBeenCalled();
    mockParams = { memberId: OTHER_MEMBER };
    act(() => rerenderGate());
    expect(screen.queryByTestId('content')).toBeNull();
    expect(mockReplace).toHaveBeenCalledWith('/today');
  });

  it('refuses a repeated memberId', async () => {
    mockPathname = `/gym/${GYM}/member`;
    mockShell = shell({ gyms: ready({ roles: new Map(), linked: new Map([[GYM, MEMBER]]) }) });
    mockParams = { memberId: [MEMBER, OTHER_MEMBER] };
    await renderGate();
    expect(screen.queryByTestId('content')).toBeNull();
  });

  it('returns a denial to the gym workspace the member was in, not the one the link names', async () => {
    mockPathname = `/gym/${GYM}/today`;
    await renderGate();
    expect(screen.getByTestId('content')).toBeOnTheScreen();
    mockPathname = `/gym/${OTHER_GYM}/today`;
    act(() => rerenderGate());
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/gym/[gymId]/today',
      params: { gymId: GYM },
    });
    expect(mockReplace).not.toHaveBeenCalledWith({
      pathname: '/gym/[gymId]/today',
      params: { gymId: OTHER_GYM },
    });
  });

  it('returns a denial to the personal workspace once the member has moved to a personal route', async () => {
    mockPathname = `/gym/${GYM}/today`;
    await renderGate();
    mockPathname = '/settings';
    act(() => rerenderGate());
    expect(currentGym).toBeNull();
    mockPathname = `/gym/${OTHER_GYM}/today`;
    act(() => rerenderGate());
    expect(mockReplace).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith('/today');
  });

  it('leaves a screen that is not in focus alone: it was admitted when it was', async () => {
    mockPathname = `/gym/${OTHER_GYM}/money`;
    focused = false;
    await renderGate();
    expect(screen.getByTestId('content')).toBeOnTheScreen();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('hides the gym tab route until the pilot is enabled', async () => {
    mockPathname = '/gym';
    mockShell = shell({ gymPilotEnabled: false });
    await renderGate();
    expect(screen.queryByTestId('content')).toBeNull();
    expect(mockReplace).toHaveBeenCalledWith('/today');
  });
});

describe('linkFor', () => {
  it('adds the memberId to the path, encoded, and ignores anything else', () => {
    expect(linkFor('/gym/x/member', 'abc')).toBe('/gym/x/member?memberId=abc');
    expect(linkFor('/today', undefined)).toBe('/today');
    expect(linkFor('/x', 'a&b=c')).toBe('/x?memberId=a%26b%3Dc');
  });

  it('keeps every value of a repeated memberId, so the resolver can refuse it', () => {
    expect(linkFor('/gym/x/member', ['a', 'b'])).toBe('/gym/x/member?memberId=a&memberId=b');
  });
});

// G19.app: offline, the gate reads the links kept on this phone, for a member's own routes only.
describe('ShellScreenGate on the links kept on this phone', () => {
  const kept = () =>
    shell({ gyms: { status: 'unavailable' }, cachedLinked: new Map([[GYM, MEMBER]]) });

  it('opens the gym card while the access is unreadable', async () => {
    mockShell = kept();
    mockPathname = `/gym/${GYM}/card`;
    await renderGate();
    expect(screen.getByTestId('content')).toBeOnTheScreen();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('does not open a staff route', async () => {
    mockShell = kept();
    mockPathname = `/gym/${GYM}/members`;
    await renderGate();
    expect(screen.queryByTestId('content')).toBeNull();
    expect(mockReplace).toHaveBeenCalled();
  });
});
