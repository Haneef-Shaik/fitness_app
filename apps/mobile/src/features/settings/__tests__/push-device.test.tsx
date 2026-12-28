/** PL-6: this phone registers for push only with permission already granted; with it denied, the inbox still works. */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AppState, Platform, type AppStateStatus } from 'react-native';
import type { AppNotification } from '@fitlog/domain';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { type InboxClient } from '@/data/notifications';
import { t } from '@/lib/i18n';
import { NotificationsScreen } from '@/features/today/NotificationsScreen';
import { memberFixture, type MemberFixture } from '../../progress/__tests__/member-fixtures';
import { signOutAndForget } from '@/features/auth/session-actions';
import { pushDeps, releasePushDevice, syncPushDevice, type PushDeps } from '../push-device';
import { PushUpkeep } from '../PushUpkeep';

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
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('expo-router', () => ({
  useRouter: () => ({
    back: jest.fn(),
    push: jest.fn(),
    canGoBack: () => true,
    replace: jest.fn(),
  }),
}));
let mockMember: MemberFixture = memberFixture();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));
const mockRpc = jest.fn(async () => ({ data: true, error: null as unknown }));
jest.mock('@/lib/supabase', () => ({ requireBackend: () => ({ rpc: mockRpc }) }));
const mockPermissions = jest.fn(async () => ({ status: 'denied', canAskAgain: false }));
const mockExpoToken = jest.fn(async () => ({ data: 'ExponentPushToken[device-000001]' }));
const mockRequest = jest.fn();
const mockDeviceUnregister = jest.fn(async () => {});
jest.mock('@/data/cache', () => ({ openCache: jest.fn() }));
jest.mock('expo-notifications', () => ({
  getPermissionsAsync: () => mockPermissions(),
  requestPermissionsAsync: () => mockRequest(),
  getExpoPushTokenAsync: (options: unknown) => mockExpoToken.apply(null, [options] as never),
  unregisterForNotificationsAsync: () => mockDeviceUnregister(),
  setNotificationChannelAsync: jest.fn(async () => ({})),
  AndroidImportance: { HIGH: 6 },
  AndroidNotificationVisibility: { PRIVATE: 2 },
}));

const TOKEN = 'ExponentPushToken[device-000001]';
function fake(status: 'granted' | 'denied' | 'undetermined', over: Partial<PushDeps> = {}) {
  const calls = {
    permissions: jest.fn(async () => ({ status })),
    token: jest.fn(async () => ({ data: TOKEN })),
    register: jest.fn(async () => {}),
    unregister: jest.fn(async () => {}),
    deviceUnregister: jest.fn(async () => {}),
    channel: jest.fn(async (_id: string, _channel: unknown) => ({})),
  };
  const deps: PushDeps = {
    enabled: true,
    platform: 'android',
    projectId: 'project-1',
    api: {
      getPermissionsAsync: calls.permissions,
      getExpoPushTokenAsync: calls.token,
      unregisterForNotificationsAsync: calls.deviceUnregister,
      setNotificationChannelAsync: calls.channel,
    },
    port: { register: calls.register, unregister: calls.unregister },
    ...over,
  };
  return { deps, calls };
}
const touched = (calls: ReturnType<typeof fake>['calls']) =>
  Object.values(calls).reduce((sum, call) => sum + call.mock.calls.length, 0);

