/** H-11 recipes: the list says what it knows, the editor saves a version-checked command and keeps its draft. */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { RecipeEditScreen } from '../RecipeEditScreen';
import { RecipesScreen } from '../RecipesScreen';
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
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n + 9000).padStart(12, '0')}` };
});
const mockBack = jest.fn();
const mockPush = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: mockBack, push: mockPush, canGoBack: () => true, replace: jest.fn() }),
  useLocalSearchParams: () => mockParams,
}));
const mockSend = jest.fn();
jest.mock('@/data/api', () => ({ sendOperation: (...args: unknown[]) => mockSend(...args) }));
let mockMember = memberFixture();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

beforeEach(() => {
  mockSend.mockReset();
  mockBack.mockReset();
  mockPush.mockReset();
  mockParams = {};
  mockMember = memberFixture();
});

describe('RecipesScreen (H-11 list)', () => {
  it('offers a first recipe when there are none', async () => {
    await renderKit(<RecipesScreen />);
    expect(screen.getByText('No recipes yet')).toBeOnTheScreen();
    fireEvent.press(screen.getByRole('button', { name: 'New recipe' }));
    expect(mockPush).toHaveBeenCalledWith('/food-recipe-edit');
  });

  it('lists a recipe with its per-serving calories and says when a value is unknown', async () => {
    mockMember = memberFixture({
      data: {
        recipes: [
          recipe({
            name: 'Rajma chawal',
            incomplete: true,
            nutrients: { kcal: 410, protein: null, carbs: null, fat: null, fibre: null },
          }),
        ],
      },
    });
    await renderKit(<RecipesScreen />);
    expect(screen.getByText('Rajma chawal')).toBeOnTheScreen();
    expect(screen.getByText(/410 kcal/)).toBeOnTheScreen();
    expect(screen.getByText(/Some ingredients have missing values/)).toBeOnTheScreen();
  });

  it('hides archived recipes until asked', async () => {
    mockMember = memberFixture({
      data: {
        recipes: [recipe({ name: 'Old shake', archived: true }), recipe({ name: 'Live shake' })],
      },
    });
    await renderKit(<RecipesScreen />);
    expect(screen.queryByText('Old shake')).toBeNull();
    fireEvent.press(screen.getByRole('checkbox', { name: 'Archived recipes' }));
    expect(screen.getByText('Old shake')).toBeOnTheScreen();
    expect(screen.queryByText('Live shake')).toBeNull();
  });
});

describe('logging a recipe from the list', () => {
  const shake = recipe({ name: 'Shake' });
  beforeEach(() => {
    mockParams = { category: 'snack', date: '2026-12-05' };
    mockMember = memberFixture({ data: { recipes: [shake] } });
  });

  it('logs a serving to the meal the list was opened for', async () => {
    await renderKit(<RecipesScreen />);
    fireEvent.press(screen.getByRole('button', { name: /Shake/ }));
    mockSend.mockResolvedValueOnce({});
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'Add to Snack' }));
    });
    expect(mockSend.mock.calls[0]![0].payload.meal).toMatchObject({
      source: 'recipe',
      amount: { kind: 'reference', quantity: 1, unit: 'serving' },
      category: 'snack',
      localDate: '2026-12-05',
    });
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('keeps editing the recipe one tap further', async () => {
    await renderKit(<RecipesScreen />);
    fireEvent.press(screen.getByRole('button', { name: /Shake/ }));
    fireEvent.press(screen.getByRole('button', { name: 'Edit recipe' }));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/food-recipe-edit',
      params: { id: shake.id },
    });
  });
});

describe('RecipeEditScreen (H-11 editor)', () => {
  const rajma = food({ name: 'Rajma, dry', version: 3 });
  const type = (label: string | RegExp, value: string) =>
    fireEvent.changeText(screen.getByLabelText(label), value);
  const press = async (name: string) => {
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name }));
    });
  };

  it('creates a recipe at base 0 from picked ingredients, with the version they were picked at', async () => {
    mockMember = memberFixture({ data: { foods: [rajma] } });
    await renderKit(<RecipeEditScreen />);
    type('Recipe name', 'Rajma chawal');
    type('Servings it makes', '4');
    await press('Add an ingredient');
    fireEvent.press(screen.getByText('Rajma, dry'));
    type(/Rajma, dry, amount in g/, '250');
    mockSend.mockResolvedValueOnce({});
    await press('Save');
    const op = mockSend.mock.calls[0]![0];
    expect(op).toMatchObject({ kind: 'recipe.save', baseRevision: 0 });
    expect(op.payload.recipe).toMatchObject({
      name: 'Rajma chawal',
      yieldServings: 4,
      ingredients: [
        {
          foodId: rajma.id,
          foodVersion: 3,
          amount: { kind: 'reference', quantity: 250, unit: 'g' },
        },
      ],
    });
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('refuses a recipe with no ingredient in the app’s words and sends nothing', async () => {
    await renderKit(<RecipeEditScreen />);
    type('Recipe name', 'Empty');
    await press('Save');
    expect(screen.getByText('Add at least one ingredient.')).toBeOnTheScreen();
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('edits against the version seen and shows the stored per-serving figure', async () => {
    const stored = recipe({
      id: '00000000-0000-4000-8000-0000000000e1',
      version: 4,
      name: 'Shake',
    });
    mockParams = { id: stored.id };
    mockMember = memberFixture({ data: { recipes: [stored] } });
    await renderKit(<RecipeEditScreen />);
    expect(screen.getByText(/Per serving: 320 kcal/)).toBeOnTheScreen();
    type('Recipe name', 'Better shake');
    mockSend.mockResolvedValueOnce({});
    await press('Save');
    expect(mockSend.mock.calls[0]![0]).toMatchObject({
      kind: 'recipe.save',
      baseRevision: 4,
      entityId: stored.id,
    });
  });

  it('sends a stored cooked yield back unchanged when only the name is edited', async () => {
    const stored = recipe({
      id: '00000000-0000-4000-8000-0000000000e3',
      version: 1,
      cookedYield: { quantity: 900, unit: 'g' },
    });
    mockParams = { id: stored.id };
    mockMember = memberFixture({ data: { recipes: [stored] } });
    await renderKit(<RecipeEditScreen />);
    type('Recipe name', 'Renamed');
    mockSend.mockResolvedValueOnce({});
    await press('Save');
    expect(mockSend.mock.calls[0]![0].payload.recipe.cookedYield).toEqual({
      quantity: 900,
      unit: 'g',
    });
  });

  it('keeps the form and says a failed send in the app’s words, never the server’s', async () => {
    mockMember = memberFixture({ data: { foods: [rajma] } });
    await renderKit(<RecipeEditScreen />);
    type('Recipe name', 'Rajma chawal');
    await press('Add an ingredient');
    fireEvent.press(screen.getByText('Rajma, dry'));
    mockSend.mockRejectedValueOnce({ code: '40001', message: 'raw server text' });
    await press('Save');
    expect(screen.queryByText(/raw server text/)).toBeNull();
    expect(screen.getByRole('alert')).toBeOnTheScreen();
    expect(screen.getByDisplayValue('Rajma chawal')).toBeOnTheScreen();
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('archives a recipe against the version seen', async () => {
    const stored = recipe({ id: '00000000-0000-4000-8000-0000000000e2', version: 2 });
    mockParams = { id: stored.id };
    mockMember = memberFixture({ data: { recipes: [stored] } });
    await renderKit(<RecipeEditScreen />);
    mockSend.mockResolvedValueOnce({});
    await press('Archive recipe');
    expect(mockSend.mock.calls[0]![0]).toMatchObject({
      kind: 'recipe.archive',
      baseRevision: 2,
      payload: { archived: true },
    });
  });

  it('says a recipe that is not on this device is not found', async () => {
    mockParams = { id: '00000000-0000-4000-8000-0000000000ff' };
    await renderKit(<RecipeEditScreen />);
    expect(screen.getByText('This isn’t available any more.')).toBeOnTheScreen();
  });
});
