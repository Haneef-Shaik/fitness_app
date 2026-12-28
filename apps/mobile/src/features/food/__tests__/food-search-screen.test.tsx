/** H-04 search and H-05 portion sheet: states, household portions through the domain maths, a Save that needs a connection. */
import { act, fireEvent, renderHook, screen } from '@testing-library/react-native';
import { renderKit, words } from '@/ui/__tests__/kit-harness';
import { useDiaryNotice } from '../diary-notice';
import { FoodSearchScreen } from '../FoodSearchScreen';
import { food, meal, memberFixture, OWNER, recipe } from './food-fixtures';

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
const mockReplace = jest.fn();
const mockDismissTo = jest.fn();
const MEAL = { category: 'dinner', date: '2026-12-05' };
let mockParams: { category?: string; date?: string } = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({
    back: mockBack,
    push: mockPush,
    canGoBack: () => true,
    replace: mockReplace,
    dismissTo: mockDismissTo,
  }),
  useLocalSearchParams: () => mockParams,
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
  mockReplace.mockReset();
  mockDismissTo.mockReset();
  mockParams = MEAL;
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

  it('shows an empty state that offers to create a food or quick add when there are no foods at all', async () => {
    mockMember = memberFixture();
    await renderKit(<FoodSearchScreen />);
    expect(screen.getByText('No foods to show yet')).toBeOnTheScreen();
    fireEvent.press(screen.getByRole('button', { name: 'Create a food' }));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/food-custom', params: MEAL });
    fireEvent.press(screen.getByRole('button', { name: 'Quick add' }));
    expect(mockReplace).toHaveBeenCalledWith({ pathname: '/food-quick', params: MEAL });
  });

  it('puts the foods logged lately first until something is typed, each listed once', async () => {
    const roti = food({ name: 'Roti' });
    mockMember = memberFixture({
      data: {
        foods: [food({ name: 'Almonds' }), roti],
        meals: [meal({ label: 'Roti', foodId: roti.id })],
      },
    });
    await renderKit(<FoodSearchScreen />);
    const listed = () =>
      words().filter((w) => ['Recent', 'Roti', 'All foods', 'Almonds'].includes(w));
    expect(listed()).toEqual(['Recent', 'Roti', 'All foods', 'Almonds']);
    fireEvent.changeText(screen.getByLabelText('Search foods'), 'o');
    expect(screen.queryByText('Recent')).toBeNull();
  });

  it('shows a recent food as it was logged last time, and any other per its reference amount', async () => {
    const roti = food({ name: 'Roti' });
    const milk = food({ name: 'Milk', brand: 'Amul' });
    mockMember = memberFixture({
      data: {
        foods: [food({ name: 'Almonds' }), roti, milk],
        meals: [
          {
            ...meal({ foodId: roti.id, quantity: 80, unit: 'g', nutrients: { kcal: 240 } }),
            portion: { name: 'piece', count: 2 },
          },
          meal({ foodId: milk.id, quantity: 250, unit: 'ml', nutrients: { kcal: null } }),
        ],
      },
    });
    await renderKit(<FoodSearchScreen />);
    expect(screen.getByText('Last time: 2 × piece')).toBeOnTheScreen();
    expect(screen.getByText('240 kcal')).toBeOnTheScreen();
    expect(screen.getByText('Amul · Last time: 250 ml')).toBeOnTheScreen();
    expect(screen.getAllByText(/^per 100 g$/)).toHaveLength(1);
    fireEvent.changeText(screen.getByLabelText('Search foods'), 'roti');
    expect(screen.queryByText(/Last time/)).toBeNull();
  });

  it('shows the archived filter only under My foods, and only to a member with archived foods', async () => {
    const archived = () => screen.queryByRole('checkbox', { name: 'Archived' });
    const first = await renderKit(<FoodSearchScreen />);
    fireEvent.press(screen.getByRole('checkbox', { name: 'My foods' }));
    expect(archived()).toBeNull();
    first.unmount();
    mockMember = memberFixture({
      data: { foods: [food({ name: 'Old dal', ownerId: OWNER, archived: true })] },
    });
    await renderKit(<FoodSearchScreen />);
    expect(archived()).toBeNull();
    fireEvent.press(screen.getByRole('checkbox', { name: 'My foods' }));
    fireEvent.press(archived()!);
    expect(screen.getByText('Old dal')).toBeOnTheScreen();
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

  it('starts on the food’s own portion, says what it weighs, and offers only portions given in the reference unit', async () => {
    await open();
    expect(screen.getByRole('checkbox', { name: '1 piece' })).toBeOnTheScreen();
    expect(screen.queryByRole('checkbox', { name: '1 glass' })).toBeNull();
    const preview = screen.getByTestId('portion-preview');
    expect(screen.getByRole('checkbox', { name: '1 piece' })).toBeChecked();
    expect(preview).toHaveTextContent(/1 piece = 25 g/);
    expect(preview).toHaveTextContent(/66 kcal/);
    fireEvent.press(screen.getByRole('button', { name: 'Increase amount' }));
    expect(screen.getByLabelText('Quantity')).toHaveDisplayValue('2');
    expect(preview).toHaveTextContent(/2 × 1 piece = 50 g/);
    expect(preview).toHaveTextContent(/133 kcal/);
    fireEvent.press(screen.getByRole('checkbox', { name: 'Grams' }));
    expect(screen.getByLabelText('Quantity')).toHaveDisplayValue('100');
    expect(preview).toHaveTextContent(/265 kcal/);
  });

  describe('a food logged before', () => {
    const katori = { name: 'katori', quantity: 150, unit: 'g' as const };
    const dal = food({ name: 'Dal', servings: [katori] });
    const openLogged = async (
      last: { quantity: number; unit: string; portion: { name: string; count: number } | null },
      { typed = '', drafts = {} }: { typed?: string; drafts?: Record<string, unknown> } = {},
    ) => {
      mockMember = memberFixture({
        data: { foods: [dal], meals: [{ ...meal({ foodId: dal.id }), ...last }] },
      });
      Object.assign(mockMember.drafts, drafts);
      await renderKit(<FoodSearchScreen />);
      if (typed) fireEvent.changeText(screen.getByLabelText('Search foods'), typed);
      fireEvent.press(screen.getByRole('button', { name: /^Dal/ }));
    };
    const twoKatori = { quantity: 300, unit: 'g', portion: { name: 'katori', count: 2 } };
    const amount = () => screen.getByLabelText('Quantity');
    const measure = (name: string) => screen.getByRole('checkbox', { name });

    it('opens on the portion and count its row says', async () => {
      await openLogged(twoKatori);
      expect(measure('katori')).toBeChecked();
      expect(amount()).toHaveDisplayValue('2');
    });

    it('opens on the weight its row says', async () => {
      await openLogged({ quantity: 180, unit: 'g', portion: null });
      expect(measure('Grams')).toBeChecked();
      expect(amount()).toHaveDisplayValue('180');
    });

    it.each([
      ['a portion the food no longer has', { ...twoKatori, portion: { name: 'bowl', count: 2 } }],
      ['another unit', { quantity: 200, unit: 'ml', portion: null }],
    ])('opens as usual after %s', async (_what, last) => {
      await openLogged(last);
      expect(measure('katori')).toBeChecked();
      expect(amount()).toHaveDisplayValue('1');
    });

    it('opens as usual when it was searched for', async () => {
      await openLogged(twoKatori, { typed: 'dal' });
      expect(amount()).toHaveDisplayValue('1');
    });

    it('keeps an amount typed earlier for this day', async () => {
      const kept = { choice: 'reference', amount: '90' };
      await openLogged(twoKatori, { drafts: { [`portion:2026-12-05:${dal.id}`]: kept } });
      expect(measure('Grams')).toBeChecked();
      expect(amount()).toHaveDisplayValue('90');
    });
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
    fireEvent.press(screen.getByRole('checkbox', { name: 'Grams' }));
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
    expect(screen.getByText('Enter an amount to see the values.')).toBeOnTheScreen();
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

  it('says where an item is whose first add did arrive, and the next add is a new one', async () => {
    await open();
    mockSend.mockRejectedValueOnce({ code: '40001', message: 'Meal item already exists' });
    mockMember.store.getSnapshot.mockImplementation(() => ({
      data: {
        ...mockMember.data,
        meals: [meal({ id: mockSend.mock.calls[0]![0].entityId, category: 'lunch' })],
      },
    }));
    await add();
    expect(screen.getByText(/already added to Lunch/)).toBeOnTheScreen();
    expect(mockBack).not.toHaveBeenCalled();
    mockSend.mockResolvedValueOnce({});
    await add();
    const [first, second] = mockSend.mock.calls.map(([operation]) => operation);
    expect(second.entityId).not.toBe(first.entityId);
    expect(second.id).not.toBe(first.id);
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

  it('puts adding first: the small actions for the food itself come after it', async () => {
    mockMember = memberFixture({ data: { foods: [food({ name: 'My dal', ownerId: OWNER })] } });
    await renderKit(<FoodSearchScreen />);
    fireEvent.press(screen.getByRole('button', { name: /My dal/ }));
    const names = screen.getAllByRole('button').map((b) => b.props.accessibilityLabel as string);
    const order = ['Add to Dinner', 'Add to favourites', 'Edit food'].map((n) => names.indexOf(n));
    expect(order[0]).toBeGreaterThan(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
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

  it('hands the diary a confirmation for the meal chosen in the sheet, and adds to that meal', async () => {
    await open();
    fireEvent.press(screen.getByRole('checkbox', { name: 'Snack' }));
    mockSend.mockResolvedValueOnce({});
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'Add to Snack' }));
    });
    const { entityId, payload } = mockSend.mock.calls[0]![0];
    expect(payload.meal.category).toBe('snack');
    const { result } = renderHook(() => useDiaryNotice(OWNER));
    expect(result.current).toMatchObject({
      kind: 'added',
      id: entityId,
      category: 'snack',
      date: '2026-12-05',
    });
  });

  it('opened without a meal, it uses the time of day and ends on the diary', async () => {
    // 11:30 in the member’s time zone.
    mockParams = {};
    await open();
    mockSend.mockResolvedValueOnce({});
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'Add to Lunch' }));
    });
    expect(mockSend.mock.calls[0]![0].payload.meal).toMatchObject({
      category: 'lunch',
      localDate: '2026-12-05',
    });
    expect(mockDismissTo).toHaveBeenCalledWith('/food');
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('says so when a recipe’s figure leaves out ingredients with missing values', async () => {
    mockMember = memberFixture({ data: { recipes: [recipe({ incomplete: true })] } });
    await renderKit(<FoodSearchScreen />);
    expect(screen.getByText(/Some ingredients have missing values/)).toBeOnTheScreen();
    fireEvent.press(screen.getByRole('button', { name: /Post-workout shake/ }));
    expect(screen.getByTestId('portion-preview')).toHaveTextContent(
      /Some ingredients have missing values/,
    );
  });
});
