/** H-10 custom food: create, edit as a new version (AC15 through the UI), and the same offline-safe Save as every food command. */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { renderKit, words } from '@/ui/__tests__/kit-harness';
import { CustomFoodScreen } from '../CustomFoodScreen';
import { food, memberFixture, OWNER } from './food-fixtures';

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
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n + 7000).padStart(12, '0')}` };
});
const mockBack = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: mockBack, push: jest.fn(), canGoBack: () => true, replace: jest.fn() }),
  useLocalSearchParams: () => mockParams,
}));
const mockSend = jest.fn();
jest.mock('@/data/api', () => ({ sendOperation: (...args: unknown[]) => mockSend(...args) }));
let mockMember = memberFixture();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

beforeEach(() => {
  mockSend.mockReset();
  mockBack.mockReset();
  mockParams = {};
  mockMember = memberFixture();
});

const type = (label: string, value: string) =>
  fireEvent.changeText(screen.getByLabelText(label), value);
const openMore = () => fireEvent.press(screen.getByRole('button', { name: /^Add more/ }));
const save = async () => {
  await act(async () => {
    fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  });
};

describe('CustomFoodScreen: create', () => {
  it('sends only through the store’s online write, so a refusal while offline sends nothing and keeps the form', async () => {
    await renderKit(<CustomFoodScreen />);
    type('Name', 'Rajma');
    type('Calories', '142');
    mockMember.store.onlineWrite.mockRejectedValueOnce(new Error('offline'));
    await save();
    expect(mockMember.store.onlineWrite).toHaveBeenCalledTimes(1);
    expect(mockSend).not.toHaveBeenCalled();
    expect(mockBack).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue('Rajma')).toBeOnTheScreen();
  });

  it('saves a new food at base 0 with blank nutrients unknown and a serving in the reference unit', async () => {
    await renderKit(<CustomFoodScreen />);
    type('Name', "Mom's rajma");
    type('Calories', '142');
    type('Protein (g)', '8.7');
    openMore();
    fireEvent.press(screen.getByRole('button', { name: 'Add a serving' }));
    type('Serving name', '1 katori');
    type('Amount in g', '150');
    mockSend.mockResolvedValueOnce({});
    await save();
    const op = mockSend.mock.calls[0]![0];
    expect(op).toMatchObject({ kind: 'food.save', baseRevision: 0 });
    expect(op.payload.food).toMatchObject({
      name: "Mom's rajma",
      referenceQuantity: 100,
      referenceUnit: 'g',
      nutrients: { kcal: 142, protein: 8.7, carbs: null, fat: null, fibre: null },
      servings: [{ name: '1 katori', quantity: 150, unit: 'g' }],
    });
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('needs a name and calories or a macro before anything is sent', async () => {
    await renderKit(<CustomFoodScreen />);
    await save();
    expect(screen.getByText('Enter a name.')).toBeOnTheScreen();
    type('Name', 'Water');
    type('Fibre (g)', '3');
    await save();
    expect(
      screen.getByText('Enter calories or at least one of protein, carbs or fat.'),
    ).toBeOnTheScreen();
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('warns on a calories and macros mismatch without changing the stated calories', async () => {
    await renderKit(<CustomFoodScreen />);
    type('Name', 'Odd bar');
    type('Calories', '50');
    type('Protein (g)', '30');
    type('Carbs (g)', '30');
    type('Fat (g)', '20');
    expect(
      screen.getByText(/The calories don’t match the protein, carbs and fat/),
    ).toBeOnTheScreen();
    mockSend.mockResolvedValueOnce({});
    await save();
    expect(mockSend.mock.calls[0]![0].payload.food.nutrients.kcal).toBe(50);
  });

  it('keeps the draft on a failed Save and never draws the server’s words', async () => {
    await renderKit(<CustomFoodScreen />);
    type('Name', 'Rajma');
    type('Calories', '142');
    mockSend.mockRejectedValueOnce({ code: '22023', message: 'insert into foods secret' });
    await save();
    expect(words().join(' ')).not.toContain('secret');
    expect(screen.getByText(/Some values aren’t valid/)).toBeOnTheScreen();
    expect(mockBack).not.toHaveBeenCalled();
  });
});

describe('CustomFoodScreen: what waits behind Add more', () => {
  const HIDDEN = ['Brand (optional)', 'Where the numbers are from (optional)'];
  const shown = () => HIDDEN.filter((label) => screen.queryByLabelText(label));

  it('starts with the name, the amount and the numbers only', async () => {
    await renderKit(<CustomFoodScreen />);
    expect(shown()).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Add a serving' })).toBeNull();
    openMore();
    expect(shown()).toEqual(HIDDEN);
    expect(screen.getByRole('button', { name: 'Add a serving' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /^Add more/ })).toBeNull();
  });

  it.each([
    ['a brand', { brand: 'Amul' }],
    ['a serving', { servings: [{ name: 'cup', quantity: 200, unit: 'g' as const }] }],
    ['a source', { source: 'My own scales' }],
    ['a vitamin', { micronutrients: { iron: { amount: 4, unit: 'mg' as const } } }],
  ])('is open for a food that has %s', async (_what, over) => {
    const mine = food({ ownerId: OWNER, source: '', servings: [], ...over });
    mockMember = memberFixture({ data: { foods: [mine] } });
    mockParams = { id: mine.id };
    await renderKit(<CustomFoodScreen />);
    expect(shown()).toEqual(HIDDEN);
  });

  it('shows the field a kept draft cannot be saved with', async () => {
    const mine = food({ ownerId: OWNER, source: '', servings: [] });
    mockMember = memberFixture({
      data: { foods: [mine] },
      drafts: { [`food:${mine.id}`]: { servings: [{ name: 'cup', quantity: 'lots' }] } },
    });
    mockParams = { id: mine.id };
    await renderKit(<CustomFoodScreen />);
    await save();
    expect(mockSend).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toBeOnTheScreen();
    expect(screen.getByDisplayValue('lots')).toBeOnTheScreen();
  });

  it('still warns about vitamins that belong to another amount in a kept draft', async () => {
    const mine = food({
      ownerId: OWNER,
      source: '',
      servings: [],
      micronutrients: { iron: { amount: 4, unit: 'mg' } },
    });
    mockMember = memberFixture({
      data: { foods: [mine] },
      drafts: { [`food:${mine.id}`]: { quantity: '30' } },
    });
    mockParams = { id: mine.id };
    await renderKit(<CustomFoodScreen />);
    expect(screen.getByText(/were for another amount/)).toBeOnTheScreen();
  });

  it('stays open when the last thing in it is cleared', async () => {
    await renderKit(<CustomFoodScreen />);
    openMore();
    type('Brand (optional)', 'A');
    type('Brand (optional)', '');
    expect(shown()).toEqual(HIDDEN);
  });
});

describe('CustomFoodScreen: edit (AC15 through the UI)', () => {
  const mine = food({
    name: 'My dal',
    ownerId: OWNER,
    version: 3,
    nutrients: { kcal: 120, protein: 7, carbs: 18, fat: 2, fibre: null },
  });

  it('opens with the saved values and saves against the version the member saw; the server writes the next one', async () => {
    mockParams = { id: mine.id };
    mockMember = memberFixture({ data: { foods: [mine] } });
    await renderKit(<CustomFoodScreen />);
    expect(screen.getByLabelText('Name').props.value).toBe('My dal');
    expect(screen.getByText('Meals you’ve already logged won’t change.')).toBeOnTheScreen();
    type('Calories', '130');
    mockSend.mockResolvedValueOnce({});
    await save();
    const op = mockSend.mock.calls[0]![0];
    expect(op).toMatchObject({ kind: 'food.save', entityId: mine.id, baseRevision: 3 });
    expect(op.payload.food.nutrients.kcal).toBe(130);
  });

  it('does not open another person’s food for editing', async () => {
    const theirs = food({ name: 'Catalogue dal', ownerId: null });
    mockParams = { id: theirs.id };
    mockMember = memberFixture({ data: { foods: [theirs] } });
    await renderKit(<CustomFoodScreen />);
    expect(screen.getByText('This isn’t available any more.')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Name')).toBeNull();
  });

  it('archives and restores an own food with a command at its current version', async () => {
    mockParams = { id: mine.id };
    mockMember = memberFixture({ data: { foods: [mine] } });
    await renderKit(<CustomFoodScreen />);
    mockSend.mockResolvedValueOnce({});
    await act(async () => {
      fireEvent.press(screen.getByText('Manage'));
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Archive'));
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Confirm'));
    });
    expect(mockSend.mock.calls[0]![0]).toMatchObject({
      kind: 'food.archive',
      baseRevision: 3,
      payload: { archived: true },
    });
  });
});

describe('CustomFoodScreen: from a barcode (AP-7)', () => {
  const BARCODE = '8901262010320';

  it('starts with the name the database had and keeps the barcode, so the next scan finds the food', async () => {
    mockParams = { barcode: BARCODE, name: 'Masala Mix' };
    await renderKit(<CustomFoodScreen />);
    expect(screen.getByDisplayValue('Masala Mix')).toBeOnTheScreen();
    // Filled in by the app, so it does not make the form longer.
    expect(screen.queryByDisplayValue(/barcode/)).toBeNull();
    type('Calories', '320');
    mockSend.mockResolvedValueOnce({});
    await save();
    expect(mockSend.mock.calls[0]![0].payload.food).toMatchObject({
      name: 'Masala Mix',
      source: `Pack label · barcode ${BARCODE}`,
    });
  });

  it('keeps the tag of an EAN-8 that also reads as a UPC-E', async () => {
    mockParams = { barcode: '01234565' };
    await renderKit(<CustomFoodScreen />);
    openMore();
    expect(screen.getByDisplayValue('Pack label · barcode 01234565')).toBeOnTheScreen();
  });

  it('survives a link that repeats a parameter, and strips unprintable characters', async () => {
    mockParams = {
      barcode: ['1', '2'] as unknown as string,
      name: ['a', 'b'] as unknown as string,
    };
    await renderKit(<CustomFoodScreen />);
    expect(screen.getByLabelText('Name').props.value).toBe('');
    mockParams = { barcode: BARCODE, name: 'Mix\u0000 \u202Eevil' };
    await renderKit(<CustomFoodScreen />);
    expect(screen.getByDisplayValue('Mix evil')).toBeOnTheScreen();
  });

  it('never changes a food being edited, whatever the link says', async () => {
    const mine = food({ name: 'Own dal', ownerId: OWNER, source: 'mine' });
    mockMember = memberFixture({ data: { foods: [mine] } });
    mockParams = { id: mine.id, barcode: BARCODE, name: 'Other' };
    await renderKit(<CustomFoodScreen />);
    expect(screen.getByDisplayValue('Own dal')).toBeOnTheScreen();
    expect(screen.getByDisplayValue('mine')).toBeOnTheScreen();
  });

  it('copies a scanned food without its barcode, so a later scan has one food to find', async () => {
    const scanned = food({
      name: 'Butter',
      ownerId: OWNER,
      source: `Open Food Facts (ODbL) · barcode ${BARCODE} · https://world.openfoodfacts.org/product/${BARCODE}`,
    });
    mockMember = memberFixture({ data: { foods: [scanned] } });
    mockParams = { copyOf: scanned.id };
    await renderKit(<CustomFoodScreen />);
    expect(
      screen.getByDisplayValue(
        `Open Food Facts (ODbL) · https://world.openfoodfacts.org/product/${BARCODE}`,
      ),
    ).toBeOnTheScreen();
  });

  it('ignores a barcode parameter that is not a barcode', async () => {
    mockParams = { barcode: '8901262010321 and more', name: 'x'.repeat(300) };
    await renderKit(<CustomFoodScreen />);
    openMore();
    expect(screen.queryByDisplayValue(/barcode/)).toBeNull();
    expect(screen.getByDisplayValue('x'.repeat(100))).toBeOnTheScreen();
  });
});