describe('syncPushDevice', () => {
  it('registers this phone when notifications are allowed', async () => {
    const { deps, calls } = fake('granted');
    await expect(syncPushDevice(deps)).resolves.toBe('registered');
    expect(calls.token).toHaveBeenCalledWith({ projectId: 'project-1' });
    expect(calls.register).toHaveBeenCalledWith(TOKEN, 'android');
    expect(calls.unregister).not.toHaveBeenCalled();
  });

  it('makes the channel the server names before it registers: without it a push would use a fallback that is not private', async () => {
    const { deps, calls } = fake('granted');
    await syncPushDevice(deps);
    expect(calls.channel).toHaveBeenCalledWith(
      'fitlog-messages',
      // Private: a phone set to hide sensitive content shows no words of it on the lock screen.
      expect.objectContaining({ name: t('pushChannel'), lockscreenVisibility: 2 }),
    );
    expect(calls.channel.mock.invocationCallOrder[0]!).toBeLessThan(
      calls.register.mock.invocationCallOrder[0]!,
    );
    const iphone = fake('granted', { platform: 'ios' });
    await syncPushDevice(iphone.deps);
    expect(iphone.calls.channel).not.toHaveBeenCalled();
    expect(iphone.calls.register).toHaveBeenCalledWith(TOKEN, 'ios');
  });

  it.each(['denied', 'undetermined'] as const)(
    'when notifications are %s it asks for no token and removes the phone’s registration',
    async (status) => {
      const { deps, calls } = fake(status);
      await expect(syncPushDevice(deps)).resolves.toBe('denied');
      expect(calls.token).not.toHaveBeenCalled();
      expect(calls.register).not.toHaveBeenCalled();
      expect(calls.unregister).toHaveBeenCalledTimes(1);
    },
  );

  it('does nothing at all in a build without push, or on the web', async () => {
    for (const over of [{ enabled: false }, { platform: 'web' }]) {
      const { deps, calls } = fake('granted', over);
      await expect(syncPushDevice(deps)).resolves.toBe('disabled');
      expect(touched(calls)).toBe(0);
    }
  });

  it('a phone that cannot get a token (no push credentials in the build) registers nothing', async () => {
    const noProject = fake('granted', { projectId: undefined });
    await expect(syncPushDevice(noProject.deps)).resolves.toBe('unavailable');
    expect(noProject.calls.token).not.toHaveBeenCalled();
    const failing = fake('granted');
    failing.calls.token.mockRejectedValueOnce(new Error('FirebaseApp is not initialized'));
    await expect(syncPushDevice(failing.deps)).resolves.toBe('unavailable');
    expect(failing.calls.register).not.toHaveBeenCalled();
  });

  it('reports a registration the server refused to the caller', async () => {
    const { deps, calls } = fake('granted');
    calls.register.mockRejectedValueOnce(new Error('offline'));
    await expect(syncPushDevice(deps)).rejects.toThrow('offline');
  });
});

describe('signing out', () => {
  it('unregisters the phone itself as well as the account’s record, even when the server cannot be reached', async () => {
    const { deps, calls } = fake('granted');
    calls.unregister.mockRejectedValueOnce(new Error('offline'));
    await releasePushDevice(deps);
    expect(calls.unregister).toHaveBeenCalledTimes(1);
    expect(calls.deviceUnregister).toHaveBeenCalledTimes(1);
  });

  it('does nothing in a build without push, and never throws', async () => {
    const off = fake('granted', { enabled: false });
    await releasePushDevice(off.deps);
    expect(touched(off.calls)).toBe(0);
    const failing = fake('granted');
    failing.calls.deviceUnregister.mockRejectedValueOnce(new Error('offline'));
    await expect(releasePushDevice(failing.deps)).resolves.toBeUndefined();
  });

  it('the app’s sign-out releases the phone', async () => {
    process.env.EXPO_PUBLIC_PUSH_ENABLED = '1';
    await signOutAndForget('70000000-0000-4000-8000-000000000009');
    expect(mockDeviceUnregister).toHaveBeenCalledTimes(1);
    expect(mockRpc).toHaveBeenCalledWith('push_device_unregister_v1');
    delete process.env.EXPO_PUBLIC_PUSH_ENABLED;
    mockRpc.mockClear();
  });
});

