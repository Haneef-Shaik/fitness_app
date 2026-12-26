import { screen } from '@testing-library/react-native';
import type { ReactElement, ReactNode } from 'react';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { t } from '@/lib/i18n';
import type { ShellValue } from '@/shell/ShellProvider';
import GymLayout from '../../../app/gym/[gymId]/_layout';

// G19.app, NF-04: the layout itself, as the navigator calls it for each route under /gym/[gymId]. A member's own three screens open
// without the gym's data and ask for none; every other screen waits for it.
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
jest.mock('expo-crypto', () => ({ randomUUID: () => 'fixed-reference-id' }));

const GYM = '11111111-1111-4111-8111-111111111111';
let mockRoute = 'card';
type MockLayout = (props: { route: { name: string }; children: ReactNode }) => ReactElement;
jest.mock('expo-router', () => {
  const { Text: Label } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    Stack: ({ screenLayout }: { screenLayout: MockLayout }) =>
      screenLayout({ route: { name: mockRoute }, children: <Label testID="page">page</Label> }),
    useLocalSearchParams: () => ({ gymId: '11111111-1111-4111-8111-111111111111' }),
    useRouter: () => ({ replace: jest.fn(), push: jest.fn() }),
  };
});
let mockShell: ShellValue;
jest.mock('@/shell/ShellProvider', () => ({ useShell: () => mockShell }));
const mockLoadGym = jest.fn();
jest.mock('@/data/gym-api', () => ({ loadGym: (...args: unknown[]) => mockLoadGym(...args) }));

beforeEach(() => {
  mockLoadGym.mockReset().mockReturnValue(new Promise(() => {}));
  mockShell = {
    gyms: {
      status: 'ready',
      value: { roles: new Map([[GYM, 'owner']]), linked: new Map([[GYM, 'm']]) },
    },
    refresh: jest.fn(),
  } as unknown as ShellValue;
});

it.each(['card', 'checkin', 'permissions'])('%s opens at once and loads no gym', async (name) => {
  mockRoute = name;
  await renderKit(<GymLayout />);
  expect(screen.getByTestId('page')).toBeOnTheScreen();
  expect(mockLoadGym).not.toHaveBeenCalled();
});

it.each(['member', 'receipt', 'freezes', 'mark-visit', 'device-visits', 'payment'])(
  '%s waits for the gym',
  async (name) => {
    mockRoute = name;
    await renderKit(<GymLayout />);
    expect(screen.queryByTestId('page')).toBeNull();
    expect(screen.getByText(t('loadingData'))).toBeOnTheScreen();
    expect(mockLoadGym).toHaveBeenCalledTimes(1);
  },
);

it('the staff tab bar mounts at once for a confirmed role, and leaves the waiting to each tab', async () => {
  mockRoute = '(tabs)';
  await renderKit(<GymLayout />);
  expect(screen.getByTestId('page')).toBeOnTheScreen();
  expect(mockLoadGym).not.toHaveBeenCalled();
});

it.each([
  ['roles still loading', { status: 'loading' }],
  ['roles that cannot be read', { status: 'unavailable' }],
  [
    'a link but no role',
    { status: 'ready', value: { roles: new Map(), linked: new Map([[GYM, 'm']]) } },
  ],
])('the staff tab bar does not mount with %s', async (_, gyms) => {
  mockRoute = '(tabs)';
  mockShell = { ...mockShell, gyms } as ShellValue;
  await renderKit(<GymLayout />);
  expect(screen.queryByTestId('page')).toBeNull();
});
