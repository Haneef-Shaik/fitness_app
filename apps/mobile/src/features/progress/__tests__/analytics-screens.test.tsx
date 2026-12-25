/** G-01 overview, G-02…G-07 views and the I-01 strength and habits views (SC-3, AC03). */
import { fireEvent, screen, within } from '@testing-library/react-native';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { AnalyticsScreen } from '../AnalyticsScreen';
import { AnalyticsViewScreen } from '../AnalyticsViewScreen';
import { ProgressScreen } from '../ProgressScreen';
import { GoalsScreen } from '../GoalsScreen';
import { BodyTrendScreen } from '../BodyTrendScreen';
import { TodayScreen } from '../../today/TodayScreen';
import { formatDateTime } from '@/lib/i18n';
import {
  body,
  goal,
  LOADED_AT,
  memberFixture,
  occurrence,
  exercise,
  session,
  TODAY,
  ZONE,
  type MemberFixture,
} from './member-fixtures';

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
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), push: mockPush, canGoBack: () => true, replace: jest.fn() }),
  useLocalSearchParams: () => mockParams,
}));
let mockMember: MemberFixture = memberFixture();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

const ac03 = () =>
  session(TODAY, [
    [8, 80],
    [8, 80],
    [8, 80],
    [10, 40, 'warmup'],
  ]);

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(new Date('2026-12-05T06:00:00Z'));
  mockParams = {};
  mockPush.mockClear();
  mockMember = memberFixture();
});
afterEach(() => jest.useRealTimers());

describe('AnalyticsScreen (G-01)', () => {
  it('shows a new member an empty state, not zero results', async () => {
    await renderKit(<AnalyticsScreen />);
    expect(screen.getByText('No finished workouts in this range')).toBeOnTheScreen();
    expect(screen.queryByText(/kg/)).toBeNull();
    expect(screen.queryByText(/%/)).toBeNull();
  });

  it('gives the AC03 session: 1 session, 1,920 kg, 1 record and Not scheduled', async () => {
    mockMember = memberFixture({ data: { sessions: [ac03()] } });
    await renderKit(<AnalyticsScreen />);
    expect(screen.getByTestId('analytics-sessions')).toHaveTextContent('1');
    expect(screen.getByTestId('analytics-volume')).toHaveTextContent('1,920 kg');
    expect(screen.getByTestId('analytics-records')).toHaveTextContent('1');
    expect(screen.getByTestId('analytics-adherence')).toHaveTextContent('None planned');
  });

  it('changes range and opens each view', async () => {
    mockMember = memberFixture({ data: { sessions: [session('2026-11-20', [[10, 60]])] } });
    await renderKit(<AnalyticsScreen />);
    expect(screen.getByTestId('analytics-volume')).toHaveTextContent('600 kg');
    fireEvent.press(screen.getByText('7 days'));
    expect(screen.getByText('No finished workouts in this range')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('30 days'));
    fireEvent.press(screen.getByText('Each workout and each week'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/analytics/[view]',
      params: { view: 'volume', range: '30' },
    });
  });
});

