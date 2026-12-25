/** K-04 logging preferences: loaded from the server with the 19.3 states, each saved as it is changed. */
import { AccessibilityInfo } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { SettingsFailure } from '../account-api';
import { LoggingPreferencesScreen } from '../LoggingPreferencesScreen';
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
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), push: jest.fn(), canGoBack: () => true }),
}));
const announce = jest
  .spyOn(AccessibilityInfo, 'announceForAccessibility')
  .mockImplementation(() => {});
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000042' }));
const mockLoad = jest.fn();
const mockSave = jest.fn();
jest.mock('../account-api', () => ({
  ...jest.requireActual('../account-api'),
  loadPreferences: (...args: unknown[]) => mockLoad(...args),
  savePreferences: (...args: unknown[]) => mockSave(...args),
}));
let mockMember = memberFixture();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

beforeEach(() => {
  mockMember = memberFixture();
  mockLoad.mockReset();
  mockSave.mockReset();
});

const flush = () => act(async () => {});
const toggle = (name: RegExp) => fireEvent.press(screen.getByRole('switch', { name }));

describe('LoggingPreferencesScreen (K-04)', () => {
  it('shows a loading state, then the saved choices', async () => {
    let resolve!: (value: unknown) => void;
    mockLoad.mockReturnValueOnce(new Promise((r) => (resolve = r)));
    await renderKit(<LoggingPreferencesScreen />);
    expect(screen.getByTestId('settings-loading')).toBeOnTheScreen();
    await act(async () =>
      resolve({ loggerFields: ['rpe', 'notes'], restSeconds: 120, haptics: false }),
    );
    expect(screen.getByRole('switch', { name: /^Rate how hard a set was/ })).toBeChecked();
    expect(screen.getByRole('switch', { name: /^Note reps left/ })).not.toBeChecked();
    expect(screen.getByRole('switch', { name: /^Vibration/ })).not.toBeChecked();
    expect(screen.getByRole('switch', { name: /^Sounds/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: '2 min' })).toBeChecked();
  });

  it('saves a change at once, sending only what changed and keeping logger fields it does not show', async () => {
    mockLoad.mockResolvedValueOnce({ loggerFields: ['rpe', 'notes'], restSeconds: 120 });
    mockSave.mockResolvedValueOnce({ loggerFields: ['rpe', 'notes', 'rir'], restSeconds: 120 });
    await renderKit(<LoggingPreferencesScreen />);
    await flush();
    await act(async () => toggle(/^Note reps left/));
    expect(mockSave).toHaveBeenCalledWith({ loggerFields: ['rpe', 'notes', 'rir'] });
    expect(screen.getByRole('switch', { name: /^Note reps left/ })).toBeChecked();
    expect(screen.getByText('Saved.')).toBeOnTheScreen();
    expectNoSupportReference();
  });

  it('two quick changes are sent one after the other, the second with both effort fields', async () => {
    let first!: (value: unknown) => void;
    mockLoad.mockResolvedValueOnce({ loggerFields: [] });
    mockSave
      .mockReturnValueOnce(new Promise((resolve) => (first = resolve)))
      .mockResolvedValueOnce({ loggerFields: ['rpe', 'rir'], sound: false });
    await renderKit(<LoggingPreferencesScreen />);
    await flush();
    await act(async () => toggle(/^Rate how hard a set was/));
    await act(async () => toggle(/^Note reps left/));
    await act(async () => toggle(/^Sounds/));
    expect(mockSave).toHaveBeenCalledTimes(1);
    await act(async () => first({ loggerFields: ['rpe'] }));
    expect(mockSave).toHaveBeenCalledTimes(2);
    expect(mockSave).toHaveBeenLastCalledWith({ loggerFields: ['rpe', 'rir'], sound: false });
    expect(screen.getByRole('switch', { name: /^Rate how hard a set was/ })).toBeChecked();
    expect(screen.getByRole('switch', { name: /^Note reps left/ })).toBeChecked();
    expect(screen.getByRole('switch', { name: /^Sounds/ })).not.toBeChecked();
  });

  it('a failed save goes back to what the account holds and says so', async () => {
    mockLoad.mockResolvedValueOnce({});
    mockSave.mockRejectedValueOnce(new SettingsFailure('unknown'));
    await renderKit(<LoggingPreferencesScreen />);
    await flush();
    await act(async () => toggle(/^Vibration/));
    expect(
      screen.getByText('Couldn’t save, so it’s back to how it was. Try again.'),
    ).toBeOnTheScreen();
    expectSupportReference();
    expect(screen.getByRole('switch', { name: /^Vibration/ })).toBeChecked();
  });

  it('keeps an earlier change that was saved when the next one fails offline', async () => {
    mockLoad.mockResolvedValueOnce({});
    mockSave
      .mockResolvedValueOnce({ sound: false })
      .mockRejectedValueOnce(new SettingsFailure('offline'));
    await renderKit(<LoggingPreferencesScreen />);
    await flush();
    await act(async () => toggle(/^Sounds/));
    await act(async () => toggle(/^Vibration/));
    expect(screen.getByRole('switch', { name: /^Sounds/ })).not.toBeChecked();
    expect(screen.getByRole('switch', { name: /^Vibration/ })).toBeChecked();
    expect(screen.getByText(/^You’re offline, so this wasn’t changed\./)).toBeOnTheScreen();
  });

  it('a failed first load shows the error with a support reference, and retry loads again', async () => {
    mockLoad.mockRejectedValueOnce(new SettingsFailure('unknown'));
    await renderKit(<LoggingPreferencesScreen />);
    await flush();
    expect(screen.getByTestId('settings-error')).toBeOnTheScreen();
    expect(screen.getByText(/Support reference: FL-/)).toBeOnTheScreen();
    expect(screen.queryByRole('switch', { name: /^Sounds/ })).toBeNull();
    mockLoad.mockResolvedValueOnce({ haptics: true });
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Try again' })));
    expect(screen.getByRole('switch', { name: /^Vibration/ })).toBeChecked();
  });

  it('a load the server refuses shows the unauthorized state with a support reference, not the generic error', async () => {
    mockLoad.mockRejectedValueOnce(
      new SettingsFailure('denied', new Error('permission denied for table x')),
    );
    await renderKit(<LoggingPreferencesScreen />);
    await flush();
    expect(screen.getByTestId('settings-unauthorized')).toBeOnTheScreen();
    expect(screen.queryByTestId('settings-error')).toBeNull();
    expect(screen.getByText('You can’t open this')).toBeOnTheScreen();
    // It replaces the whole screen, so a screen reader is told, as with the error it stands in for.
    expect(screen.getByRole('alert')).toHaveTextContent(/isn’t allowed to see this/);
    expect(announce).toHaveBeenCalledWith(expect.stringMatching(/^You can’t open this\. /));
    expectSupportReference(/permission denied/);
    mockLoad.mockResolvedValueOnce({ haptics: true });
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Try again' })));
    expect(screen.getByRole('switch', { name: /^Vibration/ })).toBeChecked();
  });

  it('offline on first load says it is a connection problem', async () => {
    mockLoad.mockRejectedValueOnce(new SettingsFailure('offline'));
    await renderKit(<LoggingPreferencesScreen />);
    await flush();
    expect(screen.getByText(/connection/i)).toBeOnTheScreen();
  });

  it('every control stays reachable at 200% text', async () => {
    mockLoad.mockResolvedValueOnce({});
    await renderKit(<LoggingPreferencesScreen />, { fontScale: 2 });
    await flush();
    expect(screen.getAllByRole('switch')).toHaveLength(5);
    expect(screen.getAllByRole('radio').length).toBeGreaterThanOrEqual(6);
  });
});

describe('keep screen awake (AP-5)', () => {
  it('is off by default, applies at once on this phone, and does not wait for the account preferences', async () => {
    mockLoad.mockReturnValueOnce(new Promise(() => {}));
    await renderKit(<LoggingPreferencesScreen />);
    const row = () => screen.getByRole('switch', { name: /^Keep screen awake/ });
    expect(row()).not.toBeChecked();
    await act(async () => fireEvent.press(row()));
    expect(row()).toBeChecked();
    expect(jest.mocked(AsyncStorage.setItem)).toHaveBeenCalledWith('fitlog.keepAwake.v1', 'true');
    expect(mockSave).not.toHaveBeenCalled();
  });
});
