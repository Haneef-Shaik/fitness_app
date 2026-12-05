import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { MealItem, NutritionTarget } from '@fitlog/domain';
import { AddFoodScreen } from '../AddFoodScreen';
import { FoodScreen } from '../FoodScreen';
import { TargetsScreen } from '../TargetsScreen';

// The kit and the router are replaced by plain host components: these tests are about what the screens do with the
// member's data and with a failed or refused Save, not about the kit's look.
jest.mock('@/ui', () => {
  const { Pressable, Text, TextInput, View } = jest.requireActual('react-native');
  const passthrough = ({ children }: { children?: unknown }) => <View>{children as never}</View>;
  return {
    Screen: passthrough,
    Card: passthrough,
    Header: ({ title }: { title: string }) => <Text>{title}</Text>,
    AppText: ({ children }: { children?: unknown }) => <Text>{children as never}</Text>,
    Field: ({
      label,
      value,
      onChangeText,
    }: {
      label: string;
      value: string;
      onChangeText: (text: string) => void;
    }) => <TextInput accessibilityLabel={label} value={value} onChangeText={onChangeText} />,
    Choice: ({ label, onPress }: { label: string; onPress: () => void }) => (
      <Pressable onPress={onPress}>
        <Text>{label}</Text>
      </Pressable>
    ),
    AppButton: ({ label, onPress }: { label: string; onPress: () => void }) => (
      <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}>
        <Text>{label}</Text>
      </Pressable>
    ),
  };
});
jest.mock('@/ui/ProgressRing', () => {
  const { Text } = jest.requireActual('react-native');
  return {
    ProgressRing: (props: { value: number; target: number | null; incomplete?: boolean }) => (
      <Text testID="ring">{JSON.stringify(props)}</Text>
    ),
  };
});
jest.mock('@/theme', () => ({
  useTheme: () => ({ theme: { spacing: { xs: 2, sm: 4, md: 8, xl: 16 } } }),
}));
jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` };
});
const mockBack = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: mockBack, push: jest.fn() }),
  useLocalSearchParams: () => ({ category: 'lunch', date: '2026-12-05' }),
}));
const mockSendOperation = jest.fn();
jest.mock('@/data/api', () => ({
  sendOperation: (...args: unknown[]) => mockSendOperation(...args),
}));

const mockMember = {
  profile: { id: '00000000-0000-4000-8000-0000000000aa', timezone: 'Asia/Kolkata' },
  data: { meals: [] as MealItem[], targets: [] as NutritionTarget[], foods: [] },
  offline: false,
  store: { onlineWrite: jest.fn(async (work: () => Promise<void>) => work()) },
};
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));
const mockDraftClear = jest.fn(async () => {});
jest.mock('@/data/useDraft', () => ({
  useDraft: (_key: string, defaults: Record<string, string>) => {
    const { useState } = jest.requireActual('react');
    const [value, setValue] = useState(defaults);
    return { value, setValue, clear: mockDraftClear, storageError: false };
  },
}));

const meal = (kcal: number | null, protein: number | null): MealItem => ({
  id: '00000000-0000-4000-8000-0000000000b1',
  ownerId: mockMember.profile.id,
  label: 'Lunch',
  foodId: null,
  quantity: 1,
  unit: 'serving',
  nutrients: { kcal, protein, carbs: null, fat: null, fibre: null },
  category: 'lunch',
  consumedAt: '2026-12-05T07:00:00Z',
  localDate: '2026-12-05',
  timezone: 'Asia/Kolkata',
  source: 'member-quick-add:v1',
  confirmed: true,
  estimate: true,
  revision: 1,
  deletedAt: null,
});
const target = (kcal: number): NutritionTarget => ({
  id: '00000000-0000-4000-8000-0000000000c1',
  effectiveDate: '2026-11-01',
  kcal,
  protein: 100,
  carbs: null,
  fat: null,
  fibre: null,
});
const press = async (label: string) => {
  await act(async () => {
    fireEvent.press(screen.getByLabelText(label));
  });
};

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(new Date('2026-12-05T06:00:00Z'));
  mockSendOperation.mockReset();
  mockBack.mockReset();
  mockDraftClear.mockClear();
  mockMember.data = { meals: [], targets: [], foods: [] };
});
afterEach(() => jest.useRealTimers());

describe('FoodScreen (AC18)', () => {
  it('an empty day shows no figures, no ring share and no error', () => {
    render(<FoodScreen />);
    expect(JSON.parse(screen.getByTestId('ring').props.children)).toMatchObject({
      value: 0,
      target: null,
    });
    expect(screen.queryByText('Known subtotal · some values unknown')).toBeNull();
  });

  it('shows per nutrient how many logged items state it (coverage), and nothing on an empty day', () => {
    mockMember.data = {
      meals: [meal(500, null), { ...meal(300, 20), id: '00000000-0000-4000-8000-0000000000b2' }],
      targets: [],
      foods: [],
    };
    const { unmount } = render(<FoodScreen />);
    expect(screen.getByText('1 of 2 items state this')).toBeTruthy();
    expect(screen.getAllByText('2 of 2 items state this').length).toBeGreaterThan(0);
    unmount();
    mockMember.data = { meals: [], targets: [], foods: [] };
    render(<FoodScreen />);
    expect(screen.queryByText(/items state this/)).toBeNull();
  });

  it('an unknown protein is a dash and the day is flagged incomplete, never a zero', () => {
    mockMember.data = { meals: [meal(500, null)], targets: [target(2000)], foods: [] };
    render(<FoodScreen />);
    expect(JSON.parse(screen.getByTestId('ring').props.children)).toMatchObject({
      target: 100,
      incomplete: true,
    });
    expect(screen.getAllByText('Known subtotal · some values unknown').length).toBeGreaterThan(0);
    expect(screen.queryByText('0 / 100 g')).toBeNull();
  });

  it('a day over its target shows the figure over it', () => {
    mockMember.data = { meals: [meal(2300, 120)], targets: [target(2000)], foods: [] };
    render(<FoodScreen />);
    expect(screen.getByText('2300 / 2000')).toBeTruthy();
    expect(JSON.parse(screen.getByTestId('ring').props.children)).toMatchObject({
      value: 120,
      incomplete: false,
    });
  });
});

describe('AddFoodScreen Save', () => {
  it('a failed Save keeps the draft and shows the error; the retry sends the same operation, then clears the draft', async () => {
    render(<AddFoodScreen />);
    fireEvent.changeText(screen.getByLabelText('Food or meal name'), 'Poha');
    fireEvent.changeText(screen.getByLabelText('Calories'), '250');
    mockSendOperation.mockRejectedValueOnce({ code: '08006', message: 'Network request failed' });
    await press('Save');
    expect(screen.getByText('Network request failed')).toBeTruthy();
    expect(mockDraftClear).not.toHaveBeenCalled();
    expect(mockBack).not.toHaveBeenCalled();
    mockSendOperation.mockResolvedValueOnce({});
    await press('Save');
    expect(mockSendOperation).toHaveBeenCalledTimes(2);
    expect(mockSendOperation.mock.calls[1]![0]).toEqual(mockSendOperation.mock.calls[0]![0]);
    expect(mockSendOperation.mock.calls[0]![0].kind).toBe('meal.log');
    expect(mockDraftClear).toHaveBeenCalledTimes(1);
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('editing a form after a failed Save sends a new operation id, not a reused one', async () => {
    render(<AddFoodScreen />);
    fireEvent.changeText(screen.getByLabelText('Food or meal name'), 'Poha');
    fireEvent.changeText(screen.getByLabelText('Calories'), '250');
    mockSendOperation.mockRejectedValueOnce({ code: '08006', message: 'Network request failed' });
    await press('Save');
    fireEvent.changeText(screen.getByLabelText('Calories'), '260');
    mockSendOperation.mockResolvedValueOnce({});
    await press('Save');
    const [first, second] = mockSendOperation.mock.calls.map((call) => call[0]);
    expect(second.id).not.toBe(first.id);
    expect(second.entityId).toBe(first.entityId);
  });

  it('refuses a quick add with no value before any send', async () => {
    render(<AddFoodScreen />);
    fireEvent.changeText(screen.getByLabelText('Food or meal name'), 'Water');
    await press('Save');
    expect(mockSendOperation).not.toHaveBeenCalled();
    expect(mockDraftClear).not.toHaveBeenCalled();
  });
});

describe('TargetsScreen Save', () => {
  it('asks to confirm before replacing a target that starts today, and sends replace only on the second Save', async () => {
    render(<TargetsScreen />);
    fireEvent.changeText(screen.getByLabelText('Calories'), '2100');
    mockSendOperation.mockRejectedValueOnce({
      code: '40001',
      message: 'A target already starts on this date; confirm to replace it',
    });
    await press('Save');
    expect(screen.getByText(/confirm to replace it/)).toBeTruthy();
    expect(mockSendOperation.mock.calls[0]![0].payload.replace).toBe(false);
    expect(mockDraftClear).not.toHaveBeenCalled();
    mockSendOperation.mockResolvedValueOnce({});
    await press('Save');
    expect(mockSendOperation.mock.calls[1]![0].payload.replace).toBe(true);
    expect(mockDraftClear).toHaveBeenCalledTimes(1);
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('refuses a target with no value before any send', async () => {
    render(<TargetsScreen />);
    await press('Save');
    expect(mockSendOperation).not.toHaveBeenCalled();
  });
});