describe('AnalyticsViewScreen (G-02…G-07)', () => {
  it('G-02 lists session volume and a weekly chart with a table', async () => {
    mockMember = memberFixture({ data: { sessions: [ac03()] } });
    mockParams = { view: 'volume' };
    await renderKit(<AnalyticsViewScreen />);
    expect(
      screen.getByTestId(`volume-session-${mockMember.data.sessions[0]!.id}`),
    ).toHaveTextContent(/1,920 kg/);
    fireEvent.press(screen.getByText('Show as table'));
    expect(screen.getByTestId('trend-row-2026-11-30')).toHaveTextContent(/1,920 kg/);
  });

  it('G-03 reads out the e1RM on touch and lists the sets', async () => {
    mockMember = memberFixture({ data: { sessions: [ac03()] } });
    mockParams = { view: 'progression' };
    await renderKit(<AnalyticsViewScreen />);
    fireEvent.press(screen.getByLabelText(/Saturday, 5 December 2026: 101.33 kg/));
    expect(screen.getByTestId('trend-readout')).toHaveTextContent(/101.33 kg/);
    expect(screen.getAllByText('80 kg × 8 · estimated max 101.33 kg')).toHaveLength(3);
  });

  it('opened from a lift, it shows that lift first and the others when asked', async () => {
    const press = { id: '20000000-0000-4000-8000-000000000002', name: 'Leg press' };
    mockMember = memberFixture({
      data: {
        sessions: [ac03(), session(TODAY, [[8, 200]], { exercise: { ...exercise(), ...press } })],
      },
    });
    mockParams = { view: 'progression', lift: `${press.id}:1:total` };
    await renderKit(<AnalyticsViewScreen />);
    expect(screen.getByRole('radio', { name: 'Leg press' })).toBeChecked();
    expect(screen.queryByRole('radio', { name: 'Bench press' })).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: 'See another lift' }));
    fireEvent.press(screen.getByRole('radio', { name: 'Bench press' }));
    expect(screen.getByRole('radio', { name: 'Bench press' })).toBeChecked();
  });

  it('opened from a pull-up done with added weight, it charts the pull-up', async () => {
    const pullUp = exercise({
      id: '20000000-0000-4000-8000-000000000004',
      name: 'Pull-up',
      type: 'bodyweight',
      loadBasis: 'total',
    });
    mockMember = memberFixture({
      data: { sessions: [ac03(), session(TODAY, [[8, 10]], { exercise: pullUp })] },
    });
    mockParams = { view: 'progression', lift: `${pullUp.id}:1:total` };
    await renderKit(<AnalyticsViewScreen />);
    expect(screen.getByRole('radio', { name: /Pull-up/ })).toBeChecked();
    expect(screen.queryByRole('radio', { name: 'Bench press' })).toBeNull();
  });

  it('a lift with no estimate opens on its heaviest set, and says how it changed', async () => {
    mockMember = memberFixture({
      data: { sessions: [session('2026-11-20', [[40, 20]]), session(TODAY, [[40, 25]])] },
    });
    mockParams = { view: 'progression' };
    await renderKit(<AnalyticsViewScreen />);
    expect(screen.getByTestId('lift-change')).toHaveTextContent('Up 5 kg since 20 Nov');
    fireEvent.press(screen.getByRole('radio', { name: 'Estimated max' }));
    expect(screen.queryByTestId('lift-change')).toBeNull();
  });

  it('shows lifts and the total lifted in pounds to a member who uses pounds', async () => {
    const base = memberFixture({ data: { sessions: [ac03()] } });
    mockMember = { ...base, profile: { ...base.profile, weightUnit: 'lb' } };
    mockParams = { view: 'records' };
    await renderKit(<AnalyticsViewScreen />);
    expect(screen.getByText('176.37 lb')).toBeOnTheScreen();
    expect(screen.getByText('4,232.88 lb')).toBeOnTheScreen();
    expect(screen.queryByText(/ kg/)).toBeNull();
  });

  it('G-04 lists records per exercise, each figure beside its name', async () => {
    mockMember = memberFixture({ data: { sessions: [ac03()] } });
    mockParams = { view: 'records' };
    await renderKit(<AnalyticsViewScreen />);
    const card = screen.getByTestId('record-20000000-0000-4000-8000-000000000001:1');
    expect(within(card).getByText('Bench press')).toBeOnTheScreen();
    for (const text of [
      'Heaviest set',
      '80 kg',
      'Estimated max',
      '101.33 kg',
      'Most weight lifted in one workout',
      '1,920 kg',
    ])
      expect(within(card).getByText(text)).toBeOnTheScreen();
  });

  it('G-05 gives working sets per primary muscle, said to overlap, with no advice', async () => {
    mockMember = memberFixture({ data: { sessions: [ac03()] } });
    mockParams = { view: 'balance' };
    await renderKit(<AnalyticsViewScreen />);
    expect(screen.getByText('Chest · 3 sets · 960 kg')).toBeOnTheScreen();
    expect(screen.getByText('Triceps · 3 sets · 960 kg')).toBeOnTheScreen();
    expect(screen.getByText(/counts once for each primary muscle/)).toBeOnTheScreen();
  });

  it('G-06 says Not scheduled with no due sessions, and gives completed of due when there are', async () => {
    mockParams = { view: 'adherence' };
    await renderKit(<AnalyticsViewScreen />);
    expect(screen.getByText('None planned')).toBeOnTheScreen();
    mockMember = memberFixture({
      data: {
        occurrences: [
          occurrence('2026-12-01', { status: 'completed' }),
          occurrence('2026-12-02', { status: 'missed' }),
          occurrence('2026-12-03', { status: 'missed' }),
        ],
      },
    });
    await renderKit(<AnalyticsViewScreen />);
    expect(screen.getByText('1 of 3 planned workouts done')).toBeOnTheScreen();
    expect(screen.getByText('33%')).toBeOnTheScreen();
  });

  it('G-07 explains Epley v2, what stays on v1, and the AC03 example', async () => {
    mockParams = { view: 'formula' };
    await renderKit(<AnalyticsViewScreen />);
    expect(screen.getByText('weight × (1 + reps ÷ 30)')).toBeOnTheScreen();
    expect(screen.getByText(/80 kg for 8 reps gives 101.33 kg/)).toBeOnTheScreen();
    expect(screen.getByText(/1 to 12 reps/)).toBeOnTheScreen();
    expect(screen.getByText(/keep their version 1 estimate/)).toBeOnTheScreen();
  });

  it('shows not found for an unknown view', async () => {
    mockParams = { view: 'nope' };
    await renderKit(<AnalyticsViewScreen />);
    expect(screen.getByText('Page not found')).toBeOnTheScreen();
  });

  it('each view has an empty state for a new member', async () => {
    for (const view of ['volume', 'progression', 'records', 'balance']) {
      mockParams = { view };
      const { unmount } = await renderKit(<AnalyticsViewScreen />);
      expect(screen.getByText('No finished workouts in this range')).toBeOnTheScreen();
      expect(screen.queryByText(/\d+ kg/)).toBeNull();
      unmount();
    }
  });
});

