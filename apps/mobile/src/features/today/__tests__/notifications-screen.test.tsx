/** B-04 notifications on the MB-7 inbox (SC-3 attempt 2): read/unread state, mark read, direct destinations, §19.3 states. */
import { act, fireEvent, screen } from '@testing-library/react-native';
import type { AppNotification } from '@fitlog/domain';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { t } from '@/lib/i18n';
import { InboxError, inboxClient, type InboxClient } from '@/data/notifications';
import { NotificationsScreen } from '../NotificationsScreen';
import { memberFixture, type MemberFixture } from '../../progress/__tests__/member-fixtures';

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
const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), push: mockPush, canGoBack: () => true, replace: jest.fn() }),
}));
let mockMember: MemberFixture = memberFixture();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

const EXPORT = '70000000-0000-4000-8000-000000000001';
const notice = (n: number, over: Partial<AppNotification> = {}): AppNotification => ({
  id: `80000000-0000-4000-8000-00000000000${n}`,
  kind: 'export_ready',
  destination: `account/export/${EXPORT}`,
  params: {},
  createdAt: `2026-12-0${n}T05:00:00.000Z`,
  read: false,
  readAt: null,
  revision: 1,
  ...over,
});

/** The inbox answers on a later turn, as the network does; `settle` lets it answer inside act. */
const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const settle = () => act(() => tick());

function fakeInbox(items: AppNotification[] = []) {
  let list = items;
  return {
    load: jest.fn(async () => {
      await tick();
      return { unread: list.filter((i) => !i.read).length, items: list };
    }),
    mark: jest.fn(async (id: string, read: boolean) => {
      list = list.map((i) =>
        i.id === id ? { ...i, read, readAt: read ? '2026-12-05T06:00:00.000Z' : null } : i,
      );
      return list.find((i) => i.id === id)!;
    }),
    markAll: jest.fn(async () => {
      const n = list.filter((i) => !i.read).length;
      list = list.map((i) => ({ ...i, read: true }));
      return n;
    }),
  } satisfies InboxClient;
}

beforeEach(() => {
  mockPush.mockClear();
  mockMember = memberFixture();
});

async function open(inbox: InboxClient) {
  await renderKit(<NotificationsScreen inbox={inbox} />);
  await settle();
}

