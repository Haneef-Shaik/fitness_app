/** H-15 Targets: manual targets, replace only on a confirming second Save, and no server words. */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { renderKit, words } from '@/ui/__tests__/kit-harness';
import { TargetsScreen } from '../TargetsScreen';
import { memberFixture, target } from './food-fixtures';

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
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n + 3000).padStart(12, '0')}` };
});
const mockBack = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: mockBack, push: jest.fn(), canGoBack: () => true, replace: jest.fn() }),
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
    fireEvent.press(screen.getByRole('button', { name: 'Save targets' }));
  });
};

describe('TargetsScreen Save', () => {
  it('asks to confirm before replacing a target that starts today, and sends replace only on the second Save', async () => {
    await renderKit(<TargetsScreen />);
    type('Calories', '2100');
    mockSend.mockRejectedValueOnce({
      code: '40001',
      message: 'A target already starts on this date; confirm to replace it',
    });
    await save();
    expect(screen.getByText(/Save again to replace them/)).toBeOnTheScreen();
    expect(mockSend.mock.calls[0]![0].payload.replace).toBe(false);
    expect(mockMember.store.saveDraft).not.toHaveBeenCalledWith('nutrition-targets', null);
    mockSend.mockResolvedValueOnce({});
    await save();
    expect(mockSend.mock.calls[1]![0].payload.replace).toBe(true);
    expect(mockMember.store.saveDraft).toHaveBeenCalledWith('nutrition-targets', null);
    // The member stays, with a confirmation and the way back.
    expect(screen.getByText('Targets saved. They count from today.')).toBeOnTheScreen();
    expect(mockBack).not.toHaveBeenCalled();
    fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('editing a field after the conflict withdraws the confirmation', async () => {
    await renderKit(<TargetsScreen />);
    type('Calories', '2100');
    mockSend.mockRejectedValueOnce({ code: '40001', message: 'confirm to replace it' });
    await save();
    type('Calories', '2200');
    mockSend.mockResolvedValueOnce({});
    await save();
    expect(mockSend.mock.calls[1]![0].payload.replace).toBe(false);
  });

  it('refuses a target with no value before any send', async () => {
    await renderKit(<TargetsScreen />);
    await save();
    expect(mockSend).not.toHaveBeenCalled();
    expect(
      screen.getByText('Enter the calories, or at least one of the other values.'),
    ).toBeOnTheScreen();
  });

  it('sends blank nutrients as unknown, not zero, and never draws a server refusal’s words', async () => {
    await renderKit(<TargetsScreen />);
    type('Calories', '2000');
    mockSend.mockRejectedValueOnce({
      code: '22023',
      message: 'check constraint nutrition_targets_kcal_check',
    });
    await save();
    expect(words().join(' ')).not.toContain('nutrition_targets');
    mockSend.mockResolvedValueOnce({});
    await save();
    expect(mockSend.mock.calls[1]![0].payload.target).toMatchObject({
      kcal: 2000,
      protein: null,
      carbs: null,
      fat: null,
    });
  });

  const shown = () =>
    ['Calories', 'Protein (g)', 'Carbs (g)', 'Fat (g)', 'Fibre (g)'].map(
      (label) => screen.getByLabelText(label).props.value,
    );
  const CURRENT = ['2300', '140', '260', '70', ''];

  it('starts from the targets in effect, so changing one keeps the others', async () => {
    mockMember = memberFixture({ data: { targets: [target()] } });
    await renderKit(<TargetsScreen />);
    expect(screen.getByText('Your targets since 1 Nov 2026')).toBeOnTheScreen();
    expect(shown()).toEqual(CURRENT);
    type('Calories', '2100');
    mockSend.mockResolvedValueOnce({});
    await save();
    expect(mockSend.mock.calls[0]![0].payload.target).toMatchObject({
      effectiveDate: '2026-12-05',
      kcal: 2100,
      protein: 140,
      carbs: 260,
      fat: 70,
      fibre: null,
    });
  });

  it('keeps an unsaved draft, but not the blank one an earlier version saved by itself', async () => {
    const blank = { id: 'a', operation: 'b', kcal: '', protein: '', carbs: '', fat: '', fibre: '' };
    mockMember = memberFixture({
      data: { targets: [target()] },
      drafts: { 'nutrition-targets': { ...blank, kcal: '1900' } },
    });
    const first = await renderKit(<TargetsScreen />);
    expect(shown()).toEqual(['1900', '', '', '', '']);
    first.unmount();
    mockMember = memberFixture({
      data: { targets: [target()] },
      drafts: { 'nutrition-targets': blank },
    });
    await renderKit(<TargetsScreen />);
    expect(shown()).toEqual(CURRENT);
  });

  it('confirms before replacing targets that arrived from another device while the form was open', async () => {
    await renderKit(<TargetsScreen />);
    type('Calories', '2100');
    mockMember = {
      ...mockMember,
      data: { ...mockMember.data, targets: [target({ effectiveDate: '2026-12-05' })] },
    };
    // A change made in the form draws it again, now with what the sync brought in.
    type('Calories', '2150');
    mockSend.mockRejectedValueOnce({ code: '40001', message: 'confirm to replace' });
    await save();
    expect(mockSend.mock.calls[0]![0].payload.replace).toBe(false);
    mockSend.mockResolvedValueOnce({});
    await save();
    expect(mockSend.mock.calls[1]![0].payload.replace).toBe(true);
  });

  it('says that targets already set today are replaced, and one Save does it', async () => {
    mockMember = memberFixture({ data: { targets: [target({ effectiveDate: '2026-12-05' })] } });
    await renderKit(<TargetsScreen />);
    expect(screen.getByText('You set these today. Saving replaces them.')).toBeOnTheScreen();
    type('Calories', '2100');
    mockSend.mockResolvedValueOnce({});
    await save();
    expect(mockSend.mock.calls[0]![0].payload.replace).toBe(true);
  });
});
