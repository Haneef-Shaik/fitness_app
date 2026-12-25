/** AP-12: vitamins and minerals on the screens. A listed value shows in label units; an unlisted one never shows as zero. */
import { fireEvent, screen } from '@testing-library/react-native';
import { renderKit, words } from '@/ui/__tests__/kit-harness';
import { ProductCard } from '../barcode/ProductCard';
import { FoodScreen } from '../FoodScreen';
import { formatMicro } from '../micronutrients/format';
import { PortionSheet } from '../PortionSheet';
import { food, meal, memberFixture } from './food-fixtures';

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
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000042' }));
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), canGoBack: () => true }),
  useLocalSearchParams: () => ({}),
  useFocusEffect: (run: () => void) => jest.requireActual('react').useEffect(run, [run]),
}));
jest.mock('@/data/api', () => ({ sendOperation: jest.fn() }));
let mockMember = memberFixture();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(new Date('2026-12-05T06:00:00Z'));
  mockMember = memberFixture();
});
afterEach(() => jest.useRealTimers());

const shown = () => words().join(' | ');

describe('formatMicro', () => {
  it.each([
    ['sodium', { amount: 0.255, unit: 'g' }, '255 mg'],
    ['vitaminD', { amount: 6.7e-6, unit: 'g' }, '6.7 µg'],
    ['iron', { amount: 4.25, unit: 'mg' }, '4.25 mg'],
    ['calcium', { amount: 1200, unit: 'mg' }, '1,200 mg'],
    ['vitaminC', { amount: 0, unit: 'g' }, '0 mg'],
  ] as const)('%s %o reads %s', (key, value, expected) => {
    expect(formatMicro(key, value)).toBe(expected);
  });

  it('never rounds a trace to zero', () => {
    expect(formatMicro('iron', { amount: 1e-12, unit: 'g' })).toBe('<0.000001 mg');
    expect(formatMicro('iron', { amount: 0.000004, unit: 'mg' })).toBe('0.000004 mg');
  });
});

describe('the day’s vitamins and minerals on H-01', () => {
  const day = (...micronutrients: Parameters<typeof meal>[0][]) =>
    (mockMember = memberFixture({ data: { meals: micronutrients.map((over) => meal(over)) } }));

  it('adds up what the items state, says from how many, and shows nothing for the rest', async () => {
    day(
      {
        micronutrients: { iron: { amount: 0.002, unit: 'g' }, sodium: { amount: 100, unit: 'mg' } },
      },
      { micronutrients: { iron: { amount: 1, unit: 'mg' } } },
    );
    await renderKit(<FoodScreen />);
    expect(screen.getByText('Vitamins and minerals')).toBeOnTheScreen();
    expect(screen.getByLabelText('Iron, 3 mg, from all 2 items')).toBeOnTheScreen();
    expect(screen.getByLabelText('Sodium, 100 mg, known from 1 of 2 items')).toBeOnTheScreen();
    expect(screen.getByText(/unknown, not zero/)).toBeOnTheScreen();
    expect(shown()).not.toMatch(/Calcium|Vitamin C|\b0 mg|\b0 µg/);
  });

  it('is absent when no item states any', async () => {
    day({}, { micronutrients: {} });
    await renderKit(<FoodScreen />);
    expect(screen.queryByText('Vitamins and minerals')).toBeNull();
  });
});

describe('a scanned product', () => {
  const card = (over: Parameters<typeof food>[0], mine = false) =>
    renderKit(
      <ProductCard food={food(over)} pack={null} mine={mine} page={null} onReview={jest.fn()} />,
    );

  it('lists what the database lists, per the food’s reference amount', async () => {
    await card({ micronutrients: { sodium: { amount: 0.6, unit: 'g' } } });
    expect(screen.getByLabelText('Sodium, 600 mg')).toBeOnTheScreen();
    expect(shown()).not.toMatch(/Iron/);
  });

  it('says none is listed rather than showing zeros', async () => {
    await card({});
    expect(screen.getByText(/No vitamins or minerals are listed/)).toBeOnTheScreen();
    expect(shown()).not.toMatch(/\b0 mg/);
  });

  it('claims nothing about the database for a food saved earlier, which was not looked up again', async () => {
    await card({}, true);
    expect(screen.queryByText(/No vitamins or minerals are listed/)).toBeNull();
  });
});

describe('the portion preview', () => {
  it('scales what the food states to the amount chosen', async () => {
    const subject = food({ micronutrients: { iron: { amount: 4, unit: 'mg' } } });
    await renderKit(
      <PortionSheet
        subject={{ kind: 'food', food: subject }}
        category="lunch"
        categories={['lunch']}
        date="2026-12-05"
        favourite={false}
        onDismiss={jest.fn()}
        onAdded={jest.fn()}
      />,
    );
    fireEvent.press(screen.getByRole('checkbox', { name: 'Grams' }));
    fireEvent.changeText(screen.getByLabelText('Quantity'), '150');
    expect(screen.getByLabelText('Iron, 6 mg')).toBeOnTheScreen();
    fireEvent.changeText(screen.getByLabelText('Quantity'), '');
    expect(screen.queryByLabelText(/^Iron/)).toBeNull();
  });
});
