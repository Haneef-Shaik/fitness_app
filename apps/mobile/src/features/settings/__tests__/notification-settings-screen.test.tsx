/**
 * K-06 notifications: only choices the backend keeps; reminders follow the chosen days and time; the permission is
 * asked once, after a primer, and a denial leaves every choice usable with a way to the system settings.
 */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { SettingsFailure } from '../account-api';
import { NotificationSettingsScreen } from '../NotificationSettingsScreen';
import {
  expectNoSupportReference,
  expectSupportReference,
  memberFixture,
} from './settings-fixtures';

jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 411, height: 914, scale: 2.625, fontScale: 1 })),
}));
const mockStorage = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (key: string) => mockStorage.get(key) ?? null),
  setItem: jest.fn(async (key: string, value: string) => void mockStorage.set(key, value)),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), push: jest.fn(), canGoBack: () => true }),
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000042' }));
const mockLoad = jest.fn();
const mockSave = jest.fn();
jest.mock('../account-api', () => ({
  ...jest.requireActual('../account-api'),
  loadPreferences: (...args: unknown[]) => mockLoad(...args),
  savePreferences: (...args: unknown[]) => mockSave(...args),
}));
const mockApply = jest.fn();
jest.mock('../reminder-sync', () => ({
  applyReminders: (...args: unknown[]) => mockApply(...args),
}));
const mockSyncPush = jest.fn();
jest.mock('../push-device', () => ({ syncPushDevice: () => mockSyncPush() }));
const mockGateway = {
  check: jest.fn(),
  request: jest.fn(),
  openSettings: jest.fn(async () => {}),
};
jest.mock('../device-notifier', () => ({ notificationGateway: () => mockGateway }));
let mockMember = memberFixture();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

beforeEach(() => {
  mockMember = memberFixture();
  mockStorage.clear();
  mockLoad.mockReset();
  mockSave.mockReset().mockImplementation(async (update: object) => update);
  mockApply.mockReset().mockResolvedValue('scheduled');
  mockSyncPush.mockReset().mockResolvedValue('registered');
  mockGateway.check.mockReset().mockResolvedValue('granted');
  mockGateway.request.mockReset();
  mockGateway.openSettings.mockClear();
});

const flush = () => act(async () => {});
const press = (role: 'switch' | 'checkbox', name: RegExp | string) =>
  act(async () => fireEvent.press(screen.getByRole(role, { name })));
const time = () => screen.getByLabelText('Time (24-hour, like 18:30)');
const type = (text: string) => act(async () => fireEvent.changeText(time(), text));
const day = (name: string) => screen.getByRole('checkbox', { name });

