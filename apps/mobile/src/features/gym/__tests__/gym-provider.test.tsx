import { act, fireEvent, screen } from '@testing-library/react-native';
import { useEffect, useState } from 'react';
import { Text } from 'react-native';
import { renderKit, schemes } from '@/ui/__tests__/kit-harness';
import { setCurrentLocale, t } from '@/lib/i18n';
import type { ShellValue } from '@/shell/ShellProvider';
import { GymLoader, GymProvider, GymScreenGate, useGym } from '../GymProvider';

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
let mockGymId = GYM;
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ gymId: mockGymId }),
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

// G19.app, NF-04: the linked member's card, check-in and permissions never wait for `loadGym`; every other screen under the gym does.
describe('GymScreenGate: what a member screen does not wait for', () => {
  const linked = () => shellWith([], [[GYM, '33333333-3333-4333-8333-333333333333']]);
  let mounts = 0;
  function MemberScreen() {
    useEffect(() => {
      mounts += 1;
    }, []);
    return <Text testID="member-screen">card</Text>;
  }
  const under = (screenName: string, child: React.ReactElement) => (
    <GymLoader>
      <GymScreenGate screen={screenName}>{child}</GymScreenGate>
    </GymLoader>
  );
  beforeEach(() => {
    mockGymId = GYM;
    mounts = 0;
    mockLoadGym.mockReset();
    mockLoadGym.mockReturnValue(new Promise(() => {}));
    mockShell = linked();
  });

  it.each(['card', 'checkin', 'permissions'])(
    'the %s screen shows while the gym has not loaded, and no load is started for it',
    async (name) => {
      await renderKit(under(name, <MemberScreen />));
      expect(screen.getByTestId('member-screen')).toBeOnTheScreen();
      expect(screen.queryByText(t('loadingData'))).toBeNull();
      expect(mockLoadGym).not.toHaveBeenCalled();
    },
  );

  it('the card shows, with no error panel, when loadGym would fail', async () => {
    mockLoadGym.mockRejectedValue(new Error('Network request failed'));
    await renderKit(under('card', <MemberScreen />));
    expect(screen.getByTestId('member-screen')).toBeOnTheScreen();
    expect(screen.queryByText(t('errorTitle'))).toBeNull();
  });

  it.each(['loading', 'unavailable'] as const)(
    'with the gym access %s, a member linked on this phone still opens the card, and no staff screen',
    async (status) => {
      mockShell = {
        ...shellWith([]),
        gyms: { status },
        cachedLinked: new Map([[GYM, '33333333-3333-4333-8333-333333333333']]),
      };
      const view = await renderKit(under('card', <MemberScreen />));
      expect(screen.getByTestId('member-screen')).toBeOnTheScreen();
      view.unmount();
      await renderKit(under('members', <Probe />));
      expect(screen.queryByTestId('role')).toBeNull();
      expect(mockLoadGym).not.toHaveBeenCalled();
    },
  );

  it('with the access unreadable and nothing kept, the card shows the retry', async () => {
    mockShell = { ...shellWith([]), gyms: { status: 'unavailable' } };
    await renderKit(under('card', <MemberScreen />));
    expect(screen.getByText(t('errorTitle'))).toBeOnTheScreen();
    expect(screen.queryByTestId('member-screen')).toBeNull();
  });

  it('a link written with an upper-case gym id still opens the card', async () => {
    mockShell = shellWith([], [['abcdefab-cdef-4abc-8def-abcdefabcdef', 'm']]);
    mockGymId = 'ABCDEFAB-CDEF-4ABC-8DEF-ABCDEFABCDEF';
    await renderKit(under('card', <MemberScreen />));
    expect(screen.getByTestId('member-screen')).toBeOnTheScreen();
    expect(mockLoadGym).not.toHaveBeenCalled();
  });

  it('a gym load that fails for another screen leaves the card on screen', async () => {
    mockShell = shellWith([[GYM, 'owner']], [[GYM, 'm']]);
    mockLoadGym.mockRejectedValue(new Error('Network request failed'));
    await renderKit(
      <GymLoader>
        <GymScreenGate screen="card">
          <MemberScreen />
        </GymScreenGate>
        <GymScreenGate screen="(tabs)">
          <Probe />
        </GymScreenGate>
      </GymLoader>,
    );
    await act(async () => {});
    expect(mockLoadGym).toHaveBeenCalled();
    expect(screen.getByTestId('member-screen')).toBeOnTheScreen();
    expect(screen.getByText(t('errorTitle'))).toBeOnTheScreen();
  });

  it('a live answer without the link wins over anything kept', async () => {
    mockShell = {
      ...shellWith([]),
      cachedLinked: new Map([[GYM, '33333333-3333-4333-8333-333333333333']]),
    };
    await renderKit(under('card', <MemberScreen />));
    expect(screen.queryByTestId('member-screen')).toBeNull();
    expect(screen.getByText(t('gymUnavailableTitle'))).toBeOnTheScreen();
  });

  it('a screen that uses the gym shows the loading panel while the data is pending, and does not crash', async () => {
    await renderKit(under('receipt', <Probe />));
    expect(screen.getByText(t('loadingData'))).toBeOnTheScreen();
    expect(screen.queryByTestId('role')).toBeNull();
    expect(mockLoadGym).toHaveBeenCalledTimes(1);
  });

  it('pushing a gym screen after the card loads the gym then, and the card is not mounted again', async () => {
    mockLoadGym.mockResolvedValue({ gym: gymRow, plans: [] });
    function Two() {
      const [pushed, setPushed] = useState(false);
      return (
        <GymLoader>
          <GymScreenGate screen="card">
            <MemberScreen />
          </GymScreenGate>
          <Text onPress={() => setPushed(true)}>push</Text>
          {pushed && (
            <GymScreenGate screen="freezes">
              <Probe />
            </GymScreenGate>
          )}
        </GymLoader>
      );
    }
    await renderKit(<Two />);
    expect(mockLoadGym).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.press(screen.getByText('push'));
    });
    expect(await screen.findByTestId('gym')).toHaveTextContent('Iron Works');
    expect(mounts).toBe(1);
  });
});
