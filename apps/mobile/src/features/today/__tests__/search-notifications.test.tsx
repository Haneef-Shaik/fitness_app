/** B-05 global search, B-04 notifications and I-05 progress photos (SC-3): local data only, nothing invented. */
import { act, fireEvent, screen } from '@testing-library/react-native';
import type { Food } from '@fitlog/domain';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { SearchScreen } from '../SearchScreen';
import { NotificationsScreen } from '../NotificationsScreen';
import { PhotosScreen } from '@/features/progress/PhotosScreen';
import { searchLocal } from '../search-model';
import {
  exercise,
  memberFixture,
  session,
  type MemberFixture,
} from '@/features/progress/__tests__/member-fixtures';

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
  useLocalSearchParams: () => ({}),
}));
let mockMember: MemberFixture = memberFixture();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

const food = (name: string) =>
  ({
    id: '50000000-0000-4000-8000-000000000001',
    version: 1,
    name,
    aliases: ['chana'],
    brand: '',
    deletedAt: null,
  }) as unknown as Food;

beforeEach(() => {
  mockPush.mockClear();
  mockMember = memberFixture();
});

describe('searchLocal', () => {
  const data = {
    exercises: [
      exercise(),
      exercise({ id: '20000000-0000-4000-8000-000000000002', name: 'Squat' }),
    ],
    foods: [food('Bengal gram, boiled')],
    sessions: [session('2026-12-01', [[8, 80]], { name: 'Push day' })],
  };

  it('finds exercises, foods by alias and sessions by an exercise in them, ignoring case', () => {
    const r = searchLocal(data, 'BEN', 'all');
    expect(r.exercises.map((e) => e.name)).toEqual(['Bench press']);
    expect(r.foods.map((f) => f.name)).toEqual(['Bengal gram, boiled']);
    expect(r.sessions.map((s) => s.name)).toEqual(['Push day']);
    expect(searchLocal(data, 'chana', 'all').foods).toHaveLength(1);
  });

  it('keeps to one kind when filtered, and finds nothing for a blank query', () => {
    expect(searchLocal(data, 'ben', 'foods')).toMatchObject({ exercises: [], sessions: [] });
    expect(searchLocal(data, '   ', 'all')).toEqual({ exercises: [], foods: [], sessions: [] });
  });
});

describe('SearchScreen (B-05)', () => {
  it('starts with a prompt, then shows grouped results and a no-results state', async () => {
    mockMember = memberFixture({
      data: {
        exercises: [exercise()],
        sessions: [session('2026-12-01', [[8, 80]], { name: 'Push day' })],
      },
    });
    await renderKit(<SearchScreen />);
    expect(screen.getByText('Search your exercises, foods and workouts')).toBeOnTheScreen();
    fireEvent.changeText(screen.getByLabelText('Search'), 'bench');
    expect(screen.getByText('Bench press')).toBeOnTheScreen();
    expect(screen.getByText('Push day')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Push day'));
    expect(mockPush).toHaveBeenCalledWith('/history');
    fireEvent.changeText(screen.getByLabelText('Search'), 'zzz');
    expect(screen.getByText('Nothing matches “zzz”')).toBeOnTheScreen();
  });
});

const emptyInbox = () => ({
  load: jest.fn(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    return { unread: 0, items: [] };
  }),
  mark: jest.fn(),
  markAll: jest.fn(async () => 0),
});
const emptyPhotos = () => ({
  load: jest.fn(async () => []),
  usage: jest.fn(async () => ({ bytes: 0, assets: 0, limitBytes: 1073741824, limitAssets: 2000 })),
  url: jest.fn(),
  upload: jest.fn(),
  remove: jest.fn(),
  purgePending: jest.fn(async () => {}),
});

describe('NotificationsScreen (B-04)', () => {
  it('shows an empty inbox, with no made-up messages, and a way to reminder settings', async () => {
    await renderKit(<NotificationsScreen inbox={emptyInbox()} />);
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(screen.getByText('No notifications yet')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Reminder settings'));
    expect(mockPush).toHaveBeenCalledWith('/settings');
  });

  it('says it is offline when offline', async () => {
    mockMember = memberFixture({ offline: true });
    await renderKit(<NotificationsScreen inbox={emptyInbox()} />);
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(screen.getByText('You are offline')).toBeOnTheScreen();
  });
});

describe('PhotosScreen (I-05)', () => {
  it('says photos are private and shows an empty state, with no sample photos', async () => {
    await renderKit(<PhotosScreen client={emptyPhotos()} picker={{ pick: async () => null }} />);
    await act(async () => {});
    expect(screen.getByText('Only you can see these')).toBeOnTheScreen();
    expect(screen.getByText('No progress photos yet')).toBeOnTheScreen();
    expect(screen.queryByText(/Compare/)).toBeNull();
  });
});
