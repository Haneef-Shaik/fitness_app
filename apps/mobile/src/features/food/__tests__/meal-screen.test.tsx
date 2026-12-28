/** H-02 meal detail and H-12 copy: totals with unknown kept unknown, edit and delete against a revision, copy that appends. */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { renderKit, words } from '@/ui/__tests__/kit-harness';
import { clearDiaryNotice } from '../diary-notice';
import { MealScreen } from '../MealScreen';
import { food, meal, memberFixture, TODAY } from './food-fixtures';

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
const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), push: mockPush, canGoBack: () => true, replace: jest.fn() }),
  useLocalSearchParams: () => ({ category: 'lunch', date: '2026-12-05' }),
  useFocusEffect: (run: () => void) => jest.requireActual('react').useEffect(run, [run]),
}));
const mockSend = jest.fn();
jest.mock('@/data/api', () => ({ sendOperation: (...args: unknown[]) => mockSend(...args) }));
let mockMember = memberFixture();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

const dal = meal({ label: 'Dal tadka', nutrients: { kcal: 210, protein: 12 }, revision: 2 });
const rice = meal({ label: 'Jeera rice', nutrients: { kcal: null, protein: 4 } });
const paneerFood = food({ name: 'Paneer, raw' });
const paneer = meal({
  label: 'Paneer, raw',
  foodId: paneerFood.id,
  quantity: 120,
  unit: 'g',
  source: 'catalogue:v1',
  estimate: false,
  nutrients: { kcal: 318, protein: 21 },
  revision: 1,
});
const recipeItem = meal({ label: 'Shake', source: 'recipe:v1', estimate: false });

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(new Date('2026-12-05T06:00:00Z'));
  clearDiaryNotice();
  mockSend.mockReset();
  mockPush.mockReset();
  mockMember = memberFixture({
    data: { meals: [dal, rice, paneer, recipeItem], foods: [paneerFood] },
  });
});
afterEach(() => jest.useRealTimers());

const act1 = async (name: string | RegExp) => {
  await act(async () => {
    fireEvent.press(screen.getByRole('button', { name }));
  });
};

