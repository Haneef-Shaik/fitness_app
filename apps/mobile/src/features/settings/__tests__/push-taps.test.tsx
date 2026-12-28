/** A pressed push opens its screen, once; a push that arrives while the app is open is shown. Reminders are left alone. */
import { render } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { PushTaps } from '../PushTaps';

const mockPush = jest.fn();
let mockNavigator: { key: string } | undefined;
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
  useRootNavigationState: () => mockNavigator,
}));
jest.mock('@/lib/supabase', () => ({ requireBackend: jest.fn() }));
let mockResponse: unknown = null;
const mockClear = jest.fn();
const mockDismiss = jest.fn(async () => {});
type Handler = { handleNotification: (n: unknown) => Promise<Record<string, boolean>> };
const mockSetHandler = jest.fn((_handler: Handler | null) => {});
jest.mock('expo-notifications', () => ({
  useLastNotificationResponse: () => mockResponse,
  clearLastNotificationResponse: () => mockClear(),
  dismissAllNotificationsAsync: () => mockDismiss(),
  setNotificationHandler: (handler: Handler | null) => mockSetHandler(handler),
  DEFAULT_ACTION_IDENTIFIER: 'default',
}));

const ANALYSIS = '70000000-0000-4000-8000-000000000001';
const notification = (data: unknown) => ({ request: { content: { data } } });
const pressed = (data: unknown, actionIdentifier = 'default') => ({
  actionIdentifier,
  notification: notification(data),
});

const platform = Platform.OS;
beforeEach(() => {
  process.env.EXPO_PUBLIC_PUSH_ENABLED = '1';
  Platform.OS = 'android';
  mockNavigator = { key: 'root' };
  mockResponse = null;
  mockPush.mockClear();
  mockClear.mockClear();
  mockSetHandler.mockClear();
});
afterEach(() => {
  delete process.env.EXPO_PUBLIC_PUSH_ENABLED;
  Platform.OS = platform;
});

it.each([
  ['notifications', '/notifications'],
  [`food/analysis/${ANALYSIS}`, { pathname: '/food-ai-analysis', params: { id: ANALYSIS } }],
  ['account/exports', '/settings'],
])('a pressed push to %s opens its screen and is then forgotten', async (destination, route) => {
  mockResponse = pressed({ destination });
  await render(<PushTaps />);
  expect(mockPush.mock.calls).toEqual([[route]]);
  expect(mockClear).toHaveBeenCalledTimes(1);
});

it.each([
  ['a workout reminder', { kind: 'workout_reminder', destination: 'today' }],
  ['an unknown screen', { destination: 'https://evil.example/x' }],
  ['no data', null],
])('%s opens nothing and is left alone', async (_label, data) => {
  mockResponse = pressed(data);
  await render(<PushTaps />);
  expect(mockPush).not.toHaveBeenCalled();
  expect(mockClear).not.toHaveBeenCalled();
});

it('waits for the navigator, because a screen asked for before it exists is lost', async () => {
  mockNavigator = undefined;
  mockResponse = pressed({ destination: 'notifications' });
  const view = await render(<PushTaps />);
  expect(mockPush).not.toHaveBeenCalled();
  expect(mockClear).not.toHaveBeenCalled();
  mockNavigator = { key: 'root' };
  await view.rerender(<PushTaps />);
  expect(mockPush.mock.calls).toEqual([['/notifications']]);
});

it('shows a push that arrives while the app is open, and nothing else', async () => {
  const view = await render(<PushTaps />);
  const handler = mockSetHandler.mock.calls[0]![0]!;
  expect(await handler.handleNotification(notification({ destination: 'notifications' }))).toEqual({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  });
  const reminder = await handler.handleNotification(notification({ kind: 'workout_reminder' }));
  expect(Object.values(reminder)).toEqual([false, false, false, false]);
  await view.unmount();
  expect(mockSetHandler).toHaveBeenLastCalledWith(null);
});

it('takes the account’s messages off the phone when its workspace closes, so the next account cannot read them', async () => {
  const view = await render(<PushTaps />);
  expect(mockDismiss).not.toHaveBeenCalled();
  await view.unmount();
  expect(mockDismiss).toHaveBeenCalledTimes(1);
  expect(mockClear).toHaveBeenCalledTimes(1);
});

it.each([
  ['a build without push', () => delete process.env.EXPO_PUBLIC_PUSH_ENABLED],
  ['the web', () => (Platform.OS = 'web')],
])('does nothing in %s', async (_label, set) => {
  set();
  mockResponse = pressed({ destination: 'notifications' });
  await render(<PushTaps />);
  expect(mockPush).not.toHaveBeenCalled();
  expect(mockSetHandler).not.toHaveBeenCalled();
});
