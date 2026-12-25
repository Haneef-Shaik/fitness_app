/** AP-1: manage a custom food (rename, copy, archive, restore, delete) and find archived foods again (PRD 4.3, 9.2). */
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { CustomFoodScreen } from '@/features/food/CustomFoodScreen';
import { FoodSearchScreen } from '@/features/food/FoodSearchScreen';
import { food, memberFixture, OWNER } from '@/features/food/__tests__/food-fixtures';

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
let mockUuid = 0;
jest.mock('expo-crypto', () => ({
  randomUUID: () => `00000000-0000-4000-8000-0000000500${String(++mockUuid).padStart(2, '0')}`,
}));
const mockBack = jest.fn();
const mockPush = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: mockBack, push: mockPush, replace: jest.fn(), canGoBack: () => true }),
  useLocalSearchParams: () => mockParams,
}));
const mockSend = jest.fn();
jest.mock('@/data/api', () => ({ sendOperation: (...args: unknown[]) => mockSend(...args) }));
let mockMember = memberFixture();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

const mine = food({
  id: '60000000-0000-4000-8000-0000000000d1',
  name: 'My dal',
  ownerId: OWNER,
  version: 3,
  aliases: ['daal'],
  brand: 'Home',
  nutrients: { kcal: 120, protein: 7, carbs: 18, fat: 2, fibre: null },
  servings: [{ name: '1 katori', quantity: 150, unit: 'g' }],
});
const sent = () => mockSend.mock.calls.map(([operation]) => operation);

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(new Date('2026-12-05T06:00:00Z'));
  mockSend.mockReset().mockResolvedValue({});
  mockBack.mockReset();
  mockPush.mockReset();
  mockUuid = 0;
  mockParams = { id: mine.id };
  mockMember = memberFixture({ data: { foods: [mine] } });
});
afterEach(() => jest.useRealTimers());

const openManage = async () => {
  await renderKit(<CustomFoodScreen />);
  fireEvent.press(screen.getByText('Manage'));
};
const press = async (label: string | RegExp) => {
  await act(async () => {
    fireEvent.press(screen.getByText(label));
  });
};

describe('custom food manage sheet', () => {
  it('offers rename, copy, archive and delete, and none of it for a new food', async () => {
    await openManage();
    const sheet = within(screen.getByTestId('sheet'));
    for (const label of ['Rename', 'Make a copy', 'Archive', 'Delete'])
      expect(sheet.getByText(label)).toBeOnTheScreen();
  });
  it('has no Manage button while creating a food', async () => {
    mockParams = {};
    await renderKit(<CustomFoodScreen />);
    expect(screen.queryByText('Manage')).toBeNull();
  });
  it('renames as the next version: food.save at the version seen, only the name changed, then reloads', async () => {
    await openManage();
    await press('Rename');
    fireEvent.changeText(
      within(screen.getByTestId('rename-sheet')).getByLabelText('Name'),
      '  Toor dal  ',
    );
    await press('Save name');
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({ kind: 'food.save', entityId: mine.id, baseRevision: 3 });
    expect(sent()[0].payload.food).toMatchObject({
      id: mine.id,
      name: 'Toor dal',
      aliases: ['daal'],
      brand: 'Home',
      referenceQuantity: 100,
      nutrients: mine.nutrients,
      servings: mine.servings,
    });
    expect(mockMember.store.onlineWrite).toHaveBeenCalled();
  });
  it('makes a copy by opening the form filled in from this food, as a new food', async () => {
    await openManage();
    await press('Make a copy');
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/food-custom',
      params: { copyOf: mine.id },
    });
    expect(sent()).toEqual([]);
  });
  it('archives only after confirming, as food.archive at the version seen', async () => {
    await openManage();
    await press('Archive');
    expect(screen.getByText(/leaves search and can’t be added to new meals/)).toBeOnTheScreen();
    expect(sent()).toEqual([]);
    await press('Confirm');
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({
      kind: 'food.archive',
      entityId: mine.id,
      baseRevision: 3,
      payload: { archived: true },
    });
    expect(mockMember.store.onlineWrite).toHaveBeenCalledTimes(1);
    expect(mockBack).toHaveBeenCalled();
  });
  it('restores an archived food after confirming, and offers Restore and Delete only', async () => {
    mockMember = memberFixture({ data: { foods: [{ ...mine, archived: true }] } });
    await openManage();
    const sheet = within(screen.getByTestId('sheet'));
    expect(sheet.queryByText('Archive')).toBeNull();
    expect(sheet.queryByText('Rename')).toBeNull();
    await press('Restore');
    await press('Confirm');
    expect(sent()[0]).toMatchObject({ kind: 'food.archive', payload: { archived: false } });
  });
});

describe('custom food rename: retries', () => {
  it('Try again after a failed rename replays the same operation id; another name gets its own', async () => {
    mockSend.mockRejectedValueOnce(new Error('network'));
    await openManage();
    await press('Rename');
    const name = (v: string) =>
      fireEvent.changeText(within(screen.getByTestId('rename-sheet')).getByLabelText('Name'), v);
    name('Toor dal');
    await press('Save name');
    await press('Try again');
    expect(sent()).toHaveLength(2);
    expect(sent()[0].id).toBe(sent()[1].id);
    mockSend.mockRejectedValueOnce(new Error('network'));
    await press('Manage');
    await press('Rename');
    name('Arhar dal');
    await press('Save name');
    await press('Manage');
    await press('Rename');
    name('Chana dal');
    await press('Save name');
    const ids = sent().map((o) => o.id);
    expect(ids[3]).not.toBe(ids[2]);
  });
});

