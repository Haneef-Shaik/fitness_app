/** H-13 Quick add: a draft that survives, a Save that needs a connection, blank macros unknown, no server words. */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { renderKit, words } from '@/ui/__tests__/kit-harness';
import { QuickAddScreen } from '../QuickAddScreen';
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
jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` };
});
const mockBack = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: mockBack, push: jest.fn(), canGoBack: () => true, replace: jest.fn() }),
  useLocalSearchParams: () => ({ category: 'lunch', date: '2026-12-05' }),
}));
const mockSend = jest.fn();
jest.mock('@/data/api', () => ({ sendOperation: (...args: unknown[]) => mockSend(...args) }));
let mockMember = memberFixture();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(new Date('2026-12-05T06:00:00Z'));
  mockSend.mockReset();
  mockBack.mockReset();
  mockMember = memberFixture();
});
afterEach(() => jest.useRealTimers());

const type = (label: string, value: string) =>
  fireEvent.changeText(screen.getByLabelText(label), value);
const save = async () => {
  await act(async () => {
    fireEvent.press(screen.getByRole('button', { name: 'Add to Lunch' }));
  });
};

describe('QuickAddScreen Save', () => {
  it('sends only through the store’s online write, so a refusal while offline sends nothing and keeps the draft', async () => {
    await renderKit(<QuickAddScreen />);
    type('Calories', '250');
    mockMember.store.onlineWrite.mockRejectedValueOnce(
      Object.assign(new Error('offline'), { code: 'offline' }),
    );
    await save();
    expect(mockMember.store.onlineWrite).toHaveBeenCalledTimes(1);
    expect(mockSend).not.toHaveBeenCalled();
    expect(mockBack).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue('250')).toBeOnTheScreen();
  });

  it('a failed Save keeps the draft and says why in the app’s words; the retry sends the same operation, then clears the draft', async () => {
    await renderKit(<QuickAddScreen />);
    type('Calories', '250');
    mockSend.mockRejectedValueOnce({ code: '', message: 'TypeError: Network request failed' });
    await save();
    expect(screen.getByText(/You’re offline/)).toBeOnTheScreen();
    expect(words().join(' ')).not.toContain('TypeError');
    expect(mockBack).not.toHaveBeenCalled();
    expect(mockMember.store.saveDraft).not.toHaveBeenCalledWith('meal:2026-12-05', null);
    mockSend.mockResolvedValueOnce({});
    await save();
    expect(mockSend).toHaveBeenCalledTimes(2);
    expect(mockSend.mock.calls[1]![0]).toEqual(mockSend.mock.calls[0]![0]);
    expect(mockSend.mock.calls[0]![0].kind).toBe('meal.log');
    expect(mockMember.store.saveDraft).toHaveBeenCalledWith('meal:2026-12-05', null);
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('editing after a failed Save sends a new operation id for the same meal', async () => {
    await renderKit(<QuickAddScreen />);
    type('Calories', '250');
    mockSend.mockRejectedValueOnce({ code: '', message: 'Network request failed' });
    await save();
    type('Calories', '260');
    mockSend.mockResolvedValueOnce({});
    await save();
    const [first, second] = mockSend.mock.calls.map((call) => call[0]);
    expect(second.id).not.toBe(first.id);
    expect(second.entityId).toBe(first.entityId);
  });

  it('refuses a quick add with no value before any send', async () => {
    await renderKit(<QuickAddScreen />);
    type('Name (optional)', 'Water');
    await save();
    expect(mockSend).not.toHaveBeenCalled();
    expect(
      screen.getByText('Enter the calories, or at least one of the other values.'),
    ).toBeOnTheScreen();
  });

  it('keeps blank macros unknown in what it sends, and names a blank label from the app', async () => {
    await renderKit(<QuickAddScreen />);
    type('Calories', '260');
    mockSend.mockResolvedValueOnce({});
    await save();
    const meal = mockSend.mock.calls[0]![0].payload.meal;
    expect(meal.nutrients).toEqual({
      kcal: 260,
      protein: null,
      carbs: null,
      fat: null,
      fibre: null,
    });
    expect(meal.label).toBe('Quick add');
    expect(meal).toMatchObject({ category: 'lunch', localDate: '2026-12-05', source: 'quick' });
  });

  it('never draws a server refusal’s own words', async () => {
    await renderKit(<QuickAddScreen />);
    type('Calories', '250');
    mockSend.mockRejectedValueOnce({
      code: '22023',
      message: 'Invalid meal: relation meal_items secret',
    });
    await save();
    expect(words().join(' ')).not.toContain('meal_items');
    expect(screen.getByText(/Some values aren’t valid/)).toBeOnTheScreen();
  });

  it('warns when calories and macros disagree and still lets the member save the stated calories', async () => {
    await renderKit(<QuickAddScreen />);
    type('Calories', '100');
    type('Protein (g)', '50');
    type('Carbs (g)', '50');
    type('Fat (g)', '20');
    expect(
      screen.getByText(/The calories don’t match the protein, carbs and fat/),
    ).toBeOnTheScreen();
    mockSend.mockResolvedValueOnce({});
    await save();
    expect(mockSend.mock.calls[0]![0].payload.meal.nutrients.kcal).toBe(100);
  });
});

describe('QuickAddScreen draft (offline relaunch)', () => {
  it('still holds what was typed for breakfast once the usual meal is lunch, as a new request', async () => {
    const typed = '00000000-0000-4000-8000-0000000000d1';
    mockMember = memberFixture({
      drafts: {
        'meal:2026-12-05': { category: 'breakfast', id: typed, operation: typed, kcal: '250' },
      },
    });
    await renderKit(<QuickAddScreen />);
    expect(screen.getByDisplayValue('250')).toBeOnTheScreen();
    mockSend.mockResolvedValueOnce({});
    await save();
    const sent = mockSend.mock.calls[0]![0];
    expect(sent.payload.meal.category).toBe('lunch');
    expect(sent.id).not.toBe(typed);
  });

  it('saves what is typed as a draft after a pause, and a new mount reads it back from the cache', async () => {
    const first = await renderKit(<QuickAddScreen />);
    type('Calories', '180');
    type('Name (optional)', 'Office samosa');
    await act(async () => {
      jest.advanceTimersByTime(400);
    });
    const saved = mockMember.store.saveDraft.mock.calls.at(-1) as unknown as [
      string,
      Record<string, string>,
    ];
    expect(saved[0]).toBe('meal:2026-12-05');
    expect(saved[1]).toMatchObject({ kcal: '180', label: 'Office samosa' });
    first.unmount();
    mockMember = memberFixture({ offline: true, drafts: { [saved[0]]: saved[1] } });
    await renderKit(<QuickAddScreen />);
    expect(screen.getByLabelText('Calories').props.value).toBe('180');
    expect(screen.getByLabelText('Name (optional)').props.value).toBe('Office samosa');
    expect(mockSend).not.toHaveBeenCalled();
  });
});
