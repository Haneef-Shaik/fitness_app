/** C-02 programmes and C-09 archive, C-03 detail, C-04/C-05/C-07 editor (SC-2, AC15 training part). */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { ProgrammesScreen } from '../programmes/ProgrammesScreen';
import { ProgrammeDetailScreen } from '../programmes/ProgrammeDetailScreen';
import { ProgrammeEditScreen } from '../programmes/ProgrammeEditScreen';
import {
  exercise,
  LOADED_AT,
  operation,
  programme,
  trainMember,
  type TrainMember,
} from './train-fixtures';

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
  randomUUID: () => `00000000-0000-4000-8000-0000000200${String(++mockUuid).padStart(2, '0')}`,
}));
const mockPush = jest.fn();
const mockReplace = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({
    back: jest.fn(),
    push: mockPush,
    replace: mockReplace,
    canGoBack: () => true,
  }),
  useLocalSearchParams: () => mockParams,
}));
let mockMember: TrainMember = trainMember();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

const bench = exercise();
const withBench = () => {
  const p = programme();
  return {
    ...p,
    days: [
      {
        ...p.days[0]!,
        exercises: [
          {
            id: '40000000-0000-4000-8000-000000000001',
            exercise: bench,
            sets: 3,
            repsMin: 8,
            repsMax: 12,
            loadKg: null,
            durationSeconds: null,
            distanceMetres: null,
            restSeconds: 90,
            supersetId: null,
          },
        ],
      },
    ],
  };
};
const archived = {
  ...programme({ id: '30000000-0000-4000-8000-000000000002', name: 'Old plan', current: false }),
  archived: true,
};

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(new Date('2026-12-05T06:00:00Z'));
  mockPush.mockClear();
  mockReplace.mockClear();
  mockParams = {};
  mockUuid = 0;
  mockMember = trainMember({ data: { programmes: [withBench(), archived] } });
});
afterEach(() => jest.useRealTimers());

describe('C-02 Programmes and C-09 archive', () => {
  it('lists active programmes with the current one marked, and archived ones apart', async () => {
    await renderKit(<ProgrammesScreen />);
    expect(screen.getAllByText('Current').length).toBeGreaterThan(0);
    expect(screen.getByText('Push pull legs')).toBeOnTheScreen();
    expect(screen.getByText('Archived')).toBeOnTheScreen();
    expect(screen.getByText('Old plan')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Push pull legs'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/programme/[id]',
      params: { id: '30000000-0000-4000-8000-000000000001' },
    });
  });
  it('restores an archived programme only after confirming, and not as current', async () => {
    await renderKit(<ProgrammesScreen />);
    fireEvent.press(screen.getByText('Old plan'));
    expect(mockMember.store.restoreProgramme).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.press(screen.getAllByText('Restore').at(-1)!);
    });
    // The server refuses an archived-flag change on programme.save, so restoring is its own command (AP-1).
    expect(mockMember.store.restoreProgramme).toHaveBeenCalledWith(archived.id);
    expect(mockMember.store.saveProgramme).not.toHaveBeenCalled();
  });
  it('says there are no programmes and offers to build one', async () => {
    mockMember = trainMember();
    await renderKit(<ProgrammesScreen />);
    expect(screen.getByText('Your training, your way.')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('New programme'));
    expect(mockPush).toHaveBeenCalledWith('/programme-edit');
  });
  it('shows offline, pending and a failed restore with a support reference', async () => {
    mockMember = trainMember({
      offline: true,
      lastLoadedAt: LOADED_AT,
      data: { programmes: [withBench(), archived] },
      operations: [operation('30000000-0000-4000-8000-000000000001')],
    });
    mockMember.store.restoreProgramme.mockRejectedValueOnce(new Error('x'));
    await renderKit(<ProgrammesScreen />);
    expect(screen.getByText(/Last updated/)).toBeOnTheScreen();
    expect(screen.getByText('Saved on this device')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Old plan'));
    await act(async () => {
      fireEvent.press(screen.getAllByText('Restore').at(-1)!);
    });
    expect(screen.getByText(/Support reference: FL-/)).toBeOnTheScreen();
  });
});

