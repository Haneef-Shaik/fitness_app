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
let mockRoles = new Map<string, string>();
jest.mock('@/shell/ShellProvider', () => ({
  useShell: () => ({
    refresh: mockRefresh,
    gyms: { status: 'ready', value: { roles: mockRoles, linked: new Map() } },
  }),
}));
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

beforeEach(() => {
  setCurrentLocale('en');
  mockRoles = new Map();
  for (const mock of [mockReplace, mockRefresh, mockClear, mockGymCommand]) mock.mockClear();
});
afterEach(() => jest.useRealTimers());

const fill = (code = 'iw1') => {
  fireEvent.changeText(screen.getByLabelText(t('gymName')), 'Iron Works');
  fireEvent.changeText(screen.getByLabelText(t('gymCode')), code);
};

/** The header and the button both read "Create gym"; the button is the last one. */
const pressCreate = async () => {
  const buttons = screen.getAllByText(t('createGym'));
  await act(async () => {
    fireEvent.press(buttons[buttons.length - 1] as never);
  });
};

describe('GymNewScreen (O-01)', () => {
  it('creates the gym, reads the account’s gyms again, and opens it once they list it', async () => {
    mockGymCommand.mockResolvedValue({});
    await renderKit(<GymNewScreen />);
    fill();
    await pressCreate();
    expect(mockGymCommand).toHaveBeenCalledWith(
      'generated-id',
      'gym.create',
      expect.objectContaining({ name: 'Iron Works', code: 'IW1', timezone: 'Asia/Kolkata' }),
      'generated-id',
    );
    expect(mockClear).toHaveBeenCalled();
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    // The route gate would refuse it before the role is read.
    expect(mockReplace).not.toHaveBeenCalled();
    mockRoles = new Map([['generated-id', 'owner']]);
    await act(async () => {
      // Any render after the shell has read the new role is enough.
      fireEvent.changeText(screen.getByLabelText(/^Contact/), '1');
    });
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/gym/[gymId]/today',
      params: { gymId: 'generated-id' },
    });
  });

  it('fills the code in from the name, and leaves alone one that was typed or cleared', async () => {
    await renderKit(<GymNewScreen />);
    const code = () => screen.getByLabelText(t('gymCode')).props.value as string;
    fireEvent.changeText(screen.getByLabelText(t('gymName')), 'Iron & Steel Works');
    expect(code()).toBe('IRONSTEE');
    fireEvent.changeText(screen.getByLabelText(t('gymCode')), '');
    expect(code()).toBe('');
    fireEvent.changeText(screen.getByLabelText(t('gymCode')), 'isw');
    fireEvent.changeText(screen.getByLabelText(t('gymName')), 'Iron Works');
    expect(code()).toBe('ISW');
  });

  it('says the gym was created by an earlier try, as it was then, before opening it', async () => {
    mockGymCommand.mockRejectedValue(
      Object.assign(new Error('Command ID reused'), { code: '22023' }),
    );
    await renderKit(<GymNewScreen />);
    fill();
    await pressCreate();
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    expect(screen.getByText(t('deskSavedBefore'))).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: t('createGym') })).toBeNull();
    expect(mockReplace).not.toHaveBeenCalled();
    fireEvent.press(screen.getByText(t('deskSavedSeeGym')));
    expect(screen.getByText(t('loadingData'))).toBeOnTheScreen();
  });

  it('shows the list of gyms when the new one never appears', async () => {
    jest.useFakeTimers();
    mockGymCommand.mockResolvedValue({});
    await renderKit(<GymNewScreen />);
    fill();
    await pressCreate();
    await act(async () => {
      jest.advanceTimersByTime(5000);
    });
    expect(mockReplace).toHaveBeenCalledWith('/gyms');
  });

  it('asks for a name and a usable code before sending anything', async () => {
    await renderKit(<GymNewScreen />);
    fill('A-1');
    fireEvent.changeText(screen.getByLabelText(t('gymName')), ' ');
    await pressCreate();
    expect(screen.getByText(t('deskNameNeeded'))).toBeOnTheScreen();
    expect(screen.getByText(t('deskGymCodeBad'))).toBeOnTheScreen();
    expect(mockGymCommand).not.toHaveBeenCalled();
  });

  it('a code another gym uses is said at the field, never in the server’s words', async () => {
    mockGymCommand.mockRejectedValue(
      Object.assign(new Error('duplicate key value violates "gyms_code_key"'), { code: '23505' }),
    );
    await renderKit(<GymNewScreen />);
    fill();
    await pressCreate();
    expect(screen.getByText(t('deskGymCodeTaken'))).toBeOnTheScreen();
    expect(screen.queryByText(/gyms_code_key|duplicate/)).toBeNull();
    expect(mockClear).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('says there is no connection, and that the gym may not be saved', async () => {
    mockGymCommand.mockRejectedValue(new TypeError('Network request failed'));
    await renderKit(<GymNewScreen />);
    fill();
    await pressCreate();
    expect(screen.getByText(t('ownErrOffline'))).toBeOnTheScreen();
    expect(mockClear).not.toHaveBeenCalled();
  });

  it('keeps the draft and says so when the save fails for another reason', async () => {
    mockGymCommand.mockRejectedValue(new Error('boom in public.gyms'));
    await renderKit(<GymNewScreen />);
    fill();
    await pressCreate();
    expect(screen.getByText(t('saveFailedDraft'))).toBeOnTheScreen();
    expect(screen.queryByText(/public\.gyms/)).toBeNull();
    expect(mockClear).not.toHaveBeenCalled();
  });

  it('reads in Hindi', async () => {
    setCurrentLocale('hi');
    await renderKit(<GymNewScreen />);
    expect(screen.getByText(t('createGymNotice'))).toBeOnTheScreen();
    expect(screen.getByText(t('gymName'))).toBeOnTheScreen();
  });
});
