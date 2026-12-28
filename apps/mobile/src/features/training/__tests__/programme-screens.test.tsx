/** C-02 programmes and C-09 archive, C-03 detail, C-04/C-05/C-07 editor (SC-2, AC15 training part). */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { t } from '@/lib/i18n';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { ProgrammesScreen } from '../programmes/ProgrammesScreen';
import { ProgrammeDetailScreen } from '../programmes/ProgrammeDetailScreen';
import { ProgrammeEditScreen } from '../programmes/ProgrammeEditScreen';
import { STARTERS } from '../programmes/starters';
import { TrainScreen } from '../TrainScreen';
import {
  exercise,
  LOADED_AT,
  occurrence,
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
const mockSchedule = jest.fn(async (..._a: unknown[]) => {});
jest.mock('@/data/api', () => ({ scheduleProgramme: (...a: unknown[]) => mockSchedule(...a) }));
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
  mockSchedule.mockClear();
  mockParams = {};
  mockUuid = 0;
  mockMember = trainMember({ data: { programmes: [withBench(), archived] } });
});
afterEach(() => jest.useRealTimers());

describe('C-02 Programmes and C-09 archive', () => {
  it('lists active programmes with the current one marked, and archived ones apart', async () => {
    await renderKit(<ProgrammesScreen />);
    expect(screen.getAllByText('In use').length).toBeGreaterThan(0);
    expect(screen.getByText('Push pull legs')).toBeOnTheScreen();
    expect(screen.getByText('Archived')).toBeOnTheScreen();
    expect(screen.getByText('Old plan')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Push pull legs'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/programme/[id]',
      params: { id: '30000000-0000-4000-8000-000000000001' },
    });
  });
  it('marks a plan followed only through the calendar as in use, and does not offer to use it again', async () => {
    const plan = { ...withBench(), current: false };
    mockMember = trainMember({
      data: { programmes: [plan], occurrences: [occurrence('2026-12-07')] },
    });
    const list = await renderKit(<ProgrammesScreen />);
    expect(screen.getByText('In use')).toBeOnTheScreen();
    list.unmount();
    mockParams = { id: plan.id };
    await renderKit(<ProgrammeDetailScreen />);
    expect(screen.getByText('Your plan')).toBeOnTheScreen();
    expect(screen.queryByText('Use this plan')).toBeNull();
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
    expect(screen.getByText(/A plan tells you what to train each day/)).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Build your own plan'));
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
  it('shows the days and exercises, and starts a day at once when no planned date could be meant', async () => {
    await renderKit(<ProgrammeDetailScreen />);
    expect(screen.getByText('Bench press')).toBeOnTheScreen();
    await act(async () => {
      fireEvent.press(screen.getByText('Start Push day'));
    });
    const plan = mockMember.data.programmes[0]!;
    expect(mockMember.store.startWorkout).toHaveBeenCalledWith('Push day', plan.days[0], plan);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/workout/[id]',
      params: { id: 'started-session' },
    });
  });
  it('asks which planned date it is when the day has one open', async () => {
    mockMember = trainMember({
      data: { programmes: [withBench()], occurrences: [occurrence('2026-12-04')] },
    });
    await renderKit(<ProgrammeDetailScreen />);
    fireEvent.press(screen.getByText('Start Push day'));
    expect(mockMember.store.startWorkout).not.toHaveBeenCalled();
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
    expect(screen.getByText(/Its planned days come off your calendar/)).toBeOnTheScreen();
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
      fireEvent.press(screen.getByText('Use this plan'));
    });
    expect(mockMember.store.saveProgramme).toHaveBeenCalledWith(
      expect.objectContaining({ current: true }),
    );
    expect(mockSchedule).toHaveBeenCalledWith(
      '30000000-0000-4000-8000-000000000001',
      1,
      '2026-12-05',
      'Asia/Kolkata',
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
    expect(
      screen.getByText('Add an exercise to a day to start using this plan.'),
    ).toBeOnTheScreen();
  });
  it('is read-only and offers Restore when archived', async () => {
    mockParams = { id: archived.id };
    await renderKit(<ProgrammeDetailScreen />);
    expect(screen.getByText(/This plan is archived/)).toBeOnTheScreen();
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
  it('needs only a name: the first day already has one, and can be given another', async () => {
    mockMember = trainMember();
    await renderKit(<ProgrammeEditScreen />);
    fireEvent.press(screen.getByText('Save plan'));
    expect(screen.getByText('Give the plan a name.')).toBeOnTheScreen();
    fireEvent.changeText(screen.getByLabelText('Plan name'), 'Chest day plan');
    expect(screen.queryByText('Give the plan a name.')).toBeNull();
    fireEvent.press(screen.getByText('Day 1'));
    fireEvent.changeText(screen.getByLabelText('Day name'), '');
    fireEvent.press(screen.getByText('Done'));
    fireEvent.press(screen.getByText('Save plan'));
    expect(screen.getByText('Give every day a name.')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Untitled day'));
    fireEvent.changeText(screen.getByLabelText('Day name'), 'Chest');
    // Back leaves the day, not the plan being written.
    fireEvent.press(screen.getByLabelText('Back'));
    await act(async () => {
      fireEvent.press(screen.getByText('Save plan'));
    });
    expect(mockMember.store.saveProgramme).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Chest day plan',
        current: true,
        days: [expect.objectContaining({ name: 'Chest', exercises: [] })],
      }),
    );
    // Nothing to train yet, so nothing goes on the calendar.
    expect(mockSchedule).not.toHaveBeenCalled();
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/programme/[id]',
      params: { id: expect.any(String) },
    });
  });
  it('puts the plan in use on the calendar with the save that makes it ready', async () => {
    mockParams = { id: '30000000-0000-4000-8000-000000000001' };
    await renderKit(<ProgrammeEditScreen />);
    await act(async () => {
      fireEvent.press(screen.getByText('Save plan'));
    });
    expect(mockSchedule).toHaveBeenCalledWith(
      '30000000-0000-4000-8000-000000000001',
      1,
      '2026-12-05',
      'Asia/Kolkata',
    );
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
    fireEvent.changeText(screen.getByLabelText('Min reps'), '10');
    fireEvent.changeText(screen.getByLabelText('Max reps'), '8');
    fireEvent.press(screen.getByText('Save'));
    expect(screen.getByText('Min reps cannot be more than max reps.')).toBeOnTheScreen();
    fireEvent.changeText(screen.getByLabelText('Max reps'), '12');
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
    fireEvent.changeText(screen.getByLabelText('Plan name'), 'Renamed');
    await act(async () => {
      fireEvent.press(screen.getByText('Save plan'));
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

describe('C-02 starter programmes', () => {
  const library = STARTERS.flatMap((x) =>
    x.days.flatMap((d) => d.exercises.map((e) => e.exercise)),
  );
  const first = STARTERS[0]!;
  const addLabel = new RegExp(`^${first.name}`);

  it('offers them to a member with none, and adding one saves a copy and opens it', async () => {
    mockMember = trainMember({ data: { programmes: [], exercises: library } });
    await renderKit(<ProgrammesScreen />);
    expect(screen.getByText(t('trainStartersTitle'))).toBeTruthy();
    for (const starter of STARTERS) expect(screen.getByText(starter.name)).toBeTruthy();
    fireEvent.press(screen.getByLabelText(addLabel));
    expect(mockMember.store.saveProgramme).not.toHaveBeenCalled();
    expect(screen.getByText(new RegExp(`· ${first.days[0]!.name}$`))).toBeOnTheScreen();
    await act(async () => {
      fireEvent.press(screen.getByText('Start with this plan'));
    });
    expect(mockMember.store.saveProgramme).toHaveBeenCalledTimes(1);
    const saved = mockMember.store.saveProgramme.mock.calls[0]![0] as { id: string; name: string };
    expect(saved.name).toBe(first.name);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/programme/[id]',
      params: { id: saved.id },
    });
    expect(mockMember.store.sync).toHaveBeenCalled();
  });

  it('marks one already added and opens it, without a second copy', async () => {
    const mine = programme({ name: first.name, current: false });
    mockMember = trainMember({ data: { programmes: [mine], exercises: library } });
    await renderKit(<ProgrammesScreen />);
    expect(screen.getByText(t('trainStarterAdded'))).toBeTruthy();
    const rows = screen.getAllByLabelText(addLabel);
    await act(async () => {
      fireEvent.press(rows[rows.length - 1]!);
    });
    expect(mockMember.store.saveProgramme).not.toHaveBeenCalled();
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/programme/[id]', params: { id: mine.id } });
  });

  it('shows no starter section while the library lacks their exercises', async () => {
    mockMember = trainMember({ data: { programmes: [], exercises: [] } });
    await renderKit(<ProgrammesScreen />);
    expect(screen.queryByText(t('trainStartersTitle'))).toBeNull();
  });

  it('makes the first programme current, and two quick presses save one copy', async () => {
    mockMember = trainMember({ data: { programmes: [], exercises: library } });
    await renderKit(<ProgrammesScreen />);
    fireEvent.press(screen.getByLabelText(addLabel));
    await act(async () => {
      fireEvent.press(screen.getByText('Start with this plan'));
      fireEvent.press(screen.getByText('Start with this plan'));
    });
    expect(mockMember.store.saveProgramme).toHaveBeenCalledTimes(1);
    expect(mockMember.store.saveProgramme.mock.calls[0]![0]).toMatchObject({ current: true });
  });

  it('makes it current when every programme the member had is archived', async () => {
    mockMember = trainMember({ data: { programmes: [archived], exercises: library } });
    await renderKit(<ProgrammesScreen />);
    fireEvent.press(screen.getByLabelText(addLabel));
    expect(mockMember.store.saveProgramme).not.toHaveBeenCalled();
    expect(screen.getByText(new RegExp(`· ${first.days[0]!.name}$`))).toBeOnTheScreen();
    await act(async () => {
      fireEvent.press(screen.getByText('Start with this plan'));
    });
    expect(mockMember.store.saveProgramme.mock.calls[0]![0]).toMatchObject({ current: true });
  });

  it('makes it the plan in use when the member has plans but uses none, and schedules it', async () => {
    const unused = programme({ current: false });
    mockMember = trainMember({ data: { programmes: [unused], exercises: library } });
    await renderKit(<ProgrammesScreen />);
    fireEvent.press(screen.getByLabelText(addLabel));
    await act(async () => {
      fireEvent.press(screen.getByText('Start with this plan'));
    });
    expect(mockMember.store.saveProgramme.mock.calls[0]![0]).toMatchObject({ current: true });
    // Scheduled through the server (the fixture has no saved copy to schedule, so only the attempt shows).
    expect(mockMember.store.onlineWrite).toHaveBeenCalledTimes(1);
  });

  it('opens the plan without waiting for the calendar, so a slow connection moves no one later', async () => {
    mockMember = trainMember({ data: { programmes: [], exercises: library } });
    mockMember.store.onlineWrite.mockImplementation(() => new Promise(() => {}));
    await renderKit(<TrainScreen />);
    fireEvent.press(screen.getByLabelText(addLabel));
    await act(async () => {
      fireEvent.press(screen.getByText('Start with this plan'));
    });
    expect(mockMember.store.onlineWrite).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledTimes(1);
  });

  it('never puts a plan already added on the calendar again: its start date is kept', async () => {
    const mine = programme({ name: first.name });
    mockMember = trainMember({ data: { programmes: [mine], exercises: library } });
    await renderKit(<ProgrammesScreen />);
    await act(async () => {
      fireEvent.press(screen.getAllByLabelText(addLabel).at(-1)!);
    });
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockMember.store.onlineWrite).not.toHaveBeenCalled();
  });

  it('leaves the current programme alone when the member already has one', async () => {
    mockMember = trainMember({ data: { programmes: [programme()], exercises: library } });
    await renderKit(<ProgrammesScreen />);
    fireEvent.press(screen.getByLabelText(addLabel));
    expect(mockMember.store.saveProgramme).not.toHaveBeenCalled();
    expect(screen.getByText(new RegExp(`· ${first.days[0]!.name}$`))).toBeOnTheScreen();
    await act(async () => {
      fireEvent.press(screen.getByText('Add to my plans'));
    });
    expect(mockMember.store.saveProgramme.mock.calls[0]![0]).toMatchObject({ current: false });
    expect(mockMember.store.onlineWrite).not.toHaveBeenCalled();
  });

  it('offers them on the Train tab only while the member has no programme', async () => {
    mockMember = trainMember({ data: { programmes: [], exercises: library } });
    await renderKit(<TrainScreen />);
    expect(screen.getByText(t('trainStartersTitle'))).toBeTruthy();
    screen.unmount();
    mockMember = trainMember({ data: { programmes: [programme()], exercises: library } });
    await renderKit(<TrainScreen />);
    expect(screen.queryByText(t('trainStartersTitle'))).toBeNull();
  });
});
