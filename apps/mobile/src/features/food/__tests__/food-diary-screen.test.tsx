/** H-01 Food diary: AC18 through the screen, the §19.3 states, and the way into every food destination. */
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { fixedReducedMotionStore, ReducedMotionProvider } from '@/motion';
import { ThemeProvider } from '@/theme';
import { createPreferenceStore } from '@/theme/preference-store';
import { renderKit, words } from '@/ui/__tests__/kit-harness';
import { clearDiaryNotice, NOTICE_MS, showDiaryNotice } from '../diary-notice';
import { FoodScreen } from '../FoodScreen';
import { meal, memberFixture, OWNER, recipe, target, TODAY } from './food-fixtures';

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
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000007001' }));
const mockPush = jest.fn();
const mockSetParams = jest.fn();
const mockReplace = jest.fn();
let mockParams: { add?: string } = {};
let mockCanGoBack = true;
jest.mock('expo-router', () => {
  const router = {
    push: (...args: unknown[]) => mockPush(...args),
    setParams: (...args: unknown[]) => mockSetParams(...args),
    replace: (...args: unknown[]) => mockReplace(...args),
    canGoBack: () => mockCanGoBack,
    back: jest.fn(),
  };
  return {
    useRouter: () => router,
    useLocalSearchParams: () => mockParams,
    useFocusEffect: (run: () => void) => jest.requireActual('react').useEffect(run, [run]),
  };
});
const mockSend = jest.fn();
jest.mock('@/data/api', () => ({ sendOperation: (...args: unknown[]) => mockSend(...args) }));
let mockMember = memberFixture();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(new Date('2026-12-05T06:00:00Z'));
  mockPush.mockReset();
  mockSetParams.mockReset();
  mockReplace.mockReset();
  mockSend.mockReset().mockResolvedValue({});
  mockParams = {};
  mockCanGoBack = true;
  clearDiaryNotice();
  mockMember = memberFixture();
});
afterEach(() => jest.useRealTimers());

const text = () => words().join(' | ');

