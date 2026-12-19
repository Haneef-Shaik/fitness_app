/** B-02 Customise Today: hide, show, reorder and reset the cards; saved on this device per member (SC-3). */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { CustomizeTodayScreen } from '../CustomizeTodayScreen';
import { memberFixture, type MemberFixture } from '../../progress/__tests__/member-fixtures';

jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 411, height: 914, scale: 2.625, fontScale: 1 })),
}));
const mockStorage = new Map<string, string>();
let mockFailWrite = false;
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (key: string) => mockStorage.get(key) ?? null),
  setItem: jest.fn(async (key: string, value: string) => {
    if (mockFailWrite) throw new Error('disk full');
    mockStorage.set(key, value);
  }),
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

const key = () => `fitlog.today.layout.v1.${mockMember.profile.id}`;
const saved = () => JSON.parse(mockStorage.get(key()) ?? 'null') as unknown;

beforeEach(() => {
  mockStorage.clear();
  mockFailWrite = false;
  mockMember = memberFixture();
});

describe('CustomizeTodayScreen (B-02)', () => {
  it('lists every card in order with a switch, shown by default', async () => {
    await renderKit(<CustomizeTodayScreen />);
    await act(async () => {});
    for (const title of ['Workout', 'Protein', 'Body weight', 'Goals', 'This week'])
      expect(screen.getByLabelText(`Show ${title}`)).toBeOnTheScreen();
    expect(screen.getByLabelText('Show Body weight')).toBeChecked();
    expect(screen.getByText('A workout in progress always shows')).toBeOnTheScreen();
  });

  it('hides a card, moves a card and saves both on this device', async () => {
    await renderKit(<CustomizeTodayScreen />);
    await act(async () => {});
    await act(async () =>
      fireEvent(screen.getByLabelText('Show Body weight'), 'valueChange', false),
    );
    expect(saved()).toEqual({
      order: ['workout', 'nutrition', 'body', 'goals', 'week'],
      hidden: ['body'],
    });
    await act(async () => fireEvent.press(screen.getByLabelText('Move This week up')));
    expect(saved()).toEqual({
      order: ['workout', 'nutrition', 'body', 'week', 'goals'],
      hidden: ['body'],
    });
    expect(screen.getByLabelText('Show Body weight')).not.toBeChecked();
  });

  it('resets to the default order with every card shown', async () => {
    mockStorage.set(key(), JSON.stringify({ order: ['week', 'body'], hidden: ['goals'] }));
    await renderKit(<CustomizeTodayScreen />);
    await act(async () => {});
    expect(screen.getByLabelText('Show Goals')).not.toBeChecked();
    await act(async () => fireEvent.press(screen.getByText('Reset')));
    expect(saved()).toEqual({
      order: ['workout', 'nutrition', 'body', 'goals', 'week'],
      hidden: [],
    });
    expect(screen.getByLabelText('Show Goals')).toBeChecked();
  });

  it('says so when the layout could not be saved, and keeps the change on screen', async () => {
    mockFailWrite = true;
    await renderKit(<CustomizeTodayScreen />);
    await act(async () => {});
    await act(async () => fireEvent(screen.getByLabelText('Show Goals'), 'valueChange', false));
    expect(
      screen.getByText('Couldn’t save this layout on the phone. Try again.'),
    ).toBeOnTheScreen();
    expect(screen.getByLabelText('Show Goals')).not.toBeChecked();
  });
});
