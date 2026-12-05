import { act, fireEvent, screen } from '@testing-library/react-native';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { setCurrentLocale, t } from '@/lib/i18n';
import { GymNewScreen } from '../GymNewScreen';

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
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
jest.mock('expo-crypto', () => ({ randomUUID: () => 'generated-id' }));

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({
    replace: mockReplace,
    push: jest.fn(),
    back: jest.fn(),
    canGoBack: () => true,
  }),
}));
const mockRefresh = jest.fn();
jest.mock('@/shell/ShellProvider', () => ({ useShell: () => ({ refresh: mockRefresh }) }));
jest.mock('@/data/MemberProvider', () => ({
  useMember: () => ({ profile: { timezone: 'Asia/Kolkata' } }),
}));
const mockClear = jest.fn(async () => {});
jest.mock('@/data/useDraft', () => {
  const { useState: useDraftState } = jest.requireActual<typeof import('react')>('react');
  return {
    useDraft: <T,>(_key: string, initial: T) => {
      const [value, set] = useDraftState(initial);
      return {
        value,
        setValue: (update: (d: T) => T) => set(update),
        clear: mockClear,
        resume: jest.fn(),
      };
    },
  };
});
const mockGymCommand = jest.fn();
jest.mock('@/data/gym-api', () => ({
  gymCommand: (...args: unknown[]) => mockGymCommand(...args),
}));

beforeEach(() => setCurrentLocale('en'));

/** The header and the button both read "Create gym"; the button is the last one. */
const pressCreate = async () => {
  const buttons = screen.getAllByText(t('createGym'));
  await act(async () => {
    fireEvent.press(buttons[buttons.length - 1] as never);
  });
};

describe('GymNewScreen (O-01)', () => {
  it('creates the gym, reads the account’s gyms again, then opens the switcher, not a staff screen', async () => {
    mockGymCommand.mockResolvedValue({});
    await renderKit(<GymNewScreen />);
    await pressCreate();
    expect(mockGymCommand).toHaveBeenCalledWith(
      'generated-id',
      'gym.create',
      expect.objectContaining({ timezone: 'Asia/Kolkata' }),
      'generated-id',
    );
    expect(mockClear).toHaveBeenCalled();
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith('/gyms');
  });

  it('keeps the draft and says so in plain words when the server refuses, never its own message', async () => {
    mockGymCommand.mockRejectedValue(new Error('duplicate key value violates "gyms_code_key"'));
    await renderKit(<GymNewScreen />);
    await pressCreate();
    expect(screen.getByText(t('saveFailedDraft'))).toBeOnTheScreen();
    expect(screen.queryByText(/gyms_code_key|duplicate/)).toBeNull();
    expect(mockClear).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('reads in Hindi', async () => {
    setCurrentLocale('hi');
    await renderKit(<GymNewScreen />);
    expect(screen.getByText(t('createGymNotice'))).toBeOnTheScreen();
    expect(screen.getByText(t('gymName'))).toBeOnTheScreen();
  });
});
