/** The settings that save as they are changed: what a save did stays in view on a small phone, not at the foot of a long page. */
import { ScrollView } from 'react-native';
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { t } from '@/lib/i18n';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { SettingsFailure } from '../account-api';
import { LoggingPreferencesScreen } from '../LoggingPreferencesScreen';
import { NotificationSettingsScreen } from '../NotificationSettingsScreen';
import { UnitsLanguageScreen } from '../UnitsLanguageScreen';
import { memberFixture } from './settings-fixtures';

jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000042' }));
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
const mockSave = jest.fn();
jest.mock('../account-api', () => ({
  ...jest.requireActual('../account-api'),
  loadPreferences: async () => ({}),
  savePreferences: (...args: unknown[]) => mockSave(...args),
}));
jest.mock('../reminder-sync', () => ({
  applyReminders: async () => null,
  resyncReminders: async () => undefined,
}));
jest.mock('@/states/PermissionGate', () => ({
  usePermissionPrimer: () => ({ phase: 'granted', accept: jest.fn(), decline: jest.fn() }),
}));
jest.mock('../device-notifier', () => ({ notificationGateway: () => ({}) }));
const mockMember = memberFixture();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

const SCREENS = [
  ['units', UnitsLanguageScreen, () => radio('lb'), () => radio('in')],
  [
    'notifications',
    NotificationSettingsScreen,
    () => switchNamed(t('setGymUpdates')),
    () => switchNamed(t('setRestTimerAlert')),
  ],
  [
    'logging',
    LoggingPreferencesScreen,
    () => switchNamed(t('setSounds')),
    () => switchNamed(t('setHaptics')),
  ],
] as const;
const radio = (name: string) => screen.getByRole('radio', { name });
const switchNamed = (name: string) => screen.getByRole('switch', { name });
/** Drawn and loaded. */
async function open(Settings: () => React.JSX.Element) {
  await renderKit(<Settings />);
  await screen.findByText(t('setLoggingAtOnce'));
}
const page = () => within(screen.UNSAFE_getByType(ScrollView));

describe.each(SCREENS)('%s', (_name, Settings, control, again) => {
  beforeEach(() => mockSave.mockReset());

  it('says a failed save outside the scrolling page, so a choice never flips back unexplained', async () => {
    mockSave.mockRejectedValue(new SettingsFailure('offline'));
    await open(Settings);
    await act(async () => fireEvent.press(control()));
    expect(screen.getByText(t('setUndoneOffline'))).toBeOnTheScreen();
    expect(page().queryByText(t('setUndoneOffline'))).toBeNull();
  });

  it('says Saving while the next save is on its way, so the page does not jump under the finger', async () => {
    mockSave.mockResolvedValueOnce({});
    await open(Settings);
    await act(async () => fireEvent.press(control()));
    let finish: (saved: object) => void = () => {};
    mockSave.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    await act(async () => fireEvent.press(again()));
    expect(screen.queryByText(t('setSaved'))).toBeNull();
    expect(screen.getByText(t('setSaving'))).toBeOnTheScreen();
    await act(async () => finish({}));
    expect(screen.queryByText(t('setSaving'))).toBeNull();
    expect(screen.getByText(t('setSaved'))).toBeOnTheScreen();
  });

  it('says Saved outside it too, and keeps the note on how the page works in it', async () => {
    mockSave.mockResolvedValue({});
    await open(Settings);
    expect(page().getByText(t('setLoggingAtOnce'))).toBeOnTheScreen();
    await act(async () => fireEvent.press(control()));
    expect(screen.getByText(t('setSaved'))).toBeOnTheScreen();
    expect(page().queryByText(t('setSaved'))).toBeNull();
    expect(page().getByText(t('setLoggingAtOnce'))).toBeOnTheScreen();
  });
});
