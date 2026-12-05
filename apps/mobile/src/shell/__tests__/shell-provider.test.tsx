import { act, render, screen } from '@testing-library/react-native';
import { AppState, Text } from 'react-native';
import { loadAcceptedConsent, loadGymAccess } from '../access';
import { ShellProvider, STALE_ACCESS_MS, useShell } from '../ShellProvider';

jest.mock('../access', () => ({
  ...jest.requireActual<typeof import('../access')>('../access'),
  loadGymAccess: jest.fn(),
  loadAcceptedConsent: jest.fn(),
}));
jest.mock('@/data/MemberProvider', () => ({ useMember: () => ({ profile: { id: 'user-1' } }) }));

const GYM = '11111111-1111-4111-8111-111111111111';
const loadGyms = jest.mocked(loadGymAccess);
const loadConsent = jest.mocked(loadAcceptedConsent);

function Probe() {
  const shell = useShell();
  return (
    <>
      <Text testID="gyms">{shell.gyms.status}</Text>
      <Text testID="consent">{shell.consent.status}</Text>
      <Text testID="entitlements">{shell.entitlements.status}</Text>
      <Text testID="tab">{shell.gymTab}</Text>
      <Text testID="refresh" onPress={shell.refresh}>
        refresh
      </Text>
    </>
  );
}
const text = (id: string) => screen.getByTestId(id).props.children as string;
const flush = () => act(async () => {});

let appStateListener: ((state: string) => void) | undefined;
beforeEach(() => {
  appStateListener = undefined;
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((
    _: string,
    cb: (s: string) => void,
  ) => {
    appStateListener = cb;
    return { remove: jest.fn() };
  }) as never);
  loadGyms.mockResolvedValue({ roles: new Map([[GYM, 'owner']]), linked: new Map() });
  loadConsent.mockResolvedValue(new Set(['terms']));
});

