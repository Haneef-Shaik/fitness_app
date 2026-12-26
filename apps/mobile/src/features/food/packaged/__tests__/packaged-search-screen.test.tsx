/** H-04: branded products from Open Food Facts in food search: found by name, credited, logged as the member's own food. */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { renderKit, words } from '@/ui/__tests__/kit-harness';
import type { PackagedFood } from '@/data/food-catalogue';
import { food, memberFixture, OWNER } from '../../__tests__/food-fixtures';
import { productFood } from '../../barcode/saved-food';
import { FoodSearchScreen } from '../../FoodSearchScreen';
import { packagedProduct } from '../packaged-food';

const mockBrowser = jest.fn();
jest.mock('expo-web-browser', () => ({
  openBrowserAsync: (...args: unknown[]) => mockBrowser(...args),
}));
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
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n + 6000).padStart(12, '0')}` };
});
const mockBack = jest.fn();
const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: mockBack, push: mockPush, canGoBack: () => true, replace: jest.fn() }),
  useLocalSearchParams: () => ({ category: 'dinner', date: '2026-12-05' }),
}));
const mockSend = jest.fn();
jest.mock('@/data/api', () => ({ sendOperation: (...args: unknown[]) => mockSend(...args) }));
const mockSearch = jest.fn();
jest.mock('@/data/food-catalogue', () => ({
  searchPackagedFoods: (...args: unknown[]) => mockSearch(...args),
}));
let mockMember = memberFixture();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

const butter: PackagedFood = {
  code: '8901262010320',
  name: 'Amul Butter',
  brand: 'Amul',
  nutrients: { kcal: 724, protein: 1, carbs: 0, fat: 80, fibre: null },
  portions: [{ name: '10gm', quantity: 10, unit: 'g' }],
};
const ghee: PackagedFood = { ...butter, code: '8901262150019', name: 'Amul Ghee' };
const CREDIT = 'From Open Food Facts · ODbL';

const settle = (ms = 1000) => act(async () => jest.advanceTimersByTimeAsync(ms));
const type = (text: string) => fireEvent.changeText(screen.getByLabelText('Search foods'), text);
const search = async (text: string) => {
  type(text);
  await settle();
};
const press = (name: string | RegExp) =>
  act(async () => {
    fireEvent.press(screen.getByRole('button', { name }));
  });

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(new Date('2026-12-05T06:00:00Z'));
  for (const mock of [mockSend, mockBack, mockPush, mockSearch, mockBrowser]) mock.mockReset();
  mockSearch.mockResolvedValue([butter]);
  mockBrowser.mockResolvedValue({});
  mockMember = memberFixture({ data: { foods: [food({ name: 'Butter chicken' })] } });
});
afterEach(() => jest.useRealTimers());

describe('packaged products in food search', () => {
  it('lists a branded product under the foods on the device, with one credit for the list', async () => {
    mockSearch.mockResolvedValue([butter, ghee]);
    await renderKit(<FoodSearchScreen />);
    await search('butter');
    const text = words().join(' | ');
    expect(text.indexOf('Butter chicken')).toBeLessThan(text.indexOf('Amul Butter'));
    expect(screen.getByText('Packaged products')).toBeOnTheScreen();
    expect(screen.getAllByText('Amul · per 100 g')).toHaveLength(2);
    expect(screen.getByText('Amul Ghee')).toBeOnTheScreen();
    fireEvent.press(screen.getByRole('link', { name: CREDIT }));
    expect(mockBrowser).toHaveBeenCalledWith('https://world.openfoodfacts.org');
  });

  it('asks once the member pauses, not for every letter, and not for one letter', async () => {
    await renderKit(<FoodSearchScreen />);
    await search('b');
    expect(mockSearch).not.toHaveBeenCalled();
    for (const text of ['bu', 'but', 'butt']) type(text);
    await search(' Butter ');
    expect(mockSearch.mock.calls).toEqual([['butter']]);
  });

  it('drops the answer to an earlier search', async () => {
    let late: (items: PackagedFood[]) => void = () => {};
    mockSearch.mockReturnValueOnce(new Promise((resolve) => (late = resolve)));
    await renderKit(<FoodSearchScreen />);
    await search('butter');
    mockSearch.mockResolvedValueOnce([ghee]);
    await search('ghee');
    await act(async () => late([butter]));
    expect(screen.getByText('Amul Ghee')).toBeOnTheScreen();
    expect(screen.queryByText('Amul Butter')).toBeNull();
  });

  it('never says nothing matches while the products are still being looked up', async () => {
    let answer: (items: PackagedFood[]) => void = () => {};
    mockSearch.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await renderKit(<FoodSearchScreen />);
    type('amul');
    expect(screen.queryByText('No foods match “amul”')).toBeNull();
    await settle();
    expect(screen.queryByText('No foods match “amul”')).toBeNull();
    expect(screen.getByText('Looking for packaged products…')).toBeOnTheScreen();
    await act(async () => answer([]));
    expect(screen.getByText('No foods match “amul”')).toBeOnTheScreen();
  });

  it('finds products for a member with no foods on the device', async () => {
    mockMember = memberFixture();
    await renderKit(<FoodSearchScreen />);
    expect(screen.getByText('No foods to show yet')).toBeOnTheScreen();
    await search('butter');
    expect(screen.getByText('Amul Butter')).toBeOnTheScreen();
    expect(screen.queryByText('No foods to show yet')).toBeNull();
  });

  it('says a failed lookup failed, keeps the foods on the device, and tries again', async () => {
    mockSearch.mockRejectedValueOnce(new Error('TypeError: Network request failed'));
    await renderKit(<FoodSearchScreen />);
    await search('butter');
    expect(screen.getByText('Butter chicken')).toBeOnTheScreen();
    expect(screen.getByText('Packaged products didn’t load.')).toBeOnTheScreen();
    expect(words().join(' ')).not.toContain('TypeError');
    await press('Try again');
    await settle();
    expect(screen.getByText('Amul Butter')).toBeOnTheScreen();
  });

  it('forgets an old failure when it asks again', async () => {
    mockSearch.mockRejectedValueOnce(new Error('lost'));
    await renderKit(<FoodSearchScreen />);
    await search('butter');
    await search('');
    mockSearch.mockReturnValueOnce(new Promise(() => {}));
    await search('butter');
    expect(screen.queryByText('Packaged products didn’t load.')).toBeNull();
    expect(screen.getByText('Looking for packaged products…')).toBeOnTheScreen();
  });

  it('does not ask offline, and says why there are no products', async () => {
    mockMember = memberFixture({ offline: true });
    await renderKit(<FoodSearchScreen />);
    await search('butter');
    expect(mockSearch).not.toHaveBeenCalled();
    expect(
      screen.getByText('You’re offline, so packaged products can’t be searched.'),
    ).toBeOnTheScreen();
  });

  it('keeps products out of the scopes that list only what the member has', async () => {
    mockMember = memberFixture({
      data: { foods: [food({ name: 'Old butter', ownerId: OWNER, archived: true })] },
    });
    await renderKit(<FoodSearchScreen />);
    await search('butter');
    for (const scope of ['My foods', 'Archived', 'Recipes', 'Favourites']) {
      fireEvent.press(screen.getByRole('checkbox', { name: scope }));
      await settle();
      expect(screen.queryByText('Amul Butter')).toBeNull();
      expect(screen.queryByText('Packaged products')).toBeNull();
    }
  });

  it('lists a product the member already logged once, as their own food, still credited', async () => {
    const saved = productFood(
      packagedProduct(butter),
      '00000000-0000-4000-8000-000000000777',
      OWNER,
    );
    mockMember = memberFixture({ data: { foods: [saved] } });
    await renderKit(<FoodSearchScreen />);
    await search('butter');
    expect(screen.getAllByText('Amul Butter')).toHaveLength(1);
    expect(screen.getByText(CREDIT)).toBeOnTheScreen();
    await press(/Amul Butter/);
    mockSend.mockResolvedValue({});
    await press('Add to Dinner');
    expect(mockSend.mock.calls.map(([op]) => op.kind)).toEqual(['meal.log']);
  });
});

describe('logging a packaged product', () => {
  const open = async () => {
    await renderKit(<FoodSearchScreen />);
    await search('butter');
    await press(/Amul Butter/);
  };

  it('saves it as the member’s own food with its credit, then logs that food', async () => {
    await open();
    // The product itself links to its own page.
    fireEvent.press(screen.getByRole('link', { name: `${CREDIT}, Amul Butter` }));
    expect(mockBrowser).toHaveBeenCalledWith(
      'https://world.openfoodfacts.org/product/8901262010320',
    );
    // Not on the server yet, so it can be neither a favourite nor edited.
    expect(screen.queryByRole('button', { name: 'Add to favourites' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit food' })).toBeNull();
    fireEvent.press(screen.getByRole('checkbox', { name: '10gm' }));
    mockSend.mockResolvedValue({});
    await press('Add to Dinner');
    const [save, log] = mockSend.mock.calls.map(([op]) => op);
    expect(save).toMatchObject({ kind: 'food.save', ownerId: OWNER, baseRevision: 0 });
    expect(save.payload.food).toMatchObject({
      name: 'Amul Butter',
      brand: 'Amul',
      nutrients: { kcal: 724, fibre: null },
      source:
        'Open Food Facts (ODbL) · barcode 8901262010320 · https://world.openfoodfacts.org/product/8901262010320',
    });
    expect(log).toMatchObject({
      kind: 'meal.log',
      payload: {
        meal: {
          source: 'food',
          foodId: save.entityId,
          foodVersion: 1,
          amount: { kind: 'portion', name: '10gm', count: 1 },
          category: 'dinner',
          localDate: '2026-12-05',
        },
      },
    });
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('never makes a second food: a retry, even after closing the sheet, sends the same save', async () => {
    await open();
    mockSend.mockResolvedValueOnce({});
    mockSend.mockRejectedValueOnce({ code: '', message: 'TypeError: Network request failed' });
    await press('Add to Dinner');
    expect(screen.getByText(/You’re offline/)).toBeOnTheScreen();
    expect(mockBack).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.press(screen.getAllByRole('button', { name: 'Close' })[0]!);
    });
    await press(/Amul Butter/);
    mockSend.mockResolvedValue({});
    await press('Add to Dinner');
    const saves = mockSend.mock.calls.map(([op]) => op).filter((op) => op.kind === 'food.save');
    expect(saves).toHaveLength(2);
    expect(saves[1].id).toBe(saves[0].id);
    expect(saves[1].entityId).toBe(saves[0].entityId);
    expect(saves[1].payload).toEqual(saves[0].payload);
  });

  it('keeps the ids of a save whose reply was lost, even after the search is cleared and typed again', async () => {
    await open();
    mockSend.mockRejectedValueOnce({ code: '', message: 'TypeError: Network request failed' });
    await press('Add to Dinner');
    await act(async () => {
      fireEvent.press(screen.getAllByRole('button', { name: 'Close' })[0]!);
    });
    await search('');
    fireEvent.press(screen.getByRole('checkbox', { name: 'My foods' }));
    fireEvent.press(screen.getByRole('checkbox', { name: 'All' }));
    await search('butter');
    await press(/Amul Butter/);
    mockSend.mockResolvedValue({});
    await press('Add to Dinner');
    const [first, again, log] = mockSend.mock.calls.map(([op]) => op);
    expect([first.kind, again.kind, log.kind]).toEqual(['food.save', 'food.save', 'meal.log']);
    expect([again.id, again.entityId]).toEqual([first.id, first.entityId]);
  });

  it('logs the saved copy, without saving again, once the save has reached the device', async () => {
    await open();
    mockSend.mockResolvedValueOnce({});
    mockSend.mockRejectedValueOnce({ code: '', message: 'TypeError: Network request failed' });
    await press('Add to Dinner');
    const [save, lost] = mockSend.mock.calls.map(([op]) => op);
    await act(async () => {
      fireEvent.press(screen.getAllByRole('button', { name: 'Close' })[0]!);
    });
    mockMember = memberFixture({
      data: { foods: [productFood(packagedProduct(butter), save.entityId, OWNER)] },
    });
    await search('amul');
    expect(screen.getAllByText('Amul Butter')).toHaveLength(1);
    await press(/Amul Butter/);
    mockSend.mockResolvedValue({});
    await press('Add to Dinner');
    const resent = mockSend.mock.calls.slice(2).map(([op]) => op);
    expect(resent.map((op) => op.kind)).toEqual(['meal.log']);
    expect(resent[0].payload.meal.foodId).toBe(lost.payload.meal.foodId);
  });
});
