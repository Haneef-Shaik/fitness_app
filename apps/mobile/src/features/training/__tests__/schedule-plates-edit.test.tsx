/** C-08 schedule (AC38), E-12 plates, F-04 edit a set (SC-2). */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { formatDate, t } from '@/lib/i18n';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { ScheduleScreen } from '../schedule/ScheduleScreen';
import { PlatesScreen } from '../PlatesScreen';
import { EditSetScreen } from '../EditSetScreen';
import {
  exercise,
  LOADED_AT,
  occurrence,
  programme,
  session,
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
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-00000000900d' }));
const mockBack = jest.fn();
const mockPush = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: mockBack, push: mockPush, replace: jest.fn(), canGoBack: () => true }),
  useLocalSearchParams: () => mockParams,
}));
const mockSchedule = jest.fn(async (..._a: unknown[]) => {});
const mockMove = jest.fn(async (..._a: unknown[]) => {});
jest.mock('@/data/api', () => ({
  scheduleProgramme: (...a: unknown[]) => mockSchedule(...a),
  rescheduleOccurrence: (...a: unknown[]) => mockMove(...a),
}));
let mockMember: TrainMember = trainMember();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

const P = programme();
const SID = '00000000-0000-4000-8000-0000000000e1';
const ocs = () => [
  occurrence('2026-12-03', { status: 'completed', sessionId: SID }),
  occurrence('2026-12-04'),
  occurrence('2026-12-05'),
  occurrence('2026-12-08'),
  occurrence('2026-12-02', { status: 'cancelled' }),
  occurrence('2026-11-20'),
];
const late = session('2026-12-04', [[8, 60]], { id: SID, occurrenceId: null });

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(new Date('2026-12-05T06:00:00Z'));
  [mockBack, mockPush, mockSchedule, mockMove].forEach((m) => m.mockClear());
  mockParams = {};
  mockMember = trainMember({ data: { programmes: [P], occurrences: ocs(), sessions: [late] } });
});
afterEach(() => jest.useRealTimers());

/** Opens the calendar for one plan that has an exercise and none of its days on the calendar. */
const planned = (over: Parameters<typeof trainMember>[0] = {}) => {
  const day = P.days[0]!;
  const rx = {
    id: '40000000-0000-4000-8000-000000000001',
    exercise: exercise(),
    sets: 3,
    repsMin: 8,
    repsMax: 12,
    loadKg: null,
    durationSeconds: null,
    distanceMetres: null,
    restSeconds: 90,
    supersetId: null,
  };
  mockParams = { programmeId: P.id };
  mockMember = trainMember({
    ...over,
    data: { programmes: [{ ...P, days: [{ ...day, exercises: [rx] }] }] },
  });
};