describe('NotificationsScreen (B-04) on the MB-7 inbox', () => {
  it('shows a new member an empty inbox, with no made-up messages, and a way to reminder settings', async () => {
    await open(fakeInbox());
    expect(screen.getByText('No notifications yet')).toBeOnTheScreen();
    expect(screen.queryByText(/unread/)).toBeNull();
    fireEvent.press(screen.getByText('Reminder settings'));
    expect(mockPush).toHaveBeenCalledWith('/settings');
  });

  it('lists notices newest first with unread state in words, not colour alone', async () => {
    await open(
      fakeInbox([
        notice(4),
        notice(2, { kind: 'export_failed', destination: 'account/exports', read: true }),
      ]),
    );
    expect(screen.getByText('1 unread')).toBeOnTheScreen();
    const titles = screen.getAllByTestId(/^notice-title/).map((n) => n.props.children);
    expect(titles).toEqual(['Your data export is ready', 'Your data export couldn’t be built']);
    expect(screen.getAllByText('Unread')).toHaveLength(1);
  });

  it('opening an unread notice marks it read and goes to its destination', async () => {
    const inbox = fakeInbox([notice(4)]);
    await open(inbox);
    await act(async () => fireEvent.press(screen.getByText('Your data export is ready')));
    expect(inbox.mark).toHaveBeenCalledWith('80000000-0000-4000-8000-000000000004', true);
    expect(mockPush).toHaveBeenCalledWith('/settings');
    expect(screen.queryByText('Unread')).toBeNull();
  });

  it('marks a notice unread again, and all read at once', async () => {
    const inbox = fakeInbox([notice(4, { read: true }), notice(3), notice(2)]);
    await open(inbox);
    await act(async () => fireEvent.press(screen.getAllByText('Mark unread')[0]!));
    expect(inbox.mark).toHaveBeenCalledWith('80000000-0000-4000-8000-000000000004', false);
    expect(screen.getByText('3 unread')).toBeOnTheScreen();
    await act(async () => fireEvent.press(screen.getByText('Mark all read')));
    expect(inbox.markAll).toHaveBeenCalled();
    expect(screen.queryByText(/^\d+ unread$/)).toBeNull();
  });

  it('a notice with a destination the app does not know opens nothing', async () => {
    const inbox = fakeInbox([notice(4, { destination: 'account/export/not-a-uuid' as never })]);
    await open(inbox);
    await act(async () => fireEvent.press(screen.getByText('Your data export is ready')));
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('says the inbox needs a connection when it cannot load offline, and loads on retry', async () => {
    const inbox = fakeInbox([notice(4)]);
    inbox.load.mockImplementationOnce(async () => {
      await tick();
      throw new InboxError('offline');
    });
    await open(inbox);
    expect(screen.getByText('Notifications need a connection')).toBeOnTheScreen();
    await act(async () => fireEvent.press(screen.getByText('Retry')));
    await settle();
    expect(screen.getByText('Your data export is ready')).toBeOnTheScreen();
  });

  it('shows an error with a retry, never the server text', async () => {
    const list = jest
      .fn()
      .mockImplementationOnce(async () => {
        await tick();
        throw Object.assign(new Error('server words'), { code: 'XX000' });
      })
      .mockImplementation(async () => {
        await tick();
        return { unread: 0, items: [] };
      });
    const inbox = inboxClient({ list, mark: jest.fn(), markAll: jest.fn() });
    await open(inbox);
    expect(screen.getByText('Notifications couldn’t be loaded')).toBeOnTheScreen();
    expect(screen.queryByText(/server words/)).toBeNull();
    await act(async () => fireEvent.press(screen.getByText('Retry')));
    await settle();
    expect(screen.getByText('No notifications yet')).toBeOnTheScreen();
  });

  it('counts unread from the server’s total, not only the notices loaded', async () => {
    const inbox = fakeInbox([notice(4), notice(3)]);
    inbox.load.mockImplementationOnce(async () => {
      await tick();
      return { unread: 60, items: [notice(4), notice(3)] };
    });
    await open(inbox);
    expect(screen.getByText('60 unread')).toBeOnTheScreen();
    await act(async () => fireEvent.press(screen.getAllByText('Mark read')[0]!));
    expect(screen.getByText('59 unread')).toBeOnTheScreen();
    await act(async () => fireEvent.press(screen.getByText('Mark read')));
    expect(screen.getByText('58 unread')).toBeOnTheScreen();
    expect(screen.getByText('Mark all read')).toBeOnTheScreen();
    await act(async () => fireEvent.press(screen.getAllByText('Mark unread')[0]!));
    expect(screen.getByText('59 unread')).toBeOnTheScreen();
  });

  it('opening an unread notice whose mark fails stays put and says so', async () => {
    const inbox = fakeInbox([notice(4)]);
    inbox.mark.mockRejectedValueOnce(new InboxError('offline'));
    await open(inbox);
    await act(async () => fireEvent.press(screen.getByText('Your data export is ready')));
    expect(mockPush).not.toHaveBeenCalled();
    expect(
      screen.getByText('That didn’t save. Check your connection and try again.'),
    ).toBeOnTheScreen();
  });

  it('a failed mark-all keeps every notice unread and says so', async () => {
    const inbox = fakeInbox([notice(4), notice(3)]);
    inbox.markAll.mockRejectedValueOnce(new InboxError('offline'));
    await open(inbox);
    await act(async () => fireEvent.press(screen.getByText('Mark all read')));
    expect(
      screen.getByText('That didn’t save. Check your connection and try again.'),
    ).toBeOnTheScreen();
    expect(screen.getByText('2 unread')).toBeOnTheScreen();
  });

  it('keeps the loaded list when the phone goes offline and says when it was loaded', async () => {
    mockMember = memberFixture({ offline: true });
    await renderKit(<NotificationsScreen inbox={fakeInbox([notice(4)])} />);
    await settle();
    expect(screen.getByText('You are offline')).toBeOnTheScreen();
    expect(screen.getByText('Your data export is ready')).toBeOnTheScreen();
    expect(screen.getByText(/Last updated/)).toBeOnTheScreen();
  });

  it('a failed mark keeps the notice as it was and says so', async () => {
    const inbox = fakeInbox([notice(4)]);
    inbox.mark.mockRejectedValueOnce(new InboxError('offline'));
    await open(inbox);
    await act(async () => fireEvent.press(screen.getByText('Mark read')));
    expect(
      screen.getByText('That didn’t save. Check your connection and try again.'),
    ).toBeOnTheScreen();
    expect(screen.getByText('Unread')).toBeOnTheScreen();
  });
});

describe('a message from FitLog', () => {
  const written = { title: 'Gym closed on Monday', body: 'We open again on Tuesday.' };
  const message = (params: AppNotification['params']) =>
    notice(1, { kind: 'message', destination: 'notifications', params });

  it('is read in full in the inbox, and pressing it only marks it read', async () => {
    const inbox = fakeInbox([message(written)]);
    await open(inbox);
    expect(screen.getByText(written.title)).toBeTruthy();
    expect(screen.getByText(written.body)).toBeTruthy();
    fireEvent.press(screen.getByText(written.title));
    await settle();
    expect(inbox.mark).toHaveBeenCalledWith('80000000-0000-4000-8000-000000000001', true);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('without its words says only that there is one', async () => {
    await open(fakeInbox([message({})]));
    expect(screen.getByText(t('notificationMessage'))).toBeTruthy();
  });
});
