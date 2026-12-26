/** H-14 analytics: gaps for unlogged days, averages that state their days, an empty range that says so. */
import { fireEvent, screen } from '@testing-library/react-native';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { AnalyticsScreen } from '../AnalyticsScreen';
import { meal, memberFixture, target } from './food-fixtures';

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
let mockMember = memberFixture();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(new Date('2026-12-05T06:00:00Z'));
  mockMember = memberFixture();
});
afterEach(() => jest.useRealTimers());

const logged = (date: string, kcal: number | null, protein: number | null = 150) =>
  meal({ localDate: date, nutrients: { kcal, protein } });

describe('AnalyticsScreen (H-14)', () => {
  it('says there is nothing to show for an empty range, not a row of zeros', async () => {
    await renderKit(<AnalyticsScreen />);
    expect(screen.getByText('Nothing to show yet')).toBeOnTheScreen();
    expect(screen.queryByText(/^0 kcal$/)).toBeNull();
  });

  it('draws a day nobody logged as a gap the screen reader calls not logged', async () => {
    mockMember = memberFixture({
      data: { meals: [logged('2026-12-04', 2000)], targets: [target()] },
    });
    await renderKit(<AnalyticsScreen />);
    expect(screen.getByLabelText(/Friday, 4 December: 2,000 kcal/)).toBeOnTheScreen();
    expect(screen.getByLabelText(/Thursday, 3 December: not logged/)).toBeOnTheScreen();
  });

  it('marks a day with an unknown energy value as a known subtotal', async () => {
    mockMember = memberFixture({
      data: {
        meals: [logged('2026-12-04', 1500), logged('2026-12-04', null)],
        targets: [target()],
      },
    });
    await renderKit(<AnalyticsScreen />);
    expect(screen.getByLabelText(/at least 1,500 kcal, some values unknown/)).toBeOnTheScreen();
  });

  it('states the average with the days it rests on, the calendar-day average and the target', async () => {
    mockMember = memberFixture({
      data: {
        meals: [logged('2026-12-03', 2000), logged('2026-12-04', 2400)],
        targets: [target()],
      },
    });
    await renderKit(<AnalyticsScreen />);
    expect(screen.getByTestId('average-calories')).toHaveTextContent(/2,200 kcal/);
    expect(screen.getByText('Days counted: 2')).toBeOnTheScreen();
    expect(screen.getByText(/spread over every day shown: 629 kcal/)).toBeOnTheScreen();
    expect(screen.getByText('Target 2,300 kcal')).toBeOnTheScreen();
    expect(screen.getByText('2 of 7 days logged')).toBeOnTheScreen();
  });

  it('counts protein target days over complete logged days and says how many it left out', async () => {
    mockMember = memberFixture({
      data: {
        meals: [
          logged('2026-12-03', 2000, 150),
          logged('2026-12-04', 2000, 100),
          logged('2026-12-04', 100, null),
        ],
        targets: [target()],
      },
    });
    await renderKit(<AnalyticsScreen />);
    expect(screen.getByTestId('protein-hit')).toHaveTextContent(/1 of 1 days/);
    expect(
      screen.getByText('Logged days not counted because some food has no protein value: 1'),
    ).toBeOnTheScreen();
  });

  it('switches to a month and keeps the saved diary visible offline', async () => {
    mockMember = memberFixture({
      offline: true,
      data: { meals: [logged('2026-11-20', 2000)], targets: [target()] },
    });
    await renderKit(<AnalyticsScreen />);
    expect(screen.getByText('You are offline')).toBeOnTheScreen();
    expect(screen.getByText('Nothing to show yet')).toBeOnTheScreen();
    fireEvent.press(screen.getByRole('checkbox', { name: 'Month' }));
    expect(screen.getByLabelText(/20 November: 2,000 kcal/)).toBeOnTheScreen();
  });
});
