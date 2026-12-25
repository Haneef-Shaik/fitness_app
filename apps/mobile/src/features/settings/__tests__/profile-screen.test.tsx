/** K-01 edit profile: name and weekly goal, validated first, saved once, and a failure keeps the input. */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { ProfileScreen } from '../ProfileScreen';
import {
  expectNoSupportReference,
  expectSupportReference,
  memberFixture,
} from './settings-fixtures';

jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000042' }));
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
const mockBack = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: mockBack, push: jest.fn(), canGoBack: () => true }),
}));
const mockEq = jest.fn();
const mockUpdate = jest.fn((_row: unknown) => ({ eq: mockEq }));
jest.mock('@/lib/supabase', () => ({
  requireBackend: () => ({ from: () => ({ update: mockUpdate }) }),
}));
let mockMember = memberFixture();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

beforeEach(() => {
  mockMember = memberFixture();
  mockBack.mockReset();
  mockUpdate.mockClear();
  mockEq.mockReset();
});

const save = async () => {
  await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Save' })));
};

describe('ProfileScreen (K-01 edit)', () => {
  it('saves the trimmed name and weekly goal, updates this phone, then goes back', async () => {
    mockEq.mockResolvedValueOnce({ error: null });
    await renderKit(<ProfileScreen />);
    fireEvent.changeText(screen.getByLabelText('Your name'), '  Asha R  ');
    fireEvent.press(screen.getByRole('radio', { name: '4' }));
    await save();
    expect(mockUpdate.mock.calls[0]![0]).toMatchObject({ display_name: 'Asha R', weekly_goal: 4 });
    expect(mockEq).toHaveBeenCalledWith('id', mockMember.profile.id);
    expect(mockMember.store.updateProfile).toHaveBeenCalledWith(
      expect.objectContaining({ displayName: 'Asha R', weeklyGoal: 4, timezone: 'Asia/Kolkata' }),
    );
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('offers one to seven workouts a week, with the saved one chosen', async () => {
    mockMember = memberFixture({ profile: { weeklyGoal: 3 } });
    await renderKit(<ProfileScreen />);
    expect(screen.getAllByRole('radio').map((r) => r.props.accessibilityLabel)).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
    ]);
    expect(screen.getByRole('radio', { name: '3' })).toBeChecked();
    fireEvent.press(screen.getByRole('radio', { name: '5' }));
    expect(screen.getByRole('radio', { name: '5' })).toBeChecked();
    expect(screen.getByRole('radio', { name: '3' })).not.toBeChecked();
  });

  it.each([
    ['an empty name', '   '],
    ['a name over 100 characters', 'x'.repeat(101)],
  ])('refuses %s before anything is sent', async (_case, name) => {
    await renderKit(<ProfileScreen />);
    fireEvent.changeText(screen.getByLabelText('Your name'), name);
    await save();
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(screen.getByText('Enter a name of up to 100 characters.')).toBeOnTheScreen();
    expectNoSupportReference();
  });

  it('a server refusal shows fixed copy and keeps the input', async () => {
    mockEq.mockResolvedValueOnce({
      error: { code: '42501', message: 'permission denied for table profiles' },
    });
    await renderKit(<ProfileScreen />);
    fireEvent.changeText(screen.getByLabelText('Your name'), 'Asha New');
    await save();
    expect(
      screen.getByText('Couldn’t save. Your changes are still here; try again.'),
    ).toBeOnTheScreen();
    expect(screen.queryByText(/permission denied/)).toBeNull();
    expectSupportReference(/permission denied/);
    expect(screen.getByLabelText('Your name').props.value).toBe('Asha New');
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('offline says so and keeps the input', async () => {
    mockEq.mockRejectedValueOnce(new TypeError('Network request failed'));
    await renderKit(<ProfileScreen />);
    await save();
    expect(screen.getByText(/You’re offline/)).toBeOnTheScreen();
    expect(mockMember.store.updateProfile).not.toHaveBeenCalled();
  });
});
