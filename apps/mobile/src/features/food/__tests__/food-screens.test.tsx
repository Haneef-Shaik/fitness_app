import { act, fireEvent, render, screen } from '@testing-library/react-native';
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
  data: { meals: [], targets: [], foods: [] },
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
