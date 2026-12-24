/** H-01 Food diary: AC18 through the screen, the §19.3 states, and the way into every food destination. */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { renderKit, words } from '@/ui/__tests__/kit-harness';
import { FoodScreen } from '../FoodScreen';
import { meal, memberFixture, recipe, target, TODAY } from './food-fixtures';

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
  useRouter: () => ({ push: mockPush, back: jest.fn(), canGoBack: () => true, replace: jest.fn() }),
}));
let mockMember = memberFixture();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(new Date('2026-12-05T06:00:00Z'));
  mockPush.mockReset();
  mockMember = memberFixture();
});
afterEach(() => jest.useRealTimers());

const text = () => words().join(' | ');

describe('FoodScreen (H-01), AC18', () => {
  it('an unlogged day says Not logged, with an empty state and no zero figure anywhere', async () => {
    await renderKit(<FoodScreen />);
    expect(screen.getByText('Not logged')).toBeOnTheScreen();
    expect(screen.getByText('Nothing logged for this day')).toBeOnTheScreen();
    expect(words().filter((w) => /^0(\.0+)?$/.test(w.trim()))).toEqual([]);
    expect(text()).not.toMatch(/\b0 kcal\b|\b0 g\b/);
  });

  it('shows a value no item states as a dash and the day as a known subtotal, never as zero', async () => {
    mockMember = memberFixture({
      data: { meals: [meal({ nutrients: { kcal: null, protein: 20 } })], targets: [target()] },
    });
    await renderKit(<FoodScreen />);
    expect(screen.getAllByText('Known subtotal · some values unknown').length).toBeGreaterThan(0);
    expect(screen.getByText(/^— of 2,300 kcal$/)).toBeOnTheScreen();
    expect(screen.getAllByText('Known for 0 of 1 logged').length).toBeGreaterThan(0);
  });

  it('prints how many logged items state each nutrient (coverage), and none on an empty day', async () => {
    mockMember = memberFixture({
      data: {
        meals: [
          meal({ nutrients: { kcal: 500, protein: null } }),
          meal({ nutrients: { kcal: 300, protein: 20 } }),
        ],
      },
    });
    const first = await renderKit(<FoodScreen />);
    expect(screen.getByText('Known for 1 of 2 logged')).toBeOnTheScreen();
    first.unmount();
    mockMember = memberFixture();
    await renderKit(<FoodScreen />);
    expect(screen.queryByText(/Known for/)).toBeNull();
  });

  it('says nothing about coverage when every logged item states the value', async () => {
    mockMember = memberFixture({
      data: { meals: [meal({ nutrients: { kcal: 500, protein: 20, carbs: 40, fat: 10 } })] },
    });
    await renderKit(<FoodScreen />);
    expect(screen.queryByText(/Known for/)).toBeNull();
  });

  it('allows a day over target and says by how much', async () => {
    mockMember = memberFixture({
      data: { meals: [meal({ nutrients: { kcal: 2600, protein: 120 } })], targets: [target()] },
    });
    await renderKit(<FoodScreen />);
    expect(screen.getByText('300 kcal over target')).toBeOnTheScreen();
    expect(screen.getByText('20 g left')).toBeOnTheScreen();
  });

  it('does not count a deleted item', async () => {
    mockMember = memberFixture({
      data: { meals: [meal({ nutrients: { kcal: 900 }, deletedAt: '2026-12-05T08:00:00Z' })] },
    });
    await renderKit(<FoodScreen />);
    expect(screen.getByText('Not logged')).toBeOnTheScreen();
  });
});

describe('FoodScreen states and navigation', () => {
  it('keeps the saved diary when offline, with a banner and no spinner in its place', async () => {
    mockMember = memberFixture({ offline: true, data: { meals: [meal()], targets: [target()] } });
    await renderKit(<FoodScreen />);
    expect(screen.getByText('You are offline')).toBeOnTheScreen();
    expect(screen.getByText('Dal tadka')).toBeOnTheScreen();
  });

  it('moves a day back and forward and shows that day’s meals', async () => {
    mockMember = memberFixture({
      data: { meals: [meal({ label: 'Poha', localDate: '2026-12-04', category: 'breakfast' })] },
    });
    await renderKit(<FoodScreen />);
    expect(screen.queryByText('Poha')).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: 'Previous day' }));
    expect(screen.getByText('Poha')).toBeOnTheScreen();
    fireEvent.press(screen.getByRole('button', { name: 'Next day' }));
    expect(screen.queryByText('Poha')).toBeNull();
  });

  it('opens a meal and offers the add-food sheet with every manual way in', async () => {
    mockMember = memberFixture({ data: { meals: [meal()], recipes: [recipe()] } });
    await renderKit(<FoodScreen />);
    fireEvent.press(screen.getByRole('button', { name: /Lunch/ }));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/food-meal',
      params: { category: 'lunch', date: TODAY },
    });
    fireEvent.press(screen.getByRole('button', { name: 'Add food' }));
    for (const label of [
      'Search foods',
      'Scan a barcode',
      'Photograph a meal',
      'Describe a meal',
      'Quick add',
      'Recipes',
      'New food',
    ])
      expect(screen.getByRole('button', { name: new RegExp(label) })).toBeOnTheScreen();
    // The plan's locked state lives on the AI screens (G15), never on this sheet.
    expect(text()).not.toMatch(/Snap|Pro\b/);
  });

  it.each([
    [/^Photograph a meal/, '/food-ai-photo'],
    [/^Describe a meal/, '/food-ai-describe'],
  ])('opens the AI way %s with the meal and date', async (name, pathname) => {
    await renderKit(<FoodScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Add food' }));
    fireEvent.press(screen.getByRole('checkbox', { name: 'Dinner' }));
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name }));
    });
    expect(mockPush).toHaveBeenCalledWith({
      pathname,
      params: { category: 'dinner', date: TODAY },
    });
  });

  it('sends the chosen way in with the chosen meal and date', async () => {
    await renderKit(<FoodScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Add food' }));
    fireEvent.press(screen.getByRole('checkbox', { name: 'Dinner' }));
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: /^Quick add/ }));
    });
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/food-quick',
      params: { category: 'dinner', date: TODAY },
    });
  });

  it('opens the barcode scanner for the chosen meal and date (AP-7)', async () => {
    await renderKit(<FoodScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Add food' }));
    fireEvent.press(screen.getByRole('checkbox', { name: 'Dinner' }));
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: /^Scan a barcode/ }));
    });
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/food-barcode',
      params: { category: 'dinner', date: TODAY },
    });
  });

  it('does not carry a meal chosen in an earlier opening into the next one', async () => {
    await renderKit(<FoodScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Add food' }));
    fireEvent.press(screen.getByRole('checkbox', { name: 'Dinner' }));
    fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    fireEvent.press(screen.getByRole('button', { name: /^Lunch/ }));
    fireEvent.press(screen.getByRole('button', { name: 'Add food' }));
    expect(screen.getByRole('checkbox', { name: 'Dinner' })).not.toBeChecked();
  });

  it('offers a retry that syncs again when the member is offline', async () => {
    mockMember = memberFixture({ offline: true });
    await renderKit(<FoodScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(mockMember.store.sync).toHaveBeenCalled();
  });
});
