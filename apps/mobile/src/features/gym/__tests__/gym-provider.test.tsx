import { act, fireEvent, screen } from '@testing-library/react-native';
import { useEffect, useState } from 'react';
import { Text } from 'react-native';
import { renderKit, schemes } from '@/ui/__tests__/kit-harness';
import { setCurrentLocale, t } from '@/lib/i18n';
import type { ShellValue } from '@/shell/ShellProvider';
import { GymProvider, useGym } from '../GymProvider';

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
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ gymId: GYM }),
  useRouter: () => ({ replace: jest.fn(), push: jest.fn() }),
}));

let mockShell: ShellValue;
jest.mock('@/shell/ShellProvider', () => ({ useShell: () => mockShell }));

const mockLoadGym = jest.fn();
jest.mock('@/data/gym-api', () => ({ loadGym: (...args: unknown[]) => mockLoadGym(...args) }));

const ready = <T,>(value: T) => ({ status: 'ready', value }) as const;
const refresh = jest.fn();
function shellWith(roles: [string, string][], linked: [string, string][] = []): ShellValue {
  return {
    userId: 'user-1',
    gyms: ready({ roles: new Map(roles), linked: new Map(linked) }),
    consent: ready(new Set()),
    entitlements: { status: 'unavailable' },
    gymTab: 'linked',
    gymPilotEnabled: true,
    getCurrentGymId: () => null,
    setCurrentGymId: () => {},
    refresh,
  };
}
const gymRow = { id: GYM, name: 'Iron Works', timezone: 'Asia/Kolkata' };

function Probe() {
  const { role, can, gym } = useGym();
  return (
    <>
      <Text testID="role">{role}</Text>
      <Text testID="gym">{gym.name}</Text>
      <Text testID="plans">{String(can('plan.manage'))}</Text>
      <Text testID="issue">{String(can('membership.issue'))}</Text>
      <Text testID="pay">{String(can('payment.record'))}</Text>
    </>
  );
}
// The mocked shell is not reactive, so the wrapper re-renders the provider to read what changed.
const mockRerenders = new Set<() => void>();
const bump = () => mockRerenders.forEach((rerender) => rerender());
function Reactive() {
  const [, set] = useState(0);
  useEffect(() => {
    const rerender = () => set((n) => n + 1);
    mockRerenders.add(rerender);
    return () => {
      mockRerenders.delete(rerender);
    };
  }, []);
  return (
    <GymProvider>
      <Probe />
    </GymProvider>
  );
}
const tree = <Reactive />;

beforeEach(() => {
  setCurrentLocale('en');
  mockLoadGym.mockResolvedValue({ gym: gymRow, plans: [] });
  mockShell = shellWith([[GYM, 'owner']]);
});

describe('GymProvider: the role comes from the shell, the one the route gate admitted', () => {
  it.each([
    ['owner', 'owner', 'true', 'true', 'true'],
    ['manager', 'manager', 'true', 'true', 'true'],
    ['front_desk', 'front_desk', 'false', 'false', 'true'],
  ])('%s: offers only what the matrix allows', async (raw, role, plans, issue, pay) => {
    mockShell = shellWith([[GYM, raw]]);
    await renderKit(tree);
    expect(await screen.findByTestId('role')).toHaveTextContent(role);
    expect(screen.getByTestId('plans')).toHaveTextContent(plans);
    expect(screen.getByTestId('issue')).toHaveTextContent(issue);
    expect(screen.getByTestId('pay')).toHaveTextContent(pay);
  });

  it('a linked member is a member and may do no staff action', async () => {
    mockShell = shellWith([], [[GYM, '33333333-3333-4333-8333-333333333333']]);
    await renderKit(tree);
    expect(await screen.findByTestId('role')).toHaveTextContent('member');
    for (const id of ['plans', 'issue', 'pay']) {
      expect(screen.getByTestId(id)).toHaveTextContent('false');
    }
  });

  it('a retired trainer row is no role: the gym shows as unavailable, never as staff', async () => {
    mockShell = shellWith([[GYM, 'trainer']]);
    await renderKit(tree);
    expect(await screen.findByText(t('gymUnavailableTitle'))).toBeOnTheScreen();
    expect(screen.queryByTestId('role')).toBeNull();
    // No role here, no request.
    expect(mockLoadGym).not.toHaveBeenCalled();
  });

  it('drops the gym screen the moment the role is revoked, with no reload', async () => {
    await renderKit(tree);
    expect(await screen.findByTestId('plans')).toHaveTextContent('true');
    mockShell = shellWith([]);
    await act(async () => {
      bump();
    });
    expect(screen.queryByTestId('plans')).toBeNull();
    expect(screen.getByText(t('gymUnavailableTitle'))).toBeOnTheScreen();
  });

  it('a role downgraded to front desk loses the manager actions on the next render', async () => {
    await renderKit(tree);
    expect(await screen.findByTestId('plans')).toHaveTextContent('true');
    mockShell = shellWith([[GYM, 'front_desk']]);
    await act(async () => {
      bump();
    });
    expect(screen.getByTestId('plans')).toHaveTextContent('false');
    expect(screen.getByTestId('role')).toHaveTextContent('front_desk');
  });
});

describe('GymProvider: the §19.3 states', () => {
  it('shows loading while the shell reads the account’s gyms', async () => {
    mockShell = { ...shellWith([]), gyms: { status: 'loading' } };
    await renderKit(tree);
    expect(screen.getByText(t('loadingData'))).toBeOnTheScreen();
  });

  it('shows a retry, in plain words, when the account’s gyms cannot be read', async () => {
    mockShell = { ...shellWith([]), gyms: { status: 'unavailable' } };
    await renderKit(tree);
    expect(screen.getByText(t('errorTitle'))).toBeOnTheScreen();
    fireEvent.press(screen.getByText(t('tryAgain')));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('never prints the raw error message when the gym fails to load, and retries', async () => {
    mockLoadGym.mockRejectedValueOnce(new Error('relation "gyms" does not exist (PGRST205)'));
    await renderKit(tree);
    expect(await screen.findByText(t('errorTitle'))).toBeOnTheScreen();
    expect(screen.queryByText(/PGRST205|relation/)).toBeNull();
    expect(screen.getByText(/FL-[0-9A-F]{8}/)).toBeOnTheScreen();
    await act(async () => {
      fireEvent.press(screen.getByText(t('tryAgain')));
    });
    expect(await screen.findByTestId('gym')).toHaveTextContent('Iron Works');
  });

  it('tells a dropped connection from any other failure', async () => {
    mockLoadGym.mockRejectedValueOnce(new Error('Network request failed'));
    await renderKit(tree);
    expect(await screen.findByText(t('errorConnectionBody'))).toBeOnTheScreen();
  });

  it.each(['en', 'hi'] as const)('is complete in %s, in both themes', async (locale) => {
    setCurrentLocale(locale);
    for (const scheme of schemes) {
      mockShell = shellWith([[GYM, 'trainer']]);
      const view = await renderKit(tree, { scheme });
      expect(screen.getByText(t('gymUnavailableTitle'))).toBeOnTheScreen();
      expect(screen.getByText(t('gymUnavailableBody'))).toBeOnTheScreen();
      view.unmount();
    }
  });
});