describe('the app’s own wiring', () => {
  const flag = process.env.EXPO_PUBLIC_PUSH_ENABLED;
  afterEach(() => {
    process.env.EXPO_PUBLIC_PUSH_ENABLED = flag;
    if (flag === undefined) delete process.env.EXPO_PUBLIC_PUSH_ENABLED;
    mockRpc.mockClear();
  });

  it('is off unless the build sets EXPO_PUBLIC_PUSH_ENABLED=1', () => {
    delete process.env.EXPO_PUBLIC_PUSH_ENABLED;
    expect(pushDeps().enabled).toBe(false);
    process.env.EXPO_PUBLIC_PUSH_ENABLED = '1';
    expect(pushDeps().enabled).toBe(true);
    expect(pushDeps().platform).toBe(Platform.OS);
  });

  it('asks the phone for its token with the project id, once permission is granted', async () => {
    process.env.EXPO_PUBLIC_PUSH_ENABLED = '1';
    mockPermissions.mockResolvedValueOnce({ status: 'granted', canAskAgain: true });
    await expect(syncPushDevice({ ...pushDeps(), platform: 'android' })).resolves.toBe(
      pushDeps().projectId ? 'registered' : 'unavailable',
    );
  });

  it('registers and unregisters through the two RPCs, and reports their errors', async () => {
    const { port } = pushDeps();
    await port.register(TOKEN, 'android');
    expect(mockRpc).toHaveBeenLastCalledWith('push_device_register_v1', {
      p_token: TOKEN,
      p_platform: 'android',
    });
    await port.unregister();
    expect(mockRpc).toHaveBeenLastCalledWith('push_device_unregister_v1');
    mockRpc.mockResolvedValueOnce({ data: false, error: new Error('refused') });
    await expect(port.register(TOKEN, 'android')).rejects.toThrow('refused');
  });
});

describe('PushUpkeep', () => {
  let listener: ((state: AppStateStatus) => void) | null = null;
  const remove = jest.fn();
  beforeEach(() => {
    listener = null;
    remove.mockReset();
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
      listener = handler as (state: AppStateStatus) => void;
      return { remove } as unknown as ReturnType<typeof AppState.addEventListener>;
    });
  });

  it('syncs when the signed-in app starts and on every return, never throwing, and stops on sign-out', async () => {
    const sync = jest
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue('registered');
    const view = render(<PushUpkeep sync={sync} />);
    await act(async () => {});
    expect(sync).toHaveBeenCalledTimes(1);
    await act(async () => listener?.('background'));
    expect(sync).toHaveBeenCalledTimes(1);
    await act(async () => listener?.('active'));
    expect(sync).toHaveBeenCalledTimes(2);
    view.unmount();
    expect(remove).toHaveBeenCalledTimes(1);
  });
});

const notice: AppNotification = {
  id: '80000000-0000-4000-8000-000000000001',
  kind: 'export_ready',
  destination: 'account/export/70000000-0000-4000-8000-000000000001',
  params: {},
  createdAt: '2026-12-01T05:00:00.000Z',
  read: false,
  readAt: null,
  revision: 1,
};

describe('with notifications denied', () => {
  it('registers no phone, asks for nothing, and the in-app inbox still lists and marks the notice', async () => {
    process.env.EXPO_PUBLIC_PUSH_ENABLED = '1';
    mockMember = memberFixture();
    const inbox = {
      load: jest.fn(async () => ({ unread: 1, items: [notice] })),
      mark: jest.fn(async () => ({ ...notice, read: true, readAt: notice.createdAt })),
      markAll: jest.fn(async () => 1),
    } satisfies InboxClient;
    await expect(syncPushDevice(pushDeps())).resolves.toBe('denied');
    expect(mockExpoToken).not.toHaveBeenCalled();
    expect(mockRequest).not.toHaveBeenCalled();
    expect(mockRpc).not.toHaveBeenCalledWith('push_device_register_v1', expect.anything());
    await renderKit(<NotificationsScreen inbox={inbox} />);
    await act(async () => {});
    expect(screen.getByTestId(`notice-title-${notice.id}`)).toBeTruthy();
    fireEvent.press(screen.getByText('Mark read'));
    await act(async () => {});
    expect(inbox.mark).toHaveBeenCalledWith(notice.id, true);
    delete process.env.EXPO_PUBLIC_PUSH_ENABLED;
  });
});