describe('NotificationSettingsScreen (K-06)', () => {
  it('shows only the notification choices FitLog keeps, from the saved preferences', async () => {
    mockLoad.mockResolvedValueOnce({
      reminderDays: [1, 3],
      reminderTime: '18:30',
      notifications: { restTimer: false },
    });
    await renderKit(<NotificationSettingsScreen />);
    await flush();
    expect(screen.getByRole('switch', { name: /^Workout reminder/ })).toBeChecked();
    expect(screen.getByRole('switch', { name: /^Rest timer alert/ })).not.toBeChecked();
    expect(screen.getByRole('switch', { name: /^Messages from your gym/ })).toBeChecked();
    expect(day('Mon')).toBeChecked();
    expect(day('Tue')).not.toBeChecked();
    expect(day('Wed')).toBeChecked();
    expect(screen.getByLabelText('Time (24-hour, like 18:30)').props.value).toBe('18:30');
    expect(screen.queryByRole('switch', { name: /missed/i })).toBeNull();
    expect(screen.queryByText(/Meal reminders|Weigh-in|Quiet hours|New records/)).toBeNull();
    expect(screen.getAllByRole('switch')).toHaveLength(3);
  });

  it('saves each change as it is made, with no button, then brings this phone’s reminders in line', async () => {
    mockLoad.mockResolvedValueOnce({ reminderDays: [1], reminderTime: '07:00' });
    await renderKit(<NotificationSettingsScreen />);
    await flush();
    expect(screen.queryByRole('button', { name: /^Save/ })).toBeNull();
    expect(screen.getByText('Changes are saved as you make them.')).toBeOnTheScreen();
    const on = { workoutReminders: true, restTimer: true, gymUpdates: true };
    await press('checkbox', 'Fri');
    expect(mockSave).toHaveBeenLastCalledWith({ reminderDays: [1, 5], notifications: on });
    expect(mockApply).toHaveBeenLastCalledWith(
      { reminderDays: [1, 5], reminderTime: '07:00', notifications: on },
      'Asia/Kolkata',
    );
    expect(screen.getByText('Saved. Your reminders are set.')).toBeOnTheScreen();
  });

  it('a switch that is not about reminders just says saved', async () => {
    mockLoad.mockResolvedValueOnce({ reminderDays: [1], reminderTime: '07:00' });
    await renderKit(<NotificationSettingsScreen />);
    await flush();
    await press('switch', /^Rest timer alert/);
    expect(mockSave).toHaveBeenCalledWith({
      notifications: { workoutReminders: true, restTimer: false, gymUpdates: true },
    });
    expect(screen.getByText('Saved.')).toBeOnTheScreen();
  });

  it('saves a time once it is a whole one', async () => {
    mockLoad.mockResolvedValueOnce({ reminderDays: [1], reminderTime: '07:00' });
    await renderKit(<NotificationSettingsScreen />);
    await flush();
    await type('18:4');
    expect(mockSave).not.toHaveBeenCalled();
    expect(time().props.value).toBe('18:4');
    await type('18:45');
    expect(mockSave).toHaveBeenCalledWith({ reminderTime: '18:45' });
  });

  it('turning reminders off saves the opt-out and cancels them', async () => {
    mockLoad.mockResolvedValueOnce({ reminderDays: [1, 2], reminderTime: '07:00' });
    mockApply.mockResolvedValueOnce('off');
    await renderKit(<NotificationSettingsScreen />);
    await flush();
    await press('switch', /^Workout reminder/);
    expect(screen.queryByRole('checkbox', { name: 'Mon' })).toBeNull();
    expect(mockSave.mock.calls[0]![0].notifications.workoutReminders).toBe(false);
    expect(screen.getByText('Saved. Workout reminders are off.')).toBeOnTheScreen();
  });

  it.each([['25:00'], ['7pm'], ['']])(
    'refuses the time %j before anything is sent',
    async (text) => {
      mockLoad.mockResolvedValueOnce({ reminderDays: [1], reminderTime: '07:00' });
      await renderKit(<NotificationSettingsScreen />);
      await flush();
      await type(text);
      await act(async () => fireEvent(time(), 'blur'));
      expect(mockSave).not.toHaveBeenCalled();
      expect(screen.getByText('Enter a time like 18:30.')).toBeOnTheScreen();
    },
  );

  it('reminders on with no day picked asks for a day, and saves with the first one', async () => {
    mockLoad.mockResolvedValueOnce({});
    await renderKit(<NotificationSettingsScreen />);
    await flush();
    await press('switch', /^Workout reminder/);
    expect(mockSave).not.toHaveBeenCalled();
    expect(screen.getByText('Pick at least one day to get reminders.')).toBeOnTheScreen();
    await press('checkbox', 'Wed');
    expect(mockSave).toHaveBeenCalledWith(
      expect.objectContaining({
        reminderDays: [3],
        notifications: expect.objectContaining({ workoutReminders: true }),
      }),
    );
    expect(screen.queryByText('Pick at least one day to get reminders.')).toBeNull();
  });

  it('keeps both days of two quick taps', async () => {
    mockLoad.mockResolvedValueOnce({ reminderDays: [1], reminderTime: '07:00' });
    await renderKit(<NotificationSettingsScreen />);
    await flush();
    await act(async () => {
      fireEvent.press(day('Fri'));
      fireEvent.press(day('Wed'));
    });
    expect(mockSave).toHaveBeenLastCalledWith(expect.objectContaining({ reminderDays: [1, 3, 5] }));
    expect(day('Fri')).toBeChecked();
    expect(day('Wed')).toBeChecked();
  });

  it('taking the last day away turns reminders off and asks for a day', async () => {
    mockLoad.mockResolvedValueOnce({ reminderDays: [1], reminderTime: '07:00' });
    mockApply.mockResolvedValueOnce('off');
    await renderKit(<NotificationSettingsScreen />);
    await flush();
    await press('checkbox', 'Mon');
    expect(mockSave).toHaveBeenCalledWith(
      expect.objectContaining({
        reminderDays: [],
        notifications: expect.objectContaining({ workoutReminders: false }),
      }),
    );
    expect(screen.getByText('Pick at least one day to get reminders.')).toBeOnTheScreen();
    expect(screen.getByText('Saved. Workout reminders are off.')).toBeOnTheScreen();
  });

  it('asks for the permission only after the primer, once; Continue opens the system prompt', async () => {
    mockGateway.check.mockResolvedValue('undetermined');
    mockGateway.request.mockResolvedValueOnce('granted');
    mockLoad.mockResolvedValueOnce({});
    await renderKit(<NotificationSettingsScreen />);
    await flush();
    expect(screen.queryByText('Turn on workout reminders?')).toBeNull();
    fireEvent.press(screen.getByRole('switch', { name: /^Workout reminder/ }));
    await flush();
    expect(screen.getByText('Turn on workout reminders?')).toBeOnTheScreen();
    expect(mockGateway.request).not.toHaveBeenCalled();
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Continue' })));
    expect(mockGateway.request).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Turn on workout reminders?')).toBeNull();
  });

  it('a grant after saving schedules the saved reminders straight away, even if this phone cannot register for messages', async () => {
    mockSyncPush.mockRejectedValueOnce(new Error('offline'));
    const saved = {
      notifications: { workoutReminders: true, restTimer: true, gymUpdates: false },
      reminderDays: [1, 3],
      reminderTime: '07:00',
    };
    mockGateway.check.mockResolvedValue('undetermined');
    mockGateway.request.mockResolvedValueOnce('granted');
    mockLoad.mockResolvedValueOnce(saved);
    await renderKit(<NotificationSettingsScreen />);
    await flush();
    expect(screen.getByText('Turn on workout reminders?')).toBeOnTheScreen();
    expect(mockApply).not.toHaveBeenCalled();
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Continue' })));
    await flush();
    expect(mockApply).toHaveBeenCalledWith(saved, 'Asia/Kolkata');
    expect(mockSyncPush).toHaveBeenCalledTimes(1);
  });

  it('with notifications denied, choices still save, nothing re-prompts, and Open Settings is offered', async () => {
    mockGateway.check.mockResolvedValue('denied');
    mockApply.mockResolvedValueOnce('blocked');
    mockLoad.mockResolvedValueOnce({ reminderDays: [1], reminderTime: '07:00' });
    await renderKit(<NotificationSettingsScreen />);
    await flush();
    expect(screen.getByText('Reminders are off')).toBeOnTheScreen();
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Open Settings' })));
    expect(mockGateway.openSettings).toHaveBeenCalledTimes(1);
    await press('checkbox', 'Sun');
    expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({ reminderDays: [1, 7] }));
    expect(
      screen.getByText('Saved. Reminders start once notifications are allowed.'),
    ).toBeOnTheScreen();
    expect(mockGateway.request).not.toHaveBeenCalled();
  });

  it('a failed save puts the choice back and says so; a reminder failure after a good save still reports saved', async () => {
    mockLoad.mockResolvedValueOnce({ reminderDays: [1], reminderTime: '07:00' });
    mockSave.mockRejectedValueOnce(new SettingsFailure('offline'));
    await renderKit(<NotificationSettingsScreen />);
    await flush();
    await press('checkbox', 'Tue');
    expect(screen.getByText(/You’re offline/)).toBeOnTheScreen();
    expectSupportReference();
    expect(day('Tue')).not.toBeChecked();
    expect(mockApply).not.toHaveBeenCalled();
    mockApply.mockRejectedValueOnce(new Error('scheduler unavailable'));
    await press('checkbox', 'Tue');
    expect(day('Tue')).toBeChecked();
    expect(screen.getByText('Saved.')).toBeOnTheScreen();
    expectNoSupportReference();
  });

  it('a failed load offers retry with a support reference', async () => {
    mockLoad.mockRejectedValueOnce(new SettingsFailure('unknown'));
    await renderKit(<NotificationSettingsScreen />);
    await flush();
    expect(screen.getByText(/Support reference/)).toBeOnTheScreen();
  });

  it('every control stays reachable at 200% text with Reduce Motion', async () => {
    mockLoad.mockResolvedValueOnce({ reminderDays: [1], reminderTime: '07:00' });
    await renderKit(<NotificationSettingsScreen />, { fontScale: 2, reduced: true });
    await flush();
    expect(screen.getAllByRole('checkbox')).toHaveLength(7);
    expect(screen.getAllByRole('switch')).toHaveLength(3);
  });
});
