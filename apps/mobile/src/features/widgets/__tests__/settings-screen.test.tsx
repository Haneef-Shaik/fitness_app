/** AP-8: the widget's settings: a preview from the member's own figures, the lock-screen choice, and adding it. */
import { act, fireEvent, screen } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { setCurrentLocale } from '@/lib/i18n';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { pinWidget } from '../platform';
import { widgetLockKey } from '../use-widget-lock';
import { WidgetSettingsScreen } from '../WidgetSettingsScreen';
import { meal, memberData, occurrence, programme, target } from './fixtures';

jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 411, height: 914, scale: 2.625, fontScale: 1 })),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), canGoBack: () => true }),
}));
jest.mock('@/features/today/use-local-today', () => ({ useLocalToday: () => '2026-12-24' }));
jest.mock('../platform', () => ({ canPinWidget: true, pinWidget: jest.fn() }));
const mockUser = (id: string) => ({
  profile: { id, timezone: 'Asia/Kolkata', locale: 'en', weeklyGoal: 3 },
  data: memberData({
    meals: [meal(86)],
    targets: [target(140)],
    programmes: [programme],
    occurrences: [occurrence()],
  }),
  ready: true,
});
let mockMember = mockUser('u1');
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

beforeEach(() => {
  setCurrentLocale('en');
  jest.useFakeTimers().setSystemTime(new Date('2026-12-24T16:10:00.000Z'));
  jest.mocked(pinWidget).mockReset();
});
afterEach(() => jest.useRealTimers());

const lockSwitch = () => screen.getByRole('switch', { name: /Show details on the lock screen/ });

describe('WidgetSettingsScreen', () => {
  it('previews the widget with the member’s own figures and their time', async () => {
    await renderKit(<WidgetSettingsScreen />);
    expect(screen.getByText('Leg day')).toBeOnTheScreen();
    expect(screen.getByLabelText('Protein: 86 / 140 g')).toBeOnTheScreen();
    expect(screen.getByText('of 140 g')).toBeOnTheScreen();
    expect(screen.getByText('Thu 24 Dec · As of 9:40 pm')).toBeOnTheScreen();
  });

  it('says in a line that the figures can be an hour old and that a new day needs the app', async () => {
    mockMember = mockUser('fresh');
    await renderKit(<WidgetSettingsScreen />);
    expect(screen.getByText('Your workout and protein on your home screen.')).toBeOnTheScreen();
    expect(
      screen.getByText(
        'It can take an hour to update, so check its date and time. After midnight it asks you to open FitLog.',
      ),
    ).toBeOnTheScreen();
  });

  it('starts with details off the lock screen, and shows what that looks like', async () => {
    mockMember = mockUser('fresh');
    await renderKit(<WidgetSettingsScreen />);
    expect(lockSwitch().props.accessibilityState).toMatchObject({ checked: false });
    expect(screen.getByText('Tap to see today')).toBeOnTheScreen();
  });

  it('shows no zero, on screen or to a screen reader, for a member with nothing logged', async () => {
    mockMember = { ...mockUser('empty'), data: memberData({ targets: [target(140)] }) };
    await renderKit(<WidgetSettingsScreen />);
    expect(screen.getByText('—')).toBeOnTheScreen();
    expect(screen.getByText('Nothing logged')).toBeOnTheScreen();
    expect(screen.queryByText('0')).toBeNull();
    expect(screen.queryByLabelText(/Protein: 0/)).toBeNull();
  });

  it('reads back one member’s choice, and never shows it for another', async () => {
    jest
      .mocked(AsyncStorage.getItem)
      .mockImplementation(async (key: string) =>
        key === 'fitlog.widgetLockDetails.v1.shows' ? 'true' : null,
      );
    mockMember = mockUser('shows');
    const first = await renderKit(<WidgetSettingsScreen />);
    await act(async () => {});
    expect(lockSwitch().props.accessibilityState).toMatchObject({ checked: true });
    first.unmount();
    mockMember = mockUser('hides');
    await renderKit(<WidgetSettingsScreen />);
    await act(async () => {});
    expect(lockSwitch().props.accessibilityState).toMatchObject({ checked: false });
    jest.mocked(AsyncStorage.getItem).mockImplementation(async () => null);
  });

  it('keeps the choice for this account and shows the lock screen with details', async () => {
    mockMember = mockUser('chooser');
    await renderKit(<WidgetSettingsScreen />);
    await act(async () => {
      fireEvent.press(lockSwitch());
    });
    expect(lockSwitch().props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.queryByText('Tap to see today')).toBeNull();
    expect(AsyncStorage.setItem).toHaveBeenCalledWith(widgetLockKey('chooser'), 'true');
  });

  it('says when the choice could not be kept', async () => {
    mockMember = mockUser('full-disk');
    jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error('full'));
    await renderKit(<WidgetSettingsScreen />);
    await act(async () => {
      fireEvent.press(lockSwitch());
    });
    expect(screen.getByText(/could not be saved/)).toBeOnTheScreen();
  });

  it.each([
    [
      'the launcher takes the request',
      () => Promise.resolve(true),
      'Your home screen asks you to confirm.',
    ],
    [
      'the launcher cannot be asked',
      () => Promise.resolve(false),
      /Press and hold your home screen/,
    ],
    ['asking fails', () => Promise.reject(new Error('no')), /Press and hold your home screen/],
  ])('adds the widget: %s', async (_name, answer, line) => {
    jest.mocked(pinWidget).mockImplementation(answer);
    await renderKit(<WidgetSettingsScreen />);
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'Add to home screen' }));
    });
    expect(screen.getByText(line)).toBeOnTheScreen();
  });
});
