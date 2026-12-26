import { screen } from '@testing-library/react-native';
import { setCurrentLocale, t } from '@/lib/i18n';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { AnalyticsScreen } from '@/features/progress/AnalyticsScreen';
import { NOW, OWNER, session } from '@/features/progress/__tests__/member-fixtures';
import { HistoryScreen } from '@/features/training/history/HistoryScreen';
import { AnalyticsScreen as FoodAnalyticsScreen } from '@/features/food/AnalyticsScreen';
import { FoodScreen } from '@/features/food/FoodScreen';
import { MealScreen } from '@/features/food/MealScreen';
import { meal } from '@/features/food/__tests__/food-fixtures';
import { createMemberStore } from '../member-store';
import { LAST_LOADED_KEY } from '../member-store-support';
import { emptyMemberData, type LocalCache, type MemberData, type Profile } from '../types';

/**
 * AP-6: after a cold start with no network, History, analytics and the diary open from the phone's own copy and say when
 * that copy was last synced. The real member store runs over a saved file with every server call failing.
 */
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
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-00000000900d' }));
jest.mock('expo-router', () => ({
  useRouter: () => ({
    back: jest.fn(),
    push: jest.fn(),
    replace: jest.fn(),
    canGoBack: () => true,
  }),
  useLocalSearchParams: () => ({ category: 'lunch', date: '2026-12-05' }),
  useFocusEffect: (run: () => void) => jest.requireActual('react').useEffect(run, [run]),
}));
jest.mock('@/data/api', () => ({ sendOperation: jest.fn() }));
let mockMember: unknown;
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

const profile: Profile = {
  id: OWNER,
  displayName: 'Fixture',
  timezone: 'Asia/Kolkata',
  locale: 'en',
  weightUnit: 'kg',
  lengthUnit: 'cm',
  weeklyGoal: 3,
};
const SYNCED_AT = '2026-12-04T10:00:00.000Z';
const downloaded: MemberData = {
  ...emptyMemberData(),
  sessions: [session('2026-12-03', [[8, 60]], { name: 'Saved push day' })],
  meals: [meal({ label: 'Saved dal' })],
};

/** A launch with no network over what an earlier launch saved. */
async function coldStartOffline(data: MemberData, drafts: Record<string, unknown>) {
  const cache: LocalCache = {
    read: async () => structuredClone({ data, operations: [], drafts }),
    write: async () => {},
    close: async () => {},
    clear: async () => {},
    park: async () => 0,
    restoreParked: async () => 0,
  };
  const offline = async (): Promise<never> => {
    throw new TypeError('Network request failed');
  };
  const store = createMemberStore(
    profile,
    cache,
    { load: offline, send: offline },
    () => '00000000-0000-4000-8000-000000000999',
  );
  await store.initialize();
  mockMember = { store, profile, ...store.getSnapshot() };
}

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(new Date(NOW));
  setCurrentLocale('en');
});
afterEach(() => jest.useRealTimers());

const SCREENS = [
  ['History', HistoryScreen, /Saved push day/],
  ['analytics', AnalyticsScreen, /Weight lifted each week/],
  ['the diary', FoodScreen, /Saved dal/],
  ['a meal of the diary', MealScreen, /Saved dal/],
  ['food analytics', FoodAnalyticsScreen, /Average calories/i],
] as const;

it.each(SCREENS)(
  '%s opens with the saved records and the last-sync time',
  async (_name, Screen, saved) => {
    await coldStartOffline(downloaded, { [LAST_LOADED_KEY]: SYNCED_AT });
    await renderKit(<Screen />);
    expect(screen.getByText(t('stateOfflineTitle'))).toBeOnTheScreen();
    expect(screen.getByText(/Last updated .*4 Dec/)).toBeOnTheScreen();
    expect(screen.getAllByText(saved).length).toBeGreaterThan(0);
  },
);

it.each(SCREENS)(
  '%s says nothing has synced yet, rather than passing an empty phone off as saved data',
  async (_name, Screen) => {
    await coldStartOffline(emptyMemberData(), {});
    await renderKit(<Screen />);
    expect(screen.getByText(t('stateNeverSynced'))).toBeOnTheScreen();
    expect(screen.queryByText(t('stateSavedData'))).toBeNull();
  },
);

it('calls records without a sync time saved data, not a phone never synced', async () => {
  await coldStartOffline(downloaded, {});
  await renderKit(<HistoryScreen />);
  expect(screen.getByText(t('stateSavedData'))).toBeOnTheScreen();
  expect(screen.queryByText(t('stateNeverSynced'))).toBeNull();
});

it('says when it last synced even if the member had logged nothing then', async () => {
  await coldStartOffline(emptyMemberData(), { [LAST_LOADED_KEY]: SYNCED_AT });
  await renderKit(<FoodScreen />);
  expect(screen.getByText(/Last updated .*4 Dec/)).toBeOnTheScreen();
  expect(screen.queryByText(t('stateNeverSynced'))).toBeNull();
});

it('says it in Hindi too', async () => {
  setCurrentLocale('hi');
  await coldStartOffline(emptyMemberData(), {});
  await renderKit(<FoodScreen />);
  expect(screen.getByText(/आपके रिकॉर्ड अभी इस फ़ोन पर नहीं हैं/)).toBeOnTheScreen();
  setCurrentLocale('en');
});