describe('ShellProvider', () => {
  it('starts loading, then holds the gym roles and accepted consent for the signed-in user', async () => {
    render(
      <ShellProvider gymPilotEnabled>
        <Probe />
      </ShellProvider>,
    );
    expect(text('gyms')).toBe('loading');
    await flush();
    expect(text('gyms')).toBe('ready');
    expect(text('consent')).toBe('ready');
    expect(loadGyms).toHaveBeenCalledWith('user-1');
  });

  it('reads entitlements as unavailable until the paywall supplies them: routes needing one are denied', async () => {
    render(
      <ShellProvider>
        <Probe />
      </ShellProvider>,
    );
    await flush();
    expect(text('entitlements')).toBe('unavailable');
  });

  it('hides the Gym tab with the pilot off and shows Join gym with it on and no link', async () => {
    const off = render(
      <ShellProvider gymPilotEnabled={false}>
        <Probe />
      </ShellProvider>,
    );
    await flush();
    expect(text('tab')).toBe('hidden');
    off.unmount();
    render(
      <ShellProvider gymPilotEnabled>
        <Probe />
      </ShellProvider>,
    );
    await flush();
    expect(text('tab')).toBe('unlinked');
  });

  it('is unavailable when the first read fails, so gym routes fail closed', async () => {
    loadGyms.mockRejectedValue(new Error('offline'));
    render(
      <ShellProvider gymPilotEnabled>
        <Probe />
      </ShellProvider>,
    );
    await flush();
    expect(text('gyms')).toBe('unavailable');
    expect(text('tab')).toBe('linked');
  });

  it('keeps the last good roles when a later refresh fails, so a flaky connection does not lock staff out', async () => {
    render(
      <ShellProvider>
        <Probe />
      </ShellProvider>,
    );
    await flush();
    loadGyms.mockRejectedValue(new Error('offline'));
    act(() => screen.getByTestId('refresh').props.onPress());
    await flush();
    expect(text('gyms')).toBe('ready');
  });

  it('drops the last good roles once they are older than the grace period', async () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    render(
      <ShellProvider>
        <Probe />
      </ShellProvider>,
    );
    await flush();
    now.mockReturnValue(1_000_000 + STALE_ACCESS_MS + 1);
    loadGyms.mockRejectedValue(new Error('offline'));
    act(() => screen.getByTestId('refresh').props.onPress());
    await flush();
    expect(text('gyms')).toBe('unavailable');
    now.mockRestore();
  });

  it('keeps the roles for a failure just inside the grace period', async () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    render(
      <ShellProvider>
        <Probe />
      </ShellProvider>,
    );
    await flush();
    now.mockReturnValue(1_000_000 + STALE_ACCESS_MS - 1);
    loadGyms.mockRejectedValue(new Error('offline'));
    act(() => screen.getByTestId('refresh').props.onPress());
    await flush();
    expect(text('gyms')).toBe('ready');
    now.mockRestore();
  });

  it.each([{ status: 401 }, { status: 403 }, { code: 'PGRST301' }, { code: '42501' }])(
    'never keeps the last good roles past an auth failure (%o)',
    async (failure) => {
      render(
        <ShellProvider>
          <Probe />
        </ShellProvider>,
      );
      await flush();
      loadGyms.mockRejectedValue(failure);
      act(() => screen.getByTestId('refresh').props.onPress());
      await flush();
      expect(text('gyms')).toBe('unavailable');
    },
  );

  it('never carries consent across a failure: a withdrawal must not be masked by an old acceptance', async () => {
    render(
      <ShellProvider>
        <Probe />
      </ShellProvider>,
    );
    await flush();
    expect(text('consent')).toBe('ready');
    loadConsent.mockRejectedValue(new Error('offline'));
    act(() => screen.getByTestId('refresh').props.onPress());
    await flush();
    expect(text('consent')).toBe('unavailable');
  });

  it('ignores a response that arrives after the provider unmounted', async () => {
    let resolveGyms: (value: Awaited<ReturnType<typeof loadGymAccess>>) => void = () => {};
    loadGyms.mockReturnValue(new Promise((resolve) => (resolveGyms = resolve)));
    const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
    const view = render(
      <ShellProvider>
        <Probe />
      </ShellProvider>,
    );
    view.unmount();
    await act(async () => resolveGyms({ roles: new Map(), linked: new Map() }));
    expect(errors).not.toHaveBeenCalled();
  });

  it('lets a newer refresh win over an older response that lands late', async () => {
    const pending: Array<(v: Awaited<ReturnType<typeof loadGymAccess>>) => void> = [];
    loadGyms.mockImplementation(() => new Promise((resolve) => pending.push(resolve)));
    render(
      <ShellProvider gymPilotEnabled>
        <Probe />
      </ShellProvider>,
    );
    act(() => screen.getByTestId('refresh').props.onPress());
    await act(async () => pending[1]({ roles: new Map(), linked: new Map([[GYM, 'm1']]) }));
    await act(async () => pending[0]({ roles: new Map(), linked: new Map() }));
    expect(text('tab')).toBe('linked');
  });

  it('removes its app-state listener on unmount', async () => {
    const remove = jest.fn();
    jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove } as never);
    const view = render(
      <ShellProvider>
        <Probe />
      </ShellProvider>,
    );
    await flush();
    view.unmount();
    expect(remove).toHaveBeenCalled();
  });

  it('applies a revocation: a refresh that succeeds replaces the roles', async () => {
    render(
      <ShellProvider gymPilotEnabled>
        <Probe />
      </ShellProvider>,
    );
    await flush();
    expect(text('tab')).toBe('unlinked');
    loadGyms.mockResolvedValue({ roles: new Map(), linked: new Map([[GYM, 'm1']]) });
    act(() => screen.getByTestId('refresh').props.onPress());
    await flush();
    expect(loadGyms).toHaveBeenCalledTimes(2);
    expect(text('tab')).toBe('linked');
  });

  it('looks again when the app returns to the foreground', async () => {
    render(
      <ShellProvider>
        <Probe />
      </ShellProvider>,
    );
    await flush();
    act(() => appStateListener?.('background'));
    expect(loadGyms).toHaveBeenCalledTimes(1);
    act(() => appStateListener?.('active'));
    await flush();
    expect(loadGyms).toHaveBeenCalledTimes(2);
  });

  it('refuses to be used outside the provider', () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(<Probe />)).toThrow(/ShellProvider/);
  });
});