describe('CustomFoodScreen: vitamins and minerals from the label', () => {
  const open = () => {
    openMore();
    fireEvent.press(screen.getByRole('button', { name: 'Add vitamins and minerals' }));
  };
  const sent = () => mockSend.mock.calls[0]![0].payload.food;

  it('stores what is typed in the unit of its field, a stated zero too, and omits the blank', async () => {
    await renderKit(<CustomFoodScreen />);
    type('Name', 'Fortified atta');
    type('Calories', '340');
    expect(screen.queryByLabelText('Iron (mg)')).toBeNull();
    open();
    type('Iron (mg)', '4.2');
    type('Vitamin D (µg)', '0');
    mockSend.mockResolvedValueOnce({});
    await save();
    expect(sent().micronutrients).toEqual({
      iron: { amount: 4.2, unit: 'mg' },
      vitaminD: { amount: 0, unit: 'ug' },
    });
  });

  it('shows a stored value in the label’s unit and keeps its source unit when it is not retyped', async () => {
    const mine = food({
      ownerId: OWNER,
      micronutrients: { sodium: { amount: 0.25, unit: 'g' }, iron: { amount: 0.004, unit: 'g' } },
    });
    mockMember = memberFixture({ data: { foods: [mine] } });
    mockParams = { id: mine.id };
    await renderKit(<CustomFoodScreen />);
    expect(screen.getByDisplayValue('250')).toBeOnTheScreen();
    type('Iron (mg)', '5');
    mockSend.mockResolvedValueOnce({});
    await save();
    expect(sent().micronutrients).toEqual({
      sodium: { amount: 0.25, unit: 'g' },
      iron: { amount: 5, unit: 'mg' },
    });
  });

  it('never carries a stored value to another reference amount, and says so', async () => {
    const mine = food({
      ownerId: OWNER,
      micronutrients: { calcium: { amount: 120, unit: 'mg' }, iron: { amount: 4, unit: 'mg' } },
    });
    mockMember = memberFixture({ data: { foods: [mine] } });
    mockParams = { id: mine.id };
    await renderKit(<CustomFoodScreen />);
    expect(screen.queryByText(/were for another amount/)).toBeNull();
    type('Amount', '30');
    expect(screen.getByText(/were for another amount/)).toBeOnTheScreen();
    expect(screen.queryByDisplayValue('120')).toBeNull();
    // Going back to the stored amount brings them back untouched.
    type('Amount', '100');
    expect(screen.getByDisplayValue('120')).toBeOnTheScreen();
    type('Amount', '30');
    type('Iron (mg)', '1.2');
    mockSend.mockResolvedValueOnce({});
    await save();
    expect(sent().micronutrients).toEqual({ iron: { amount: 1.2, unit: 'mg' } });
  });

  it('keeps the food’s values when a draft from before vitamins and minerals is restored', async () => {
    const mine = food({ ownerId: OWNER, micronutrients: { iron: { amount: 4, unit: 'mg' } } });
    const operation = '00000000-0000-4000-8000-000000000999';
    const draft = { operation, name: 'Restored', quantity: '100', unit: 'g', kcal: '10' };
    mockMember = memberFixture({
      data: { foods: [mine] },
      drafts: { [`food:${mine.id}`]: { ...draft, servings: [] } },
    });
    mockParams = { id: mine.id };
    await renderKit(<CustomFoodScreen />);
    expect(screen.getByDisplayValue('Restored')).toBeOnTheScreen();
    mockSend.mockResolvedValueOnce({});
    await save();
    expect(sent().micronutrients).toEqual({ iron: { amount: 4, unit: 'mg' } });
  });

  it('refuses a figure no label could hold, naming it', async () => {
    await renderKit(<CustomFoodScreen />);
    type('Name', 'Salt');
    type('Calories', '1');
    open();
    type('Sodium (mg)', '100001');
    await save();
    expect(mockSend).not.toHaveBeenCalled();
    expect(screen.getByText(/Sodium is too large/)).toBeOnTheScreen();
  });

  it('removes one the member blanks, and refuses text that is not a number', async () => {
    const mine = food({ ownerId: OWNER, micronutrients: { iron: { amount: 4, unit: 'mg' } } });
    mockMember = memberFixture({ data: { foods: [mine] } });
    mockParams = { id: mine.id };
    await renderKit(<CustomFoodScreen />);
    type('Iron (mg)', 'lots');
    await save();
    expect(mockSend).not.toHaveBeenCalled();
    type('Iron (mg)', ' ');
    mockSend.mockResolvedValueOnce({});
    await save();
    expect(sent().micronutrients).toEqual({});
  });
});
