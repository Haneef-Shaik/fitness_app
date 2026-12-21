import { act, fireEvent, screen } from '@testing-library/react-native';
import { claimInvite, lookupInvite } from '@/data/gym-link-api';
import { setCurrentLocale, t, tf } from '@/lib/i18n';
import { renderKit } from '@/ui/__tests__/kit-harness';
import type { ShellValue } from '@/shell/ShellProvider';
import { GymJoinScreen, JOIN_WAIT_MS } from '../GymJoinScreen';

// The route host of the join flow (G18.app). A decline returns to where the member came from and changes nothing; a claim is
// followed by a fresh read of the account's gyms, and the card opens only once the gate can see the link (never a flash of
// "not found"), or the personal app after a bounded wait.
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
const mockBack = jest.fn();
let mockCanGoBack = true;
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: jest.fn(),
    replace: mockReplace,
    back: mockBack,
    canGoBack: () => mockCanGoBack,
  }),
  useLocalSearchParams: () => mockParams,
}));
let mockShell: ShellValue;
const mockListeners = new Set<() => void>();
jest.mock('@/shell/ShellProvider', () => {
  const { useEffect, useState } = jest.requireActual<typeof import('react')>('react');
  return {
    useShell: () => {
      const [, force] = useState(0);
      useEffect(() => {
        const listener = () => force((n) => n + 1);
        mockListeners.add(listener);
        return () => void mockListeners.delete(listener);
      }, []);
      return mockShell;
    },
  };
});
const setShell = async (next: ShellValue) => {
  mockShell = next;
  await act(async () => mockListeners.forEach((listener) => listener()));
};
jest.mock('@/data/gym-link-api', () => ({
  ...jest.requireActual('@/data/gym-link-api'),
  lookupInvite: jest.fn(),
  claimInvite: jest.fn(),
}));

const GYM = '11111111-1111-4111-8111-111111111111';
const MEMBER = '33333333-3333-4333-8333-333333333333';
const ready = <T,>(value: T) => ({ status: 'ready', value }) as const;
const refresh = jest.fn();
const shell = (linked: [string, string][] = []): ShellValue => ({
  userId: 'user-1',
  gyms: ready({ roles: new Map(), linked: new Map(linked) }),
  consent: ready(new Set()),
  entitlements: { status: 'unavailable' },
  gymTab: 'unlinked',
  gymPilotEnabled: true,
  getCurrentGymId: () => null,
  setCurrentGymId: jest.fn(),
  refresh,
});
const render = () => renderKit(<GymJoinScreen />);
const press = async (label: string) => {
  fireEvent.press(screen.getByText(label));
  await act(async () => {});
};
async function joined() {
  jest.mocked(lookupInvite).mockResolvedValue({
    status: 'valid',
    gymName: 'Iron Works',
    expiresAt: '2026-12-27T00:00:00+00:00',
  } as never);
  jest.mocked(claimInvite).mockResolvedValue({
    status: 'linked',
    gymId: GYM,
    memberId: MEMBER,
    gymName: 'Iron Works',
  } as never);
  const view = await render();
  fireEvent.changeText(screen.getByLabelText(t('joinCodeLabel')), 'ABCDEFGHJKLM');
  await press(t('joinContinue'));
  await press(tf('joinConfirm', { gym: 'Iron Works' }));
  return view;
}

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  setCurrentLocale('en');
  mockReplace.mockReset();
  mockBack.mockReset();
  refresh.mockReset();
  mockCanGoBack = true;
  mockParams = {};
  mockShell = shell();
  jest.mocked(lookupInvite).mockReset();
  jest.mocked(claimInvite).mockReset();
});
afterEach(() => jest.useRealTimers());

describe('GymJoinScreen', () => {
  it('"Not now" goes back and claims nothing', async () => {
    await render();
    await press(t('joinNotNow'));
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(claimInvite).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it('"Not now" with nowhere to go back to lands on personal Today', async () => {
    mockCanGoBack = false;
    await render();
    await press(t('joinNotNow'));
    expect(mockReplace).toHaveBeenCalledWith('/today');
  });

  it('a code from the link fills the field and is not sent', async () => {
    mockParams = { code: 'abcdefghjklm' };
    await render();
    expect(screen.getByLabelText(t('joinCodeLabel')).props.value).toBe('ABCD-EFGH-JKLM');
    expect(lookupInvite).not.toHaveBeenCalled();
  });

  it('opening the card refreshes the account’s gyms and waits until the link is seen before navigating', async () => {
    await joined();
    await press(t('joinOpenCard'));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(mockReplace).not.toHaveBeenCalled();
    expect(screen.getByText(t('loadingData'))).toBeOnTheScreen();
    await setShell(shell([[GYM, MEMBER]]));
    expect(mockReplace).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/gym/[gymId]/card',
      params: { gymId: GYM },
    });
  });

  it('Gym permissions opens the same way, on its own route', async () => {
    await joined();
    await press(t('permTitle'));
    await setShell(shell([[GYM, MEMBER]]));
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/gym/[gymId]/permissions',
      params: { gymId: GYM },
    });
  });

  it('if the link is not seen in time the member lands on the personal app, never on a dead screen', async () => {
    await joined();
    await press(t('joinOpenCard'));
    await act(async () => {
      jest.advanceTimersByTime(JOIN_WAIT_MS + 1);
    });
    expect(mockReplace).toHaveBeenCalledWith('/today');
  });

  it('a link already known to the gate (a second claim of the same code) opens the card at once', async () => {
    mockShell = shell([[GYM, MEMBER]]);
    await joined();
    await press(t('joinOpenCard'));
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/gym/[gymId]/card',
      params: { gymId: GYM },
    });
  });
});
