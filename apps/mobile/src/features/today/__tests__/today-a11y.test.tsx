/**
 * QA-3 box 2: the Today screen (B-01) at 200% text, in Hindi, and with Reduce Motion: every control has a role and a name and
 * 48 dp to press. Device notes are in docs/evidence/a11y-audit.md.
 */
import { act } from '@testing-library/react-native';
import { setCurrentLocale } from '@/lib/i18n';
import { createTheme } from '@/theme/theme';
import { momentum } from '@/theme/themes/momentum';
import { renderKit } from '@/ui/__tests__/kit-harness';
import {
  controls,
  pressablesWithoutRole,
  smallControls,
  textSizes,
  unnamedControls,
} from '@/ui/__tests__/a11y-audit';
import { TodayScreen } from '../TodayScreen';
import {
  body,
  goal,
  memberFixture,
  occurrence,
  programme,
  TODAY,
  type MemberFixture,
} from '../../progress/__tests__/member-fixtures';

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
  setItem: jest.fn(async (key: string, value: string) => {
    mockStorage.set(key, value);
  }),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), push: mockPush, canGoBack: () => true, replace: jest.fn() }),
}));
let mockMember: MemberFixture = memberFixture();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

const TOUCH_TARGET = createTheme(momentum, 'dark', 'ios').dimensions.touchTarget;

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(new Date('2026-12-05T06:00:00Z'));
  mockStorage.clear();
  mockMember = memberFixture({
    data: {
      body: [body(TODAY, 78)],
      goals: [goal()],
      programmes: [programme()],
      occurrences: [occurrence(TODAY)],
    },
  });
});
afterEach(async () => {
  // Let the device-preference reads that the screen started settle inside act, before the test environment goes.
  await act(async () => {});
  jest.useRealTimers();
  setCurrentLocale('en');
});

describe.each([
  ['English', 'en', 1, false],
  ['English at 200% text', 'en', 2, false],
  ['Hindi at 200% text', 'hi', 2, false],
  ['English with Reduce Motion', 'en', 1, true],
] as const)('Today, %s', (_name, locale, fontScale, reduced) => {
  it('gives a screen reader a role and a name on every control, 48 dp to press, and room for every line', async () => {
    setCurrentLocale(locale);
    await renderKit(<TodayScreen />, { fontScale, reduced });
    expect(controls().some((c) => c.props.accessibilityRole === 'button')).toBe(true);
    expect(unnamedControls()).toEqual([]);
    expect(pressablesWithoutRole()).toEqual([]);
    expect(smallControls(TOUCH_TARGET)).toEqual([]);
    expect(textSizes().clipped).toEqual([]);
  });
});

describe('Today and the system text size', () => {
  it('draws its smallest text twice as large at 200% and never makes any text smaller', async () => {
    const first = await renderKit(<TodayScreen />, { fontScale: 1 });
    const normal = textSizes().sizes;
    first.unmount();
    await renderKit(<TodayScreen />, { fontScale: 2 });
    const large = textSizes().sizes;
    expect(Math.min(...large)).toBeCloseTo(Math.min(...normal) * 2, 0);
    expect(Math.max(...large)).toBeGreaterThanOrEqual(Math.max(...normal));
  });
});