describe('C-08 Schedule', () => {
  it('shows what is coming up, then the past week with what became of it, never cancelled days or older ones', async () => {
    await renderKit(<ScheduleScreen />);
    expect(screen.getByText('This week')).toBeOnTheScreen();
    expect(screen.getByText('Today')).toBeOnTheScreen();
    expect(screen.getByText('Next week')).toBeOnTheScreen();
    expect(screen.getByText('Tue 8 Dec')).toBeOnTheScreen();
    expect(screen.getByText('Last 7 days')).toBeOnTheScreen();
    expect(screen.getByText('Completed late')).toBeOnTheScreen();
    expect(screen.getAllByText('Missed').length).toBe(1);
    expect(screen.queryByText(/ 2 Dec/)).toBeNull();
    expect(screen.queryByText(/20 Nov/)).toBeNull();
  });
  it('says what a planned day trains, with the plan’s name for it beside the date', async () => {
    planned();
    const [programme] = mockMember.data.programmes;
    mockParams = {};
    mockMember = trainMember({
      data: { programmes: [programme!], occurrences: [occurrence('2026-12-08')] },
    });
    await renderKit(<ScheduleScreen />);
    expect(screen.getByText('Chest and arms')).toBeOnTheScreen();
    expect(screen.getByText('Tue 8 Dec · Push day')).toBeOnTheScreen();
    expect(screen.getByLabelText('Chest and arms · Tuesday, 8 December: Move')).toBeOnTheScreen();
  });
  it('starts a planned or missed day through the Counts toward step, never straight away', async () => {
    await renderKit(<ScheduleScreen />);
    // Today and the missed one; the one on 8 December cannot be started early.
    expect(screen.getAllByText('Start')).toHaveLength(2);
    fireEvent.press(screen.getAllByText('Start')[0]!);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/workout-start',
      params: { occurrenceId: expect.any(String) },
    });
    expect(mockMember.store.startWorkout).not.toHaveBeenCalled();
  });
  it('warns when two sessions fall on one date', async () => {
    mockMember = trainMember({
      data: { programmes: [P], occurrences: [occurrence('2026-12-08'), occurrence('2026-12-08')] },
    });
    await renderKit(<ScheduleScreen />);
    expect(screen.getAllByText('Two workouts on this day')).toHaveLength(2);
  });
  it('with no plan, says the calendar is empty and opens the plans', async () => {
    mockMember = trainMember();
    await renderKit(<ScheduleScreen />);
    expect(screen.getByText('Nothing on your calendar')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('See plans'));
    expect(mockPush).toHaveBeenCalledWith('/programmes');
  });
  /** Opens the calendar field and picks 7 December 2026. */
  const pickMonday = () => {
    fireEvent.press(screen.getByLabelText(/^Start on, /));
    fireEvent.press(screen.getByLabelText(formatDate('2026-12-07', 'long')));
  };
  it('puts a plan on the calendar from a chosen day through the server, then refreshes', async () => {
    planned();
    await renderKit(<ScheduleScreen />);
    pickMonday();
    await act(async () => {
      fireEvent.press(screen.getByText('Add to calendar'));
    });
    expect(mockSchedule).toHaveBeenCalledWith(P.id, P.version, '2026-12-07', 'Asia/Kolkata');
    expect(mockMember.store.onlineWrite).toHaveBeenCalled();
  });
  it('sends a queued plan edit first and schedules the version the member now has', async () => {
    const calls: string[] = [];
    planned();
    await renderKit(<ScheduleScreen />);
    mockMember.store.sync.mockImplementation(async () => {
      calls.push('sync');
    });
    mockSchedule.mockImplementation(async () => {
      calls.push('schedule');
    });
    mockMember.store.getSnapshot.mockReturnValue({
      data: { programmes: [{ ...P, version: P.version + 1 }] },
    } as never);
    pickMonday();
    await act(async () => {
      fireEvent.press(screen.getByText('Add to calendar'));
    });
    expect(calls).toEqual(['sync', 'schedule']);
    expect(mockSchedule).toHaveBeenCalledWith(P.id, P.version + 1, '2026-12-07', 'Asia/Kolkata');
  });
  it('needs a connection to change the calendar, and says so', async () => {
    planned({ offline: true, lastLoadedAt: LOADED_AT });
    await renderKit(<ScheduleScreen />);
    expect(
      screen.getByText(
        'Changing the calendar needs a connection. Your plan is saved on this device.',
      ),
    ).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Add to calendar'));
    expect(mockSchedule).not.toHaveBeenCalled();
  });
  it('keeps the date and shows a reference when it fails, and retries', async () => {
    planned();
    mockSchedule.mockRejectedValueOnce(new Error('x'));
    await renderKit(<ScheduleScreen />);
    pickMonday();
    await act(async () => {
      fireEvent.press(screen.getByText('Add to calendar'));
    });
    expect(screen.getByText(/Support reference: FL-/)).toBeOnTheScreen();
    expect(
      screen.getByLabelText(`Start on, ${formatDate('2026-12-07', 'long')}`),
    ).toBeOnTheScreen();
    await act(async () => {
      fireEvent.press(screen.getByText('Try again'));
    });
    expect(mockSchedule).toHaveBeenCalledTimes(2);
  });
  it('moves one planned workout to a chosen day, sending the queue first and its revision', async () => {
    const rows = ocs();
    mockMember = trainMember({ data: { programmes: [P], occurrences: rows, sessions: [late] } });
    await renderKit(<ScheduleScreen />);
    // Missed (4 Dec), today (5 Dec) and 8 Dec can move; the completed 3 Dec cannot.
    expect(screen.getAllByText('Move')).toHaveLength(3);
    fireEvent.press(screen.getAllByText('Move')[0]!);
    expect(screen.queryByText('Saturday, 5 December')).toBeNull();
    await act(async () => {
      fireEvent.press(screen.getByText('Monday, 7 December'));
    });
    expect(mockMove).toHaveBeenCalledWith(rows[2]!.id, 1, '2026-12-07');
    expect(mockMember.store.sync).toHaveBeenCalled();
    expect(screen.queryByText('Monday, 7 December')).toBeNull();
  });
  it('sends what is waiting before the move, and says so when the move is refused', async () => {
    const calls: string[] = [];
    mockMember = trainMember({ data: { programmes: [P], occurrences: ocs(), sessions: [late] } });
    mockMember.store.sync.mockImplementation(async () => {
      calls.push('sync');
    });
    mockMove.mockImplementationOnce(async () => {
      calls.push('move');
      throw Object.assign(new Error('changed'), { code: '40001' });
    });
    await renderKit(<ScheduleScreen />);
    fireEvent.press(screen.getAllByText('Move')[0]!);
    await act(async () => {
      fireEvent.press(screen.getByText('Monday, 7 December'));
    });
    expect(calls).toEqual(['sync', 'move']);
    expect(screen.getByTestId('action-failure')).toBeOnTheScreen();
  });
  it('says where a moved workout came from', async () => {
    mockMember = trainMember({
      data: {
        programmes: [P],
        occurrences: [occurrence('2026-12-09', { originalDate: '2026-12-07' })],
      },
    });
    await renderKit(<ScheduleScreen />);
    expect(screen.getByText('Moved from Monday, 7 December')).toBeOnTheScreen();
  });
  it('cannot move a workout offline', async () => {
    mockMember = trainMember({
      offline: true,
      lastLoadedAt: LOADED_AT,
      data: { programmes: [P], occurrences: ocs(), sessions: [late] },
    });
    await renderKit(<ScheduleScreen />);
    fireEvent.press(screen.getAllByText('Move')[0]!);
    expect(screen.queryByText('Monday, 7 December')).toBeNull();
    expect(mockMove).not.toHaveBeenCalled();
  });
});