describe('MealScreen (H-02)', () => {
  it('totals the meal with an unknown energy kept unknown and flagged, never zero', async () => {
    await renderKit(<MealScreen />);
    expect(screen.getByTestId('meal-total-kcal')).toHaveTextContent(/738 kcal/);
    expect(
      screen.getAllByText('At least this much: some foods have no figure').length,
    ).toBeGreaterThan(0);
  });

  it('totals in whole grams, and keeps the decimals on the food itself', async () => {
    mockMember = memberFixture({
      data: { meals: [meal({ label: 'Oats', nutrients: { kcal: 266, protein: 9.1 } })] },
    });
    await renderKit(<MealScreen />);
    expect(screen.getByTestId('meal-total-protein')).toHaveTextContent('Protein9 g');
    expect(screen.getByText(/Protein 9\.1 g/)).toBeOnTheScreen();
  });

  it('lists each live item and not an item that is deleted', async () => {
    mockMember = memberFixture({
      data: { meals: [dal, meal({ label: 'Gone', deletedAt: '2026-12-05T08:00:00Z' })] },
    });
    await renderKit(<MealScreen />);
    expect(screen.getByText('Dal tadka')).toBeOnTheScreen();
    expect(screen.queryByText('Gone')).toBeNull();
  });

  it('deletes an item against its revision, says so, and restores it on Undo at the next revision', async () => {
    await renderKit(<MealScreen />);
    mockSend.mockResolvedValueOnce({});
    await act1('Delete Dal tadka');
    expect(mockSend.mock.calls[0]![0]).toMatchObject({
      kind: 'meal.delete',
      entityId: dal.id,
      baseRevision: 2,
    });
    expect(screen.getByText('Dal tadka deleted.')).toBeOnTheScreen();
    // The sync has run: the item now carries its deleted revision.
    mockMember.data.meals = [
      { ...dal, deletedAt: '2026-12-05T08:00:00Z', revision: 3 },
      rice,
      paneer,
      recipeItem,
    ];
    mockSend.mockResolvedValueOnce({});
    await act1('Undo');
    expect(mockSend.mock.calls[1]![0]).toMatchObject({
      kind: 'meal.restore',
      entityId: dal.id,
      baseRevision: 3,
    });
  });

  it('edits a quick item’s values against its revision', async () => {
    await renderKit(<MealScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Edit Dal tadka' }));
    fireEvent.changeText(screen.getByLabelText('Calories'), '230');
    mockSend.mockResolvedValueOnce({});
    await act1('Save');
    const op = mockSend.mock.calls[0]![0];
    expect(op).toMatchObject({ kind: 'meal.edit', entityId: dal.id, baseRevision: 2 });
    expect(op.payload.meal).toMatchObject({
      source: 'quick',
      label: 'Dal tadka',
      nutrients: { kcal: 230, protein: 12, carbs: null },
      category: 'lunch',
      consumedAt: dal.consumedAt,
    });
  });

  it('edits a food item by quantity, keeping the food and the version it used', async () => {
    await renderKit(<MealScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Edit Paneer, raw' }));
    fireEvent.changeText(screen.getByLabelText('Amount (g)'), '200');
    mockSend.mockResolvedValueOnce({});
    await act1('Save');
    expect(mockSend.mock.calls[0]![0].payload.meal).toMatchObject({
      source: 'food',
      foodId: paneerFood.id,
      foodVersion: null,
      amount: { kind: 'reference', quantity: 200, unit: 'g' },
    });
  });

  it('moves an item to another meal and says so', async () => {
    await renderKit(<MealScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Edit Paneer, raw' }));
    fireEvent.press(screen.getByRole('checkbox', { name: 'Dinner' }));
    mockSend.mockResolvedValueOnce({});
    await act1('Save');
    expect(mockSend.mock.calls[0]![0].payload.meal).toMatchObject({
      category: 'dinner',
      localDate: TODAY,
      amount: { kind: 'reference', quantity: 120, unit: 'g' },
    });
    expect(screen.getByText('Moved to Dinner')).toBeOnTheScreen();
  });

  it('keeps the portion an item was logged by when only its meal changes', async () => {
    const [paneer] = mockMember.data.meals.filter((m) => m.label === 'Paneer, raw');
    mockMember = memberFixture({
      data: {
        ...mockMember.data,
        meals: [{ ...paneer!, quantity: 60, portion: { name: 'slice', count: 2 } }],
      },
    });
    await renderKit(<MealScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Edit Paneer, raw' }));
    fireEvent.press(screen.getByRole('checkbox', { name: 'Dinner' }));
    mockSend.mockResolvedValueOnce({});
    await act1('Save');
    expect(mockSend.mock.calls[0]![0].payload.meal.amount).toEqual({
      kind: 'portion',
      name: 'slice',
      count: 2,
    });
  });

  it('does not offer to edit a recipe item, only to delete it', async () => {
    await renderKit(<MealScreen />);
    expect(screen.queryByRole('button', { name: 'Edit Shake' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Delete Shake' })).toBeOnTheScreen();
  });

  it('shows a refused edit in the app’s words, never the server’s', async () => {
    await renderKit(<MealScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Edit Dal tadka' }));
    mockSend.mockRejectedValueOnce({
      code: '40001',
      message: 'Meal item changed; review the current version',
    });
    await act1('Save');
    expect(screen.getByText(/changed somewhere else/)).toBeOnTheScreen();
    expect(words().join(' ')).not.toContain('Meal item changed');
  });
});

describe('Copy (H-12)', () => {
  const copy = async () => {
    await renderKit(<MealScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Copy this meal' }));
  };

  it('copies this meal to tomorrow, to the same meal, as one command that appends', async () => {
    await copy();
    fireEvent.press(screen.getByRole('checkbox', { name: 'Tomorrow' }));
    mockSend.mockResolvedValueOnce({});
    await act1(/^Copy 4 items to /);
    expect(mockSend.mock.calls[0]![0]).toMatchObject({
      kind: 'meal.copy',
      baseRevision: 0,
      payload: {
        sourceDate: TODAY,
        sourceCategory: 'lunch',
        destinationDate: '2026-12-06',
        destinationCategory: 'lunch',
        timezone: 'Asia/Kolkata',
      },
    });
  });

  it('copies the whole day keeping each meal, and says it adds to what is already there', async () => {
    mockMember = memberFixture({
      data: { meals: [dal, meal({ localDate: '2026-12-06', category: 'lunch' })] },
    });
    await copy();
    fireEvent.press(screen.getByRole('radio', { name: 'Whole day' }));
    fireEvent.press(screen.getByRole('checkbox', { name: 'Tomorrow' }));
    expect(screen.getByText(/This adds to it and replaces nothing/)).toBeOnTheScreen();
    mockSend.mockResolvedValueOnce({});
    await act1(/^Copy 1 item to /);
    expect(mockSend.mock.calls[0]![0].payload).toMatchObject({
      sourceCategory: null,
      destinationCategory: null,
    });
  });

  it('starts on tomorrow for a meal of today, and says where the copy went', async () => {
    await copy();
    expect(screen.getByRole('checkbox', { name: 'Tomorrow' })).toBeChecked();
    mockSend.mockResolvedValueOnce({});
    await act1(/^Copy 4 items to /);
    expect(screen.getByText('Copied to Sunday, 6 December')).toBeOnTheScreen();
  });

  it('cannot copy to another date before one is chosen', async () => {
    await copy();
    fireEvent.press(screen.getByRole('checkbox', { name: 'Other date' }));
    expect(screen.getByRole('button', { name: 'Choose a date to copy to.' })).toBeDisabled();
    await act1('Choose a date to copy to.');
    expect(mockSend).not.toHaveBeenCalled();
  });
});