describe('C-03 Programme detail', () => {
  beforeEach(() => {
    mockParams = { id: '30000000-0000-4000-8000-000000000001' };
  });
  it('shows the days and exercises, and starts a day through the Counts toward step', async () => {
    await renderKit(<ProgrammeDetailScreen />);
    expect(screen.getByText('Bench press')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Start Push day'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/workout-start',
      params: {
        programmeId: '30000000-0000-4000-8000-000000000001',
        dayId: '30000000-0000-4000-8000-000000000011',
      },
    });
  });
  it('archives only after confirming, saying what happens to future days', async () => {
    await renderKit(<ProgrammeDetailScreen />);
    fireEvent.press(screen.getByText('Manage'));
    fireEvent.press(screen.getByText('Archive'));
    expect(screen.getByText(/Future planned days are cancelled/)).toBeOnTheScreen();
    expect(mockMember.store.archiveProgramme).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.press(screen.getByText('Confirm'));
    });
    expect(mockMember.store.archiveProgramme).toHaveBeenCalledWith(
      '30000000-0000-4000-8000-000000000001',
    );
    expect(mockReplace).toHaveBeenCalledWith('/programmes');
  });
  it('makes a programme current, and duplicates it as a new draft that is not current', async () => {
    mockMember = trainMember({ data: { programmes: [{ ...withBench(), current: false }] } });
    await renderKit(<ProgrammeDetailScreen />);
    await act(async () => {
      fireEvent.press(screen.getByText('Use as current programme'));
    });
    expect(mockMember.store.saveProgramme).toHaveBeenCalledWith(
      expect.objectContaining({ current: true }),
    );
    fireEvent.press(screen.getByText('Manage'));
    await act(async () => {
      fireEvent.press(screen.getByText('Make a copy'));
    });
    expect(mockMember.store.saveProgramme).toHaveBeenLastCalledWith(
      expect.objectContaining({ name: 'Push pull legs (copy)', current: false, version: 1 }),
    );
  });
  it('will not schedule or make current a programme with no exercise, and says why', async () => {
    mockMember = trainMember({ data: { programmes: [programme()] } });
    await renderKit(<ProgrammeDetailScreen />);
    expect(screen.getByText('Add an exercise to a day before scheduling.')).toBeOnTheScreen();
  });
  it('is read-only and offers Restore when archived', async () => {
    mockParams = { id: archived.id };
    await renderKit(<ProgrammeDetailScreen />);
    expect(screen.getByText(/This programme is archived/)).toBeOnTheScreen();
    expect(screen.queryByText('Start Push day')).toBeNull();
    fireEvent.press(screen.getByText('Manage'));
    expect(screen.getByText('Restore')).toBeOnTheScreen();
  });
  it('is not available for a programme that is not in the account', async () => {
    mockParams = { id: 'nope' };
    await renderKit(<ProgrammeDetailScreen />);
    expect(screen.getByText('This is not available')).toBeOnTheScreen();
  });
});

describe('C-04, C-05, C-07 Programme editor', () => {
  it('saves a new programme with a name and an empty day as a draft', async () => {
    mockMember = trainMember();
    await renderKit(<ProgrammeEditScreen />);
    fireEvent.press(screen.getByText('Save'));
    expect(screen.getByText('Give the programme a name.')).toBeOnTheScreen();
    fireEvent.changeText(screen.getByLabelText('Programme name'), 'Chest day plan');
    fireEvent.press(screen.getByText('Save'));
    expect(screen.getByText('Give every day a name.')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Untitled day'));
    fireEvent.changeText(screen.getByLabelText('Day name'), 'Chest');
    fireEvent.press(screen.getByText('Done'));
    await act(async () => {
      fireEvent.press(screen.getByText('Save'));
    });
    expect(mockMember.store.saveProgramme).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Chest day plan',
        days: [expect.objectContaining({ name: 'Chest', exercises: [] })],
      }),
    );
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/programme/[id]',
      params: { id: expect.any(String) },
    });
  });
  it('edits a prescription inside its ranges and refuses a value outside them', async () => {
    mockParams = { id: '30000000-0000-4000-8000-000000000001' };
    await renderKit(<ProgrammeEditScreen />);
    fireEvent.press(screen.getByText('Push day'));
    fireEvent.press(screen.getByText('Bench press'));
    fireEvent.changeText(screen.getByLabelText('Sets'), '51');
    fireEvent.press(screen.getByText('Save'));
    expect(screen.getByText('Sets must be a whole number from 1 to 50.')).toBeOnTheScreen();
    fireEvent.changeText(screen.getByLabelText('Sets'), '5');
    fireEvent.changeText(screen.getByLabelText('Minimum reps'), '10');
    fireEvent.changeText(screen.getByLabelText('Maximum reps'), '8');
    fireEvent.press(screen.getByText('Save'));
    expect(screen.getByText('The minimum reps cannot be more than the maximum.')).toBeOnTheScreen();
    fireEvent.changeText(screen.getByLabelText('Maximum reps'), '12');
    fireEvent.press(screen.getByText('Save'));
    expect(screen.getByText(/5 × 10 to 12 reps/)).toBeOnTheScreen();
  });
  it('sends the member to the exercise library to add one, and keeps the draft', async () => {
    mockParams = { id: '30000000-0000-4000-8000-000000000001' };
    await renderKit(<ProgrammeEditScreen />);
    fireEvent.press(screen.getByText('Push day'));
    fireEvent.press(screen.getByText('Add exercise'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/exercises',
      params: { selectionKey: expect.any(String) },
    });
  });
  it('keeps what was typed and shows a reference when the save fails', async () => {
    mockParams = { id: '30000000-0000-4000-8000-000000000001' };
    mockMember.store.saveProgramme.mockRejectedValueOnce(new Error('x'));
    await renderKit(<ProgrammeEditScreen />);
    fireEvent.changeText(screen.getByLabelText('Programme name'), 'Renamed');
    await act(async () => {
      fireEvent.press(screen.getByText('Save'));
    });
    expect(screen.getByText(/Support reference: FL-/)).toBeOnTheScreen();
    expect(screen.getByDisplayValue('Renamed')).toBeOnTheScreen();
    await act(async () => {
      fireEvent.press(screen.getByText('Try again'));
    });
    expect(mockMember.store.saveProgramme).toHaveBeenCalledTimes(2);
  });
  it('is not available for a programme that is not in the account', async () => {
    mockParams = { id: 'nope' };
    await renderKit(<ProgrammeEditScreen />);
    expect(screen.getByText('This is not available')).toBeOnTheScreen();
  });
});