describe('E-12 Plate calculator', () => {
  it('works out the plates for each side, and shows what cannot be loaded instead of rounding', async () => {
    await renderKit(<PlatesScreen />);
    fireEvent.changeText(screen.getByLabelText('Weight you want to lift (kg)'), '100');
    expect(screen.getByText('25 + 15 kg')).toBeOnTheScreen();
    fireEvent.changeText(screen.getByLabelText('Weight you want to lift (kg)'), '101');
    expect(screen.getByText(/Short by 1 kg/)).toBeOnTheScreen();
  });
  it('says so when the target is below the bar', async () => {
    await renderKit(<PlatesScreen />);
    fireEvent.changeText(screen.getByLabelText('Weight you want to lift (kg)'), '10');
    expect(screen.getByText('The target is lighter than the bar.')).toBeOnTheScreen();
  });
  it('uses only the plates the member has, and keeps that choice', async () => {
    await renderKit(<PlatesScreen />);
    fireEvent.changeText(screen.getByLabelText('Weight you want to lift (kg)'), '100');
    fireEvent.press(screen.getByLabelText('25'));
    expect(screen.getByText('20 + 20 kg')).toBeOnTheScreen();
    await act(async () => {
      fireEvent.press(screen.getByText('Save these plates'));
    });
    expect(mockMember.store.saveDraft).toHaveBeenCalledWith(
      'plates-preset:kg',
      expect.not.arrayContaining([25]),
    );
  });
  it('does not carry plates saved in kilograms over to a member who now loads pounds', async () => {
    mockMember = {
      ...trainMember(),
      drafts: { 'plates-preset:kg': [25, 20] },
      profile: { ...trainMember().profile, weightUnit: 'lb' },
    } as unknown as TrainMember;
    await renderKit(<PlatesScreen />);
    fireEvent.changeText(screen.getByLabelText('Weight you want to lift (lb)'), '225');
    expect(screen.getByText('45 + 45 lb')).toBeOnTheScreen();
  });
  it('works in pounds for a member who uses them', async () => {
    mockMember = {
      ...trainMember(),
      profile: { ...trainMember().profile, weightUnit: 'lb' },
    } as unknown as TrainMember;
    await renderKit(<PlatesScreen />);
    fireEvent.changeText(screen.getByLabelText('Weight you want to lift (lb)'), '225');
    expect(screen.getByText('45 + 45 lb')).toBeOnTheScreen();
  });
});

