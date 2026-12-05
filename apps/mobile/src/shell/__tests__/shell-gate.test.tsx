import { act, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { useEffect, useState } from 'react';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { t } from '@/lib/i18n';
import { ShellGate, linkFor } from '../ShellGate';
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
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace }),
  usePathname: () => mockPathname,
  useGlobalSearchParams: () => mockParams,
}));

const GYM = '11111111-1111-4111-8111-111111111111';
const OTHER_GYM = '22222222-2222-4222-8222-222222222222';
const MEMBER = '33333333-3333-4333-8333-333333333333';

let mockShell: ShellValue;
jest.mock('../ShellProvider', () => ({ useShell: () => mockShell }));

const ready = <T,>(value: T) => ({ status: 'ready', value }) as const;
function shell(overrides: Partial<ShellValue> = {}): ShellValue {
  return {
    userId: 'user-1',
    gyms: ready({ roles: new Map([[GYM, 'owner']]), linked: new Map() }),
    consent: ready(new Set()),
    entitlements: { status: 'unavailable' },
    gymTab: 'linked',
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
  return (
    <ShellGate>
      <Content />
    </ShellGate>
  );
}
const renderGate = () => renderKit(<Harness />);

beforeEach(() => {
  mockPathname = '/today';
  mockParams = {};
  mockShell = shell();
});

describe('ShellGate', () => {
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

  it('never mounts a foreign gym’s route, and sends the member to their workspace', async () => {
    mockPathname = `/gym/${OTHER_GYM}/money`;
    await renderGate();
    expect(screen.queryByTestId('content')).toBeNull();
    expect(mounted).not.toHaveBeenCalled();
    expect(mockReplace).toHaveBeenCalledWith('/today');
    expect(screen.getByText(t('checkingAccess'))).toBeOnTheScreen();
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

  it('carries the memberId a record route names into the check', async () => {
    mockPathname = `/gym/${GYM}/member`;
    mockParams = { memberId: '44444444-4444-4444-8444-444444444444' };
    mockShell = shell({ gyms: ready({ roles: new Map(), linked: new Map([[GYM, MEMBER]]) }) });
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
});

describe('linkFor', () => {
  it('adds the memberId to the path, encoded, and ignores anything else', () => {
    expect(linkFor('/gym/x/member', 'abc')).toBe('/gym/x/member?memberId=abc');
    expect(linkFor('/gym/x/member', ['a', 'b'])).toBe('/gym/x/member?memberId=a');
    expect(linkFor('/today', undefined)).toBe('/today');
    expect(linkFor('/x', 'a&b=c')).toBe('/x?memberId=a%26b%3Dc');
  });
});