describe('custom food delete', () => {
  const confirmDelete = async () => {
    await act(async () => {
      fireEvent.press(within(screen.getByTestId('dialog')).getByText('Delete'));
    });
  };
  const askDelete = async () => {
    await openManage();
    await press('Delete');
  };
  it('names the consequence first and sends nothing on Cancel', async () => {
    await askDelete();
    expect(screen.getByText('Delete this food?')).toBeOnTheScreen();
    expect(screen.getByText(/no meal or recipe uses it/)).toBeOnTheScreen();
    await press('Cancel');
    expect(sent()).toEqual([]);
  });
  it('sends one food.delete at the version seen on confirming, reloads and goes back', async () => {
    await askDelete();
    await confirmDelete();
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({
      kind: 'food.delete',
      entityId: mine.id,
      baseRevision: 3,
      payload: {},
    });
    expect(mockMember.store.onlineDelete).toHaveBeenCalledTimes(1);
    expect(mockBack).toHaveBeenCalled();
  });
  it('says it is in a meal or a recipe when the server refuses, stays, and archives instead on request', async () => {
    mockSend.mockRejectedValueOnce({ code: '23503', message: 'used' });
    await askDelete();
    await confirmDelete();
    expect(screen.getByText(/in a meal or a recipe/)).toBeOnTheScreen();
    expect(mockBack).not.toHaveBeenCalled();
    await press('Archive instead');
    expect(sent().at(-1)).toMatchObject({ kind: 'food.archive', payload: { archived: true } });
  });
  it('offers Try again after any other failure, replaying the same operation id', async () => {
    mockSend.mockRejectedValueOnce(new Error('network'));
    await askDelete();
    await confirmDelete();
    expect(screen.getByText(/Support reference: FL-/)).toBeOnTheScreen();
    await press('Try again');
    expect(sent()).toHaveLength(2);
    expect(sent()[0].id).toBe(sent()[1].id);
  });
});

describe('a copy of a food', () => {
  it('opens filled in from the source as a new food named "(copy)", saved from base 0 with its own id', async () => {
    mockParams = { copyOf: mine.id };
    await renderKit(<CustomFoodScreen />);
    expect(screen.getByLabelText('Name').props.value).toBe('My dal (copy)');
    expect(screen.getByLabelText('Calories').props.value).toBe('120');
    expect(screen.queryByText('Manage')).toBeNull();
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    });
    expect(sent()[0]).toMatchObject({ kind: 'food.save', baseRevision: 0 });
    expect(sent()[0].entityId).not.toBe(mine.id);
    expect(sent()[0].payload.food).toMatchObject({ name: 'My dal (copy)', brand: 'Home' });
  });
  it('is not available when the source is not the member’s own food', async () => {
    mockParams = { copyOf: 'nope' };
    await renderKit(<CustomFoodScreen />);
    expect(screen.getByText('This isn’t available any more.')).toBeOnTheScreen();
  });
});

describe('finding archived foods (H-04)', () => {
  const archivedMine = { ...mine, name: 'Old dal', archived: true };
  beforeEach(() => {
    mockParams = { category: 'lunch', date: '2026-12-05' };
    mockMember = memberFixture({
      data: {
        foods: [
          mine,
          archivedMine,
          food({ name: 'Catalogue rice', ownerId: null, archived: true }),
        ],
      },
    });
  });
  it('lists archived own foods under Archived and never in the other scopes', async () => {
    await renderKit(<FoodSearchScreen />);
    expect(screen.queryByText('Old dal')).toBeNull();
    fireEvent.press(screen.getByText('My foods'));
    fireEvent.press(screen.getByText('Archived'));
    expect(screen.getByText('Old dal')).toBeOnTheScreen();
    expect(screen.queryByText('My dal')).toBeNull();
    expect(screen.queryByText('Catalogue rice')).toBeNull();
    expect(screen.getByText(/Open one to restore it/)).toBeOnTheScreen();
  });
  it('opens an archived food to restore it instead of adding it to a meal', async () => {
    await renderKit(<FoodSearchScreen />);
    fireEvent.press(screen.getByText('My foods'));
    fireEvent.press(screen.getByText('Archived'));
    fireEvent.press(screen.getByText('Old dal'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/food-custom',
      params: { id: archivedMine.id, category: 'lunch', date: '2026-12-05' },
    });
    expect(screen.queryByTestId('sheet')).toBeNull();
  });
  it('offers no Archived filter while the member has nothing archived', async () => {
    mockMember = memberFixture({ data: { foods: [mine] } });
    await renderKit(<FoodSearchScreen />);
    fireEvent.press(screen.getByText('My foods'));
    expect(screen.getByText('My dal')).toBeOnTheScreen();
    expect(screen.queryByText('Archived')).toBeNull();
  });
});