describe('ProgressScreen (I-01)', () => {
  it('shows the latest e1RM per lift and opens analytics', async () => {
    mockMember = memberFixture({ data: { sessions: [ac03()] } });
    await renderKit(<ProgressScreen />);
    expect(screen.getByText('Bench press')).toBeOnTheScreen();
    expect(screen.getByText('One day so far, not enough to compare yet')).toBeOnTheScreen();
    expect(screen.getByText('101.3 kg')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('See all trends'));
    expect(mockPush).toHaveBeenCalledWith('/analytics');
  });

  it('says there are no records when no lift has a load to show', async () => {
    mockMember = memberFixture({ data: { sessions: [session(TODAY, [[8, 0]])] } });
    await renderKit(<ProgressScreen />);
    expect(screen.queryByText('Bench press')).toBeNull();
    expect(screen.getByText('Your lifts will show here')).toBeOnTheScreen();
  });

  it('says how each lift changed, and opens that lift', async () => {
    mockMember = memberFixture({ data: { sessions: [session('2026-11-20', [[8, 70]]), ac03()] } });
    await renderKit(<ProgressScreen />);
    expect(screen.getByText('Up 12.6 kg since 20 Nov')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Bench press'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/analytics/[view]',
      params: {
        view: 'progression',
        range: '90',
        lift: '20000000-0000-4000-8000-000000000001:1:total',
      },
    });
  });

  it('shows this week against the weekly goal, and no plan figure without a plan', async () => {
    mockMember = memberFixture({ data: { sessions: [ac03()] } });
    await renderKit(<ProgressScreen />);
    expect(screen.getByTestId('progress-week')).toHaveTextContent('1/4');
    expect(screen.getByText('3 more to reach your weekly goal.')).toBeOnTheScreen();
    expect(screen.queryByTestId('progress-planned')).toBeNull();
  });
});

