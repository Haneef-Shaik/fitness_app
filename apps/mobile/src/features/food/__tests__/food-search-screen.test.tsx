/** H-04 search and H-05 portion sheet: states, household portions through the domain maths, a Save that needs a connection. */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { renderKit, words } from '@/ui/__tests__/kit-harness';
import { FoodSearchScreen } from '../FoodSearchScreen';
import { food, memberFixture, recipe } from './food-fixtures';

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
jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n + 5000).padStart(12, '0')}` };
});
const mockBack = jest.fn();
const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: mockBack, push: mockPush, canGoBack: () => true, replace: jest.fn() }),
  useLocalSearchParams: () => ({ category: 'dinner', date: '2026-12-05' }),
}));
const mockSend = jest.fn();
jest.mock('@/data/api', () => ({ sendOperation: (...args: unknown[]) => mockSend(...args) }));
// The packaged products have their own suite (../packaged): here the catalogue has none.
jest.mock('@/data/food-catalogue', () => ({ searchPackagedFoods: async () => [] }));
let mockMember = memberFixture();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

const paneer = food({
  name: 'Paneer, raw',
  servings: [
    { name: '1 piece', quantity: 25, unit: 'g' },
    { name: '1 glass', quantity: 200, unit: 'ml' },
  ],
});
const sample = () =>
  memberFixture({
    data: { foods: [paneer, food({ name: 'Roti', ownerId: null })], recipes: [recipe()] },
  });

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(new Date('2026-12-05T06:00:00Z'));
  mockSend.mockReset();
  mockBack.mockReset();
  mockPush.mockReset();
  mockMember = sample();
});
afterEach(() => jest.useRealTimers());

describe('FoodSearchScreen (H-04)', () => {
  it('lists foods and recipes, the member’s own first, with the energy of each', async () => {
    await renderKit(<FoodSearchScreen />);
    const text = words().join(' | ');
    expect(text).toContain('Post-workout shake');
    expect(text).toContain('Paneer, raw');
    expect(text.indexOf('Post-workout shake')).toBeLessThan(text.indexOf('Roti'));
    expect(screen.getAllByText('265 kcal').length).toBeGreaterThan(0);
  });

  it('narrows as the member types, and shows the filtered-empty state with a way out when nothing matches', async () => {
    await renderKit(<FoodSearchScreen />);
    fireEvent.changeText(screen.getByLabelText('Search foods'), 'paneer');
    expect(screen.queryByText('Roti')).toBeNull();
    fireEvent.changeText(screen.getByLabelText('Search foods'), 'qqq');
    // Said only once the packaged products are known to have no match either.
    expect(await screen.findByText('No foods match “qqq”')).toBeOnTheScreen();
    fireEvent.press(screen.getByRole('button', { name: 'Clear search' }));
    expect(screen.getByText('Roti')).toBeOnTheScreen();
  });

  it('shows an empty state that offers to create a food when there are no foods at all', async () => {
    mockMember = memberFixture();
    await renderKit(<FoodSearchScreen />);
    expect(screen.getByText('No foods to show yet')).toBeOnTheScreen();
    fireEvent.press(screen.getAllByRole('button', { name: 'Can’t find it? Create a food' })[0]!);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/food-custom',
      params: { category: 'dinner', date: '2026-12-05' },
    });
  });
});

describe('PortionSheet (H-05)', () => {
  const open = async () => {
    await renderKit(<FoodSearchScreen />);
    fireEvent.press(screen.getByRole('button', { name: /Paneer, raw/ }));
  };
  const add = async () => {
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'Add to Dinner' }));
    });
  };

  it('offers the reference unit and only the household portions given in it, and previews the scaled values', async () => {
    await open();
    expect(screen.getByRole('checkbox', { name: '1 piece' })).toBeOnTheScreen();
    expect(screen.queryByRole('checkbox', { name: '1 glass' })).toBeNull();
    expect(screen.getByTestId('portion-preview')).toHaveTextContent(/265 kcal/);
    fireEvent.press(screen.getByRole('checkbox', { name: '1 piece' }));
    fireEvent.changeText(screen.getByLabelText('Quantity'), '2');
    expect(screen.getByTestId('portion-preview')).toHaveTextContent(/133 kcal/);
  });

  it('keeps an unknown nutrient unknown in the preview (a dash, never zero)', async () => {
    mockMember = memberFixture({
      data: {
        foods: [
          food({
            name: 'Mystery dal',
            nutrients: { kcal: 120, protein: null, carbs: 20, fat: 1, fibre: null },
          }),
        ],
      },
    });
    await renderKit(<FoodSearchScreen />);
    fireEvent.press(screen.getByRole('button', { name: /Mystery dal/ }));
    expect(screen.getByTestId('portion-preview')).toHaveTextContent(/Protein—/);
    expect(screen.getByTestId('portion-preview')).not.toHaveTextContent(/Protein0/);
  });

  it('sends a food at the version the member saw, by quantity, to the chosen meal and day', async () => {
    await open();
    fireEvent.changeText(screen.getByLabelText('Quantity'), '150');
    mockSend.mockResolvedValueOnce({});
    await add();
    const op = mockSend.mock.calls[0]![0];
    expect(op.kind).toBe('meal.log');
    expect(op.payload.meal).toMatchObject({
      source: 'food',
      foodId: paneer.id,
      foodVersion: 1,
      amount: { kind: 'reference', quantity: 150, unit: 'g' },
      category: 'dinner',
      localDate: '2026-12-05',
    });
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('sends a household portion by name and count', async () => {
    await open();
    fireEvent.press(screen.getByRole('checkbox', { name: '1 piece' }));
    fireEvent.changeText(screen.getByLabelText('Quantity'), '2');
    mockSend.mockResolvedValueOnce({});
    await add();
    expect(mockSend.mock.calls[0]![0].payload.meal.amount).toEqual({
      kind: 'portion',
      name: '1 piece',
      count: 2,
    });
  });

  it('refuses an unreadable amount: nothing is sent and the Add button is unavailable', async () => {
    await open();
    fireEvent.changeText(screen.getByLabelText('Quantity'), 'abc');
    expect(screen.getByText('Choose a portion or an amount to see the values.')).toBeOnTheScreen();
    await add();
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('a failed Add keeps the sheet and the draft, in the app’s words; the retry sends the same operation', async () => {
    await open();
    mockSend.mockRejectedValueOnce({ code: '', message: 'TypeError: Network request failed' });
    await add();
    expect(screen.getByText(/You’re offline/)).toBeOnTheScreen();
    expect(words().join(' ')).not.toContain('TypeError');
    expect(mockBack).not.toHaveBeenCalled();
    mockSend.mockResolvedValueOnce({});
    await add();
    expect(mockSend.mock.calls[1]![0]).toEqual(mockSend.mock.calls[0]![0]);
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('logs a recipe by servings', async () => {
    await renderKit(<FoodSearchScreen />);
    fireEvent.press(screen.getByRole('button', { name: /Post-workout shake/ }));
    fireEvent.changeText(screen.getByLabelText('Quantity'), '2');
    mockSend.mockResolvedValueOnce({});
    await add();
    expect(mockSend.mock.calls[0]![0].payload.meal).toMatchObject({
      source: 'recipe',
      amount: { kind: 'reference', quantity: 2, unit: 'serving' },
    });
  });

  it('sets a favourite through a command', async () => {
    await open();
    mockSend.mockResolvedValueOnce({});
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'Add to favourites' }));
    });
    expect(mockSend.mock.calls[0]![0]).toMatchObject({
      kind: 'favourite.set',
      entityId: paneer.id,
    });
  });
});