describe('F-04 Edit a set', () => {
  const done = session('2026-12-01', [[8, 60]], { name: 'Chest day' });
  beforeEach(() => {
    mockParams = { sessionId: done.id, setId: done.sets[0]!.id };
    mockMember = trainMember({ data: { sessions: [done] } });
  });
  it('asks for the weight before the reps, as the logger does', async () => {
    await renderKit(<EditSetScreen />);
    const order = screen
      .getAllByText(/^(Weight \(kg\)|Reps)$/)
      .map((n) => String(n.props.children));
    expect(order).toEqual(['Weight (kg)', 'Reps']);
  });
  it('shows the set in the member’s unit and saves the change in kilograms, keeping the original time', async () => {
    await renderKit(<EditSetScreen />);
    expect(screen.getByDisplayValue('60')).toBeOnTheScreen();
    fireEvent.changeText(screen.getByLabelText('Reps'), '10');
    await act(async () => {
      fireEvent.press(screen.getByText('Save'));
    });
    expect(mockMember.store.editSet).toHaveBeenCalledWith(
      done.id,
      expect.objectContaining({
        id: done.sets[0]!.id,
        reps: 10,
        loadKg: 60,
        performedAt: done.sets[0]!.performedAt,
      }),
    );
    expect(mockBack).toHaveBeenCalled();
  });
  it('converts pounds on the way in and out', async () => {
    mockMember = {
      ...trainMember({ data: { sessions: [done] } }),
      profile: { ...trainMember().profile, weightUnit: 'lb' },
    } as unknown as TrainMember;
    await renderKit(<EditSetScreen />);
    fireEvent.changeText(screen.getByLabelText('Weight (lb)'), '135');
    await act(async () => {
      fireEvent.press(screen.getByText('Save'));
    });
    const saved = mockMember.store.editSet.mock.calls[0]![1] as { loadKg: number };
    expect(saved.loadKg).toBeCloseTo(61.234, 2);
  });
  it('keeps the stored kilograms when only a note changes for a member who uses pounds', async () => {
    const stored = 61.2;
    const odd = {
      ...done,
      sets: done.sets.map((x, i) => (i === 0 ? { ...x, loadKg: stored } : x)),
    };
    mockMember = {
      ...trainMember({ data: { sessions: [odd] } }),
      profile: { ...trainMember().profile, weightUnit: 'lb' },
    } as unknown as TrainMember;
    await renderKit(<EditSetScreen />);
    fireEvent.changeText(screen.getByLabelText('Notes'), 'felt heavy');
    await act(async () => {
      fireEvent.press(screen.getByText('Save'));
    });
    const saved = mockMember.store.editSet.mock.calls[0]![1] as { loadKg: number; notes: string };
    expect(saved.loadKg).toBe(stored);
    expect(saved.notes).toBe('felt heavy');
  });
  it('refuses a set the exercise cannot have, and says what is allowed', async () => {
    await renderKit(<EditSetScreen />);
    fireEvent.changeText(screen.getByLabelText('Reps'), '0');
    fireEvent.press(screen.getByText('Save'));
    expect(screen.getByText(t('loggerCheckReps'))).toBeOnTheScreen();
    expect(mockMember.store.editSet).not.toHaveBeenCalled();
    // It names the field and goes once the field is touched.
    fireEvent.changeText(screen.getByLabelText('Reps'), '8');
    expect(screen.queryByText(t('loggerCheckReps'))).toBeNull();
    fireEvent.changeText(screen.getByLabelText('Weight (kg)'), '');
    fireEvent.press(screen.getByText('Save'));
    expect(screen.getByText('Enter the weight first')).toBeOnTheScreen();
  });
  it('asks a hold for its time only, never for a weight', async () => {
    const plank = session('2026-12-01', [[1, null]], {
      exercise: exercise({ name: 'Plank', type: 'timed', loadBasis: 'none' }),
    });
    const held = {
      ...plank,
      sets: plank.sets.map((x) => ({ ...x, reps: null, durationSeconds: 40 })),
    };
    mockParams = { sessionId: held.id, setId: held.sets[0]!.id };
    mockMember = trainMember({ data: { sessions: [held] } });
    await renderKit(<EditSetScreen />);
    expect(screen.getByDisplayValue('40')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Weight (kg)')).toBeNull();
    expect(screen.queryByLabelText('Reps')).toBeNull();
  });
  it('deletes a set, and offers Undo', async () => {
    await renderKit(<EditSetScreen />);
    await act(async () => {
      fireEvent.press(screen.getByText('Remove this set'));
    });
    expect(mockMember.store.deleteSet).toHaveBeenCalledWith(done.id, done.sets[0]!.id);
    expect(screen.getByText('Undo')).toBeOnTheScreen();
    await act(async () => {
      fireEvent.press(screen.getByText('Undo'));
    });
    expect(mockMember.store.deleteSet).toHaveBeenLastCalledWith(done.id, done.sets[0]!.id, true);
  });
  it('shows a failed save with a reference and keeps the typed values', async () => {
    mockMember.store.editSet.mockRejectedValueOnce(new Error('x'));
    await renderKit(<EditSetScreen />);
    fireEvent.changeText(screen.getByLabelText('Reps'), '9');
    await act(async () => {
      fireEvent.press(screen.getByText('Save'));
    });
    expect(screen.getByText(/Support reference: FL-/)).toBeOnTheScreen();
    expect(screen.getByDisplayValue('9')).toBeOnTheScreen();
  });
  it('is not available for a set that is not in the account', async () => {
    mockParams = { sessionId: 'nope', setId: 'nope' };
    await renderKit(<EditSetScreen />);
    expect(screen.getByText('This is not available')).toBeOnTheScreen();
  });
});