describe('FoodScreen (H-01), AC18', () => {
  it('a day with nothing logged says so once, with the targets it aims for and no zero figure', async () => {
    mockMember = memberFixture({ data: { targets: [target()] } });
    await renderKit(<FoodScreen />);
    expect(screen.getAllByText('Nothing logged for this day')).toHaveLength(1);
    expect(screen.getByText(/^Target 2,300 kcal · Protein 140 g/)).toBeOnTheScreen();
    expect(words().filter((w) => /^0(\.0+)?$/.test(w.trim()))).toEqual([]);
    expect(text()).not.toMatch(/\b0 kcal\b|\b0 g\b/);
  });

  it('shows a value no item states as a dash, says how many items state it, and never shows zero', async () => {
    mockMember = memberFixture({
      data: { meals: [meal({ nutrients: { kcal: null, protein: 20 } })], targets: [target()] },
    });
    await renderKit(<FoodScreen />);
    // There is no subtotal to speak of when nothing states the value.
    expect(screen.queryByText('At least this much: some foods have no figure')).toBeNull();
    const calories = within(screen.getByTestId('figure-kcal'));
    expect(calories.getByText('—')).toBeOnTheScreen();
    expect(calories.getByText('Target 2,300 kcal')).toBeOnTheScreen();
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
    expect(screen.getByText('At least this much: some foods have no figure')).toBeOnTheScreen();
    first.unmount();
    mockMember = memberFixture();
    await renderKit(<FoodScreen />);
    expect(screen.queryByText(/Known for/)).toBeNull();
  });

  it('says a meal’s calories are a lower bound when an item in it does not state them', async () => {
    mockMember = memberFixture({
      data: { meals: [meal({ nutrients: { kcal: 300 } }), meal({ nutrients: { kcal: null } })] },
    });
    await renderKit(<FoodScreen />);
    expect(screen.getByText('At least 300 kcal')).toBeOnTheScreen();
  });

  it('says nothing about coverage when every logged item states the value', async () => {
    mockMember = memberFixture({
      data: { meals: [meal({ nutrients: { kcal: 500, protein: 20, carbs: 40, fat: 10 } })] },
    });
    await renderKit(<FoodScreen />);
    expect(screen.queryByText(/Known for/)).toBeNull();
  });

  it('puts calories against their target in the ring, with the other figures beside it', async () => {
    mockMember = memberFixture({
      data: {
        meals: [meal({ nutrients: { kcal: 1650, protein: 120, carbs: 200, fat: 50 } })],
        targets: [target()],
      },
    });
    await renderKit(<FoodScreen />);
    const calories = within(screen.getByTestId('figure-kcal'));
    expect(calories.getByLabelText('Calories: 1650 / 2300 kcal')).toBeOnTheScreen();
    expect(calories.getByText('650 kcal left')).toBeOnTheScreen();
    expect(calories.getByText('Target 2,300 kcal')).toBeOnTheScreen();
    // The figure is said once: in the ring.
    expect(calories.getAllByText(/1,650/)).toHaveLength(1);
    expect(
      within(screen.getByTestId('figure-protein')).getByText('120 of 140 g'),
    ).toBeOnTheScreen();
    expect(screen.getByTestId('figure-carbs')).toBeOnTheScreen();
    expect(screen.getByTestId('figure-fat')).toBeOnTheScreen();
  });

  it('shows grams as whole numbers that add up to the target', async () => {
    mockMember = memberFixture({
      data: {
        meals: [meal({ nutrients: { kcal: 1292.6, protein: 89.4, carbs: 165.3, fat: 29.5 } })],
        targets: [target({ fat: 70 })],
      },
    });
    await renderKit(<FoodScreen />);
    const fat = within(screen.getByTestId('figure-fat'));
    expect(fat.getByText('30 of 70 g')).toBeOnTheScreen();
    expect(fat.getByText('40 g left')).toBeOnTheScreen();
    expect(
      within(screen.getByTestId('figure-kcal')).getByText('1,007 kcal left'),
    ).toBeOnTheScreen();
  });

  it('says a target met to the gram is reached, not that nothing is left', async () => {
    mockMember = memberFixture({
      data: { meals: [meal({ nutrients: { protein: 139.8 } })], targets: [target()] },
    });
    await renderKit(<FoodScreen />);
    expect(
      within(screen.getByTestId('figure-protein')).getByText('Target reached'),
    ).toBeOnTheScreen();
    expect(text()).not.toMatch(/\b0 g/);
  });

  it('with no targets the ring still says the calories', async () => {
    mockMember = memberFixture({
      data: { meals: [meal({ nutrients: { kcal: 1650, protein: 120, carbs: 200, fat: 50 } })] },
    });
    await renderKit(<FoodScreen />);
    const calories = within(screen.getByTestId('figure-kcal'));
    expect(calories.getByText('1,650')).toBeOnTheScreen();
    expect(calories.getByLabelText('Calories: 1650 kcal')).toBeOnTheScreen();
    expect(calories.queryByText(/Target|left/)).toBeNull();
  });

  it('allows a day over target and says by how much', async () => {
    mockMember = memberFixture({
      data: { meals: [meal({ nutrients: { kcal: 2600, protein: 120 } })], targets: [target()] },
    });
    await renderKit(<FoodScreen />);
    expect(screen.getByText('300 kcal over target')).toBeOnTheScreen();
    expect(screen.getByText('20 g left')).toBeOnTheScreen();
  });

  it('calls more protein than the target the target reached, not a limit passed', async () => {
    mockMember = memberFixture({
      data: { meals: [meal({ nutrients: { kcal: 900, protein: 150 } })], targets: [target()] },
    });
    await renderKit(<FoodScreen />);
    expect(screen.getByText('Target reached, 10 g over')).toBeOnTheScreen();
  });

  it('does not count a deleted item', async () => {
    mockMember = memberFixture({
      data: { meals: [meal({ nutrients: { kcal: 900 }, deletedAt: '2026-12-05T08:00:00Z' })] },
    });
    await renderKit(<FoodScreen />);
    expect(screen.getByText('Nothing logged for this day')).toBeOnTheScreen();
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
    // Only the AI ways need the plan, and each says so before the tap.
    const pro = screen.getAllByRole('button', { name: /, Pro$/ });
    expect(pro.map((row) => row.props.accessibilityLabel.split(',')[0])).toEqual([
      'Describe a meal',
      'Photograph a meal',
    ]);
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

const redraw = async (view: Awaited<ReturnType<typeof renderKit>>) => {
  const store = createPreferenceStore({ getItem: async () => 'dark', setItem: async () => {} });
  await store.hydrate();
  await act(async () =>
    view.rerender(
      <ThemeProvider store={store}>
        <ReducedMotionProvider store={fixedReducedMotionStore(false)}>
          <FoodScreen />
        </ReducedMotionProvider>
      </ThemeProvider>,
    ),
  );
};
const addSheetTitle = () => screen.queryByRole('header', { name: /^Add to / });

describe('the meal the add sheet starts on', () => {
  // The member is in India (UTC+5:30).
  it.each([
    ['2026-12-05T02:30:00Z', 'Add to Breakfast'],
    ['2026-12-05T07:30:00Z', 'Add to Lunch'],
    ['2026-12-05T11:00:00Z', 'Add to Snack'],
    ['2026-12-05T15:30:00Z', 'Add to Dinner'],
  ])('at %s it is the one for the time of day', async (now, title) => {
    jest.setSystemTime(new Date(now));
    await renderKit(<FoodScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Add food' }));
    expect(addSheetTitle()).toHaveTextContent(title);
  });

  it('stays put when the time of day moves on while the sheet is open', async () => {
    jest.setSystemTime(new Date('2026-12-05T05:20:00Z'));
    const view = await renderKit(<FoodScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Add food' }));
    fireEvent.press(screen.getByRole('checkbox', { name: 'Snack' }));
    jest.setSystemTime(new Date('2026-12-05T05:40:00Z'));
    await redraw(view);
    expect(addSheetTitle()).toHaveTextContent('Add to Snack');
  });

  it('is the meal pressed, when an empty meal is pressed', async () => {
    await renderKit(<FoodScreen />);
    fireEvent.press(screen.getByRole('button', { name: /^Snack/ }));
    expect(addSheetTitle()).toHaveTextContent('Add to Snack');
  });
});

describe('a link that asks for the add sheet (/food?add=1)', () => {
  it('opens it on today and drops the parameter, so it does not open again', async () => {
    const view = await renderKit(<FoodScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Previous day' }));
    mockParams = { add: '1' };
    await redraw(view);
    expect(addSheetTitle()).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /Back to today/ })).toBeNull();
    expect(mockSetParams).toHaveBeenCalledWith({ add: undefined });
    mockParams = {};
    await redraw(view);
    fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await redraw(view);
    expect(addSheetTitle()).toBeNull();
    // The same link works a second time.
    mockParams = { add: '1' };
    await redraw(view);
    expect(addSheetTitle()).toBeOnTheScreen();
  });

  it('replaces the address when the link itself opened the app', async () => {
    mockCanGoBack = false;
    mockParams = { add: '1' };
    await renderKit(<FoodScreen />);
    expect(addSheetTitle()).toBeOnTheScreen();
    expect(mockReplace).toHaveBeenCalledWith('/food');
  });
});

describe('the confirmation after adding', () => {
  const added = meal({ label: 'Poha', category: 'dinner', localDate: '2026-12-04' });
  const show = () =>
    showDiaryNotice({
      kind: 'added',
      ownerId: OWNER,
      id: added.id,
      category: 'dinner',
      date: '2026-12-04',
    });

  it('says where the food went, on the day it went to, and leaves by itself', async () => {
    mockMember = memberFixture({ data: { meals: [added] } });
    show();
    await renderKit(<FoodScreen />);
    expect(screen.getByText('Added to Dinner')).toBeOnTheScreen();
    expect(screen.getByText('Poha')).toBeOnTheScreen();
    await act(async () => jest.advanceTimersByTime(NOTICE_MS));
    expect(screen.queryByText('Added to Dinner')).toBeNull();
  });

  it('undoes it by deleting the item, and says so', async () => {
    mockMember = memberFixture({ data: { meals: [added] } });
    show();
    await renderKit(<FoodScreen />);
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
    });
    expect(mockSend.mock.calls[0]![0]).toMatchObject({
      kind: 'meal.delete',
      entityId: added.id,
      baseRevision: 1,
    });
    expect(screen.getByText('Poha deleted.')).toBeOnTheScreen();
    expect(screen.queryByText('Added to Dinner')).toBeNull();
  });

  it('keeps saying a failed undo until it is dismissed, and claims nothing was removed', async () => {
    mockSend.mockReset().mockRejectedValue({ code: '', message: 'Network request failed' });
    show();
    const view = await renderKit(<FoodScreen />);
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
    });
    await act(async () => jest.advanceTimersByTime(NOTICE_MS * 2));
    // Fresh data redraws the diary meanwhile.
    await redraw(view);
    expect(screen.getByText(/You’re offline, so this wasn’t saved/)).toBeOnTheScreen();
    expect(screen.queryByText(/deleted\./)).toBeNull();
    // Trying again sends the very same request, so one that did arrive is not refused.
    mockSend.mockResolvedValue({});
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    });
    expect(mockSend.mock.calls[1]![0]).toEqual(mockSend.mock.calls[0]![0]);
    expect(screen.getByText('Food deleted.')).toBeOnTheScreen();
  });

  it('sends one undo for two quick presses, and leaves a newer confirmation alone', async () => {
    let arrive = (_: unknown) => {};
    mockSend.mockReset().mockReturnValue(new Promise((resolve) => (arrive = resolve)));
    show();
    await renderKit(<FoodScreen />);
    const undo = screen.getByRole('button', { name: 'Undo' });
    await act(async () => {
      fireEvent.press(undo);
      fireEvent.press(undo);
    });
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Add another' })).toBeNull();
    const next = { ...added, id: '00000000-0000-4000-8000-0000000000cc' };
    await act(async () =>
      showDiaryNotice({
        kind: 'added',
        ownerId: OWNER,
        id: next.id,
        category: 'lunch',
        date: '2026-12-04',
      }),
    );
    await act(async () => arrive({}));
    expect(screen.getByText('Added to Lunch')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeOnTheScreen();
  });

  it.each([
    [1, 'absolute'],
    [2, undefined],
  ])('at text size %i keeps Add another clear of Undo', async (fontScale, position) => {
    show();
    await renderKit(<FoodScreen />, { fontScale });
    expect(StyleSheet.flatten(screen.getByTestId('diary-notice-again').props.style).position).toBe(
      position,
    );
  });

  it('goes straight to the next food for the same meal and day', async () => {
    show();
    await renderKit(<FoodScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Add another' }));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/food-search',
      params: { category: 'dinner', date: '2026-12-04' },
    });
  });

  it('is not shown to another member', async () => {
    showDiaryNotice({
      kind: 'added',
      ownerId: '00000000-0000-4000-8000-0000000000bb',
      id: added.id,
      category: 'dinner',
      date: '2026-12-04',
    });
    await renderKit(<FoodScreen />);
    expect(screen.queryByText('Added to Dinner')).toBeNull();
  });
});
