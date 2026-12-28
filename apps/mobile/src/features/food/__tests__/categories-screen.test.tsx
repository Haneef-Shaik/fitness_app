/** H-16 meal categories: add, rename, reorder and remove, kept on this device, with history untouched. */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { CategoriesScreen } from '../CategoriesScreen';
import { memberFixture } from './food-fixtures';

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
jest.mock('expo-router', () => ({
  useRouter: () => ({
    back: jest.fn(),
    push: jest.fn(),
    canGoBack: () => true,
    replace: jest.fn(),
  }),
}));
let mockMember = memberFixture();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

beforeEach(() => {
  mockMember = memberFixture();
});

const saved = () => mockMember.store.saveDraft.mock.calls.at(-1) as unknown as [string, string[]];

describe('CategoriesScreen (H-16)', () => {
  it('lists the four default categories and says the list is kept on this device', async () => {
    await renderKit(<CategoriesScreen />);
    for (const name of ['Breakfast', 'Lunch', 'Dinner', 'Snack'])
      expect(screen.getByText(name)).toBeOnTheScreen();
    expect(
      screen.getByText('Saved on this device only. Logged food won’t change.'),
    ).toBeOnTheScreen();
  });

  it('adds a custom category and saves the list under the categories key', async () => {
    await renderKit(<CategoriesScreen />);
    fireEvent.changeText(screen.getByLabelText('New meal'), 'Pre-workout');
    fireEvent.press(screen.getByRole('button', { name: 'Add a meal' }));
    await waitFor(() => expect(mockMember.store.saveDraft).toHaveBeenCalled());
    expect(saved()).toEqual([
      'food-categories',
      ['breakfast', 'lunch', 'dinner', 'snack', 'Pre-workout'],
    ]);
  });

  it('moves a category up', async () => {
    await renderKit(<CategoriesScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Move Lunch up' }));
    await waitFor(() => expect(mockMember.store.saveDraft).toHaveBeenCalled());
    expect(saved()[1]).toEqual(['lunch', 'breakfast', 'dinner', 'snack']);
  });

  it('renames a category and removes one, but keeps at least one', async () => {
    await renderKit(<CategoriesScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Rename Snack' }));
    fireEvent.changeText(screen.getByLabelText('Meal name'), 'Evening snack');
    fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(saved()[1]).toEqual(['breakfast', 'lunch', 'dinner', 'Evening snack']),
    );
    fireEvent.press(screen.getByRole('button', { name: 'Remove Breakfast' }));
    await waitFor(() => expect(saved()[1]).toEqual(['lunch', 'dinner', 'snack']));
  });

  it('puts a removed meal back where it was on Undo', async () => {
    await renderKit(<CategoriesScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Remove Lunch' }));
    expect(await screen.findByText('Lunch removed.')).toBeOnTheScreen();
    fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(saved()[1]).toEqual(['breakfast', 'lunch', 'dinner', 'snack']));
  });

  it('cannot move the first meal up or the last one down', async () => {
    await renderKit(<CategoriesScreen />);
    expect(screen.getByRole('button', { name: 'Move Breakfast up' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Move Snack down' })).toBeDisabled();
  });

  it('refuses to remove the last category', async () => {
    mockMember = memberFixture({ drafts: { 'food-categories': ['snack'] } });
    await renderKit(<CategoriesScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Remove Snack' }));
    expect(screen.getByText('Keep at least one meal.')).toBeOnTheScreen();
    expect(mockMember.store.saveDraft).not.toHaveBeenCalled();
  });

  it('says a failed save of the list in the app’s words and keeps the list', async () => {
    mockMember.store.saveDraft.mockRejectedValueOnce(new Error('disk full'));
    await renderKit(<CategoriesScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Move Lunch up' }));
    await waitFor(() => expect(screen.getByText(/Couldn’t save/)).toBeOnTheScreen());
    expect(screen.queryByText(/disk full/)).toBeNull();
  });
});