describe('SC-3 review findings (empty and offline states)', () => {
  it('Progress strength shows No records to a new member, and no e1RM (box 3)', async () => {
    await renderKit(<ProgressScreen />);
    expect(screen.queryByText(/e1RM/)).toBeNull();
    expect(screen.queryByText(/\d kg/)).toBeNull();
  });

  it('Progress for a new member: 0 workouts this week, no plan figure, no % (box 3)', async () => {
    await renderKit(<ProgressScreen />);
    expect(screen.getByTestId('progress-week')).toHaveTextContent('0/4');
    expect(screen.queryByText(/%/)).toBeNull();
  });

  it('each analytics, progress, goals and body trend screen keeps its data and says it is offline', async () => {
    const screens = [
      [<AnalyticsScreen key="a" />, {}],
      [<AnalyticsViewScreen key="v" />, { view: 'volume' }],
      [<ProgressScreen key="p" />, {}],
      [<GoalsScreen key="g" />, {}],
      [<BodyTrendScreen key="b" />, { metric: 'weight' }],
    ] as const;
    for (const [element, params] of screens) {
      mockMember = memberFixture({
        offline: true,
        data: { sessions: [ac03()], body: [body(TODAY, 78)] },
      });
      mockParams = { ...params };
      const { unmount } = await renderKit(element);
      expect(screen.getByText('You are offline')).toBeOnTheScreen();
      // No load time is known: the banner never makes one up.
      expect(screen.getByText('Showing saved data.')).toBeOnTheScreen();
      expect(screen.queryByText(/Last updated/)).toBeNull();
      unmount();
    }
  });

  // PRD §19.3: one test per screen, so putting `lastUpdated={null}` back on any one of them fails by name.
  it.each([
    ['G-01 Analytics', () => <AnalyticsScreen />, {}],
    ['G-02…G-07 Analytics view', () => <AnalyticsViewScreen />, { view: 'volume' }],
    ['I-01 Progress', () => <ProgressScreen />, {}],
    ['J-01 Goals', () => <GoalsScreen />, {}],
    ['I-03 Body trend', () => <BodyTrendScreen />, { metric: 'weight' }],
  ] as const)(
    '%s says when its saved data was last updated while offline',
    async (_name, element, params) => {
      mockMember = memberFixture({
        offline: true,
        lastLoadedAt: LOADED_AT,
        data: { sessions: [ac03()], body: [body(TODAY, 78)] },
      });
      mockParams = { ...params };
      await renderKit(element());
      expect(screen.getByText('You are offline')).toBeOnTheScreen();
      expect(
        screen.getByText(`Showing saved data. Last updated ${formatDateTime(LOADED_AT, ZONE)}.`),
      ).toBeOnTheScreen();
    },
  );

  it.each([
    ['G-01 Analytics', () => <AnalyticsScreen />, {}],
    ['G-02…G-07 Analytics view', () => <AnalyticsViewScreen />, { view: 'volume' }],
    ['I-01 Progress', () => <ProgressScreen />, {}],
    ['J-01 Goals', () => <GoalsScreen />, {}],
    ['I-03 Body trend', () => <BodyTrendScreen />, { metric: 'weight' }],
  ] as const)(
    '%s says the refresh failed, with Last updated and Try again, when the loaded copy was not kept',
    async (_name, element, params) => {
      mockMember = memberFixture({
        error: 'Storage full',
        lastLoadedAt: LOADED_AT,
        data: { sessions: [ac03()], body: [body(TODAY, 78)] },
      });
      mockParams = { ...params };
      await renderKit(element());
      expect(screen.getByText('Couldn’t refresh')).toBeOnTheScreen();
      expect(
        screen.getByText(`Showing saved data. Last updated ${formatDateTime(LOADED_AT, ZONE)}.`),
      ).toBeOnTheScreen();
      fireEvent.press(screen.getByText('Try again'));
      expect(mockMember.store.sync).toHaveBeenCalled();
    },
  );

  it.each([
    ['B-01 Today', () => <TodayScreen />, {}],
    ['G-01 Analytics', () => <AnalyticsScreen />, {}],
    ['G-02…G-07 Analytics view', () => <AnalyticsViewScreen />, { view: 'volume' }],
    ['I-01 Progress', () => <ProgressScreen />, {}],
    ['J-01 Goals', () => <GoalsScreen />, {}],
    ['I-03 Body trend', () => <BodyTrendScreen />, { metric: 'weight' }],
  ] as const)(
    '%s keeps its saved data with Last updated when the sign-in expired, and offers no retry that would only pause again',
    async (_name, element, params) => {
      mockMember = memberFixture({
        authPaused: true,
        lastLoadedAt: LOADED_AT,
        data: { sessions: [ac03()], body: [body(TODAY, 78)] },
      });
      mockParams = { ...params };
      await renderKit(element());
      expect(screen.getByText('Couldn’t refresh')).toBeOnTheScreen();
      expect(
        screen.getByText(`Showing saved data. Last updated ${formatDateTime(LOADED_AT, ZONE)}.`),
      ).toBeOnTheScreen();
      expect(screen.queryByText('Try again')).toBeNull();
    },
  );

  it('J-01 Goals keeps a saved goal on screen under the offline banner', async () => {
    mockMember = memberFixture({
      offline: true,
      lastLoadedAt: LOADED_AT,
      data: { goals: [goal()], body: [body(TODAY, 78)] },
    });
    await renderKit(<GoalsScreen />);
    expect(screen.getByText(/Last updated/)).toBeOnTheScreen();
    expect(screen.getByText('Reach 75 kg')).toBeOnTheScreen();
  });

  it('falls back to the last 30 days for dates in a link that no calendar gives', async () => {
    mockMember = memberFixture({ data: { sessions: [ac03()] } });
    mockParams = { view: 'volume', range: 'custom', from: '0001-01-01', to: '9999-12-31' };
    await renderKit(<AnalyticsViewScreen />);
    expect(screen.getByLabelText('From, 6 November 2026')).toBeOnTheScreen();
    expect(screen.getByLabelText('To, 5 December 2026')).toBeOnTheScreen();
  });

  it('refuses a custom range longer than a year instead of drawing every day', async () => {
    mockMember = memberFixture({ data: { sessions: [ac03()] } });
    mockParams = { view: 'volume', range: 'custom', from: '2020-01-01', to: TODAY };
    await renderKit(<AnalyticsViewScreen />);
    expect(
      screen.getByText('Choose two dates up to a year apart, the first one earlier.'),
    ).toBeOnTheScreen();
    expect(screen.queryByTestId('trend-chart')).toBeNull();
  });
});
