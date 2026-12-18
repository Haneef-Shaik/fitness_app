/** AP-1: manage a programme and its plan days: rename, duplicate, archive, restore, delete, each confirmed first (PRD 4.3, 6.2). */
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { ProgrammeDetailScreen } from '@/features/training/programmes/ProgrammeDetailScreen';
import { ProgrammesScreen } from '@/features/training/programmes/ProgrammesScreen';
import {
  exercise,
  programme,
  trainMember,
  type TrainMember,
} from '@/features/training/__tests__/train-fixtures';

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
  randomUUID: () => `00000000-0000-4000-8000-0000000300${String(++mockUuid).padStart(2, '0')}`,
}));
const mockReplace = jest.fn();
const mockPush = jest.fn();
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
const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({ requireBackend: () => ({ rpc: mockRpc }) }));
let mockMember: TrainMember = trainMember();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

const PLAN = '30000000-0000-4000-8000-000000000001';
const PUSH = '30000000-0000-4000-8000-000000000011';
const PULL = '30000000-0000-4000-8000-000000000012';
const bench = exercise();
const rx = {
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
};
const plan = (over = {}) =>
  programme({
    version: 5,
    days: [
      { id: PUSH, name: 'Push day', notes: '', weekdays: [1], exercises: [rx] },
      { id: PULL, name: 'Pull day', notes: '', weekdays: [3], exercises: [] },
    ],
    ...over,
  });
const sentKinds = () => mockRpc.mock.calls.map(([, args]) => args.p_operation.kind);

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(new Date('2026-12-05T06:00:00Z'));
  mockReplace.mockClear();
  mockPush.mockClear();
  mockRpc.mockReset().mockResolvedValue({ data: {}, error: null });
  mockParams = { id: PLAN };
  mockUuid = 0;
  mockMember = trainMember({ data: { programmes: [plan()] } });
});
afterEach(() => jest.useRealTimers());

const openManage = async () => {
  await renderKit(<ProgrammeDetailScreen />);
  fireEvent.press(screen.getByText('Manage'));
};
const press = async (label: string | RegExp) => {
  await act(async () => {
    fireEvent.press(screen.getByText(label));
  });
};

describe('programme manage sheet', () => {
  it('offers rename, copy, archive and delete for a live programme, delete last', async () => {
    await openManage();
    const sheet = within(screen.getByTestId('sheet'));
    expect(sheet.getByText('Manage Push pull legs')).toBeOnTheScreen();
    for (const label of ['Rename', 'Make a copy', 'Archive', 'Delete'])
      expect(sheet.getByText(label)).toBeOnTheScreen();
    expect(sheet.queryByText('Restore')).toBeNull();
  });
  it('renames: saves the programme with the new name only, and nothing else changes', async () => {
    await openManage();
    await press('Rename');
    fireEvent.changeText(screen.getByLabelText('Name'), '  Upper lower  ');
    await press('Save name');
    expect(mockMember.store.saveProgramme).toHaveBeenCalledTimes(1);
    expect(mockMember.store.saveProgramme).toHaveBeenCalledWith({ ...plan(), name: 'Upper lower' });
  });
  it('accepts a name of exactly 100 characters and refuses 101, sending nothing for it', async () => {
    await openManage();
    await press('Rename');
    fireEvent.changeText(screen.getByLabelText('Name'), 'x'.repeat(101));
    await press('Save name');
    expect(screen.getByText('Enter a name of 1 to 100 characters.')).toBeOnTheScreen();
    expect(mockMember.store.saveProgramme).not.toHaveBeenCalled();
    fireEvent.changeText(screen.getByLabelText('Name'), 'x'.repeat(100));
    await press('Save name');
    expect(mockMember.store.saveProgramme).toHaveBeenCalledWith({
      ...plan(),
      name: 'x'.repeat(100),
    });
    expect(mockMember.store.sync).toHaveBeenCalled();
  });
  it('refuses an empty name and keeps the sheet open without saving', async () => {
    await openManage();
    await press('Rename');
    fireEvent.changeText(screen.getByLabelText('Name'), '   ');
    await press('Save name');
    expect(screen.getByText('Enter a name of 1 to 100 characters.')).toBeOnTheScreen();
    expect(mockMember.store.saveProgramme).not.toHaveBeenCalled();
  });
  it('makes a copy: a new programme named "(copy)", not current, with fresh ids, then opens it', async () => {
    await openManage();
    await press('Make a copy');
    const [copy] = mockMember.store.saveProgramme.mock.calls[0] as [ReturnType<typeof plan>];
    expect(copy.name).toBe('Push pull legs (copy)');
    expect(copy).toMatchObject({ current: false, archived: false, version: 1 });
    expect(copy.id).not.toBe(PLAN);
    expect(copy.days.map((d) => d.id)).not.toContain(PUSH);
    expect(copy.days[0]!.exercises[0]!.id).not.toBe(rx.id);
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/programme/[id]',
      params: { id: copy.id },
    });
  });
  it('archives only after confirming, and says what happens to future planned days', async () => {
    await openManage();
    await press('Archive');
    expect(mockMember.store.archiveProgramme).not.toHaveBeenCalled();
    expect(screen.getByText(/Future planned days are cancelled/)).toBeOnTheScreen();
    await press('Confirm');
    expect(mockMember.store.archiveProgramme).toHaveBeenCalledWith(PLAN);
  });
});

describe('programme delete', () => {
  it('asks first, naming what is lost, and sends nothing until Delete is confirmed; Cancel sends nothing', async () => {
    await openManage();
    await press('Delete');
    expect(screen.getByText('Delete this programme?')).toBeOnTheScreen();
    expect(screen.getByText(/never started a workout from it/)).toBeOnTheScreen();
    expect(mockRpc).not.toHaveBeenCalled();
    await press('Cancel');
    expect(mockRpc).not.toHaveBeenCalled();
    expect(screen.queryByText('Delete this programme?')).toBeNull();
  });
  it('confirms: sends exactly one programme.delete at the version seen, goes through onlineDelete (which reloads the cache) and leaves for the list', async () => {
    await openManage();
    await press('Delete');
    await act(async () => {
      fireEvent.press(within(screen.getByTestId('dialog')).getByText('Delete'));
    });
    expect(sentKinds()).toEqual(['programme.delete']);
    expect(mockRpc.mock.calls[0]![1].p_operation).toMatchObject({
      entityId: PLAN,
      baseRevision: 5,
      payload: {},
    });
    expect(mockMember.store.onlineDelete).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith('/programmes');
  });
  it('says the programme is in use when the server refuses, and offers to archive instead', async () => {
    mockRpc.mockResolvedValueOnce({ data: null, error: { code: '23503', message: 'used' } });
    await openManage();
    await press('Delete');
    await act(async () => {
      fireEvent.press(within(screen.getByTestId('dialog')).getByText('Delete'));
    });
    expect(screen.getByText(/You have workouts started from this programme/)).toBeOnTheScreen();
    expect(mockReplace).not.toHaveBeenCalled();
    await press('Archive instead');
    expect(mockMember.store.archiveProgramme).toHaveBeenCalledWith(PLAN);
  });
  it('keeps the programme and offers Try again with a support reference when the delete fails otherwise', async () => {
    mockRpc.mockRejectedValueOnce(new Error('network'));
    await openManage();
    await press('Delete');
    await act(async () => {
      fireEvent.press(within(screen.getByTestId('dialog')).getByText('Delete'));
    });
    expect(screen.getByText(/Support reference: FL-/)).toBeOnTheScreen();
    expect(mockReplace).not.toHaveBeenCalled();
    await press('Try again');
    expect(sentKinds()).toEqual(['programme.delete', 'programme.delete']);
    // A retry replays the same operation id, so the server never deletes twice.
    expect(mockRpc.mock.calls[0]![1].p_operation.id).toBe(mockRpc.mock.calls[1]![1].p_operation.id);
  });
});

describe('an archived programme', () => {
  beforeEach(() => {
    mockMember = trainMember({ data: { programmes: [plan({ archived: true, current: false })] } });
  });
  it('is found in the list and restored after confirming, through the restore command, not as current', async () => {
    await renderKit(<ProgrammesScreen />);
    expect(screen.getByText('Archived')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Push pull legs'));
    expect(mockMember.store.restoreProgramme).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.press(screen.getAllByText('Restore').at(-1)!);
    });
    expect(mockMember.store.restoreProgramme).toHaveBeenCalledWith(PLAN);
    expect(mockMember.store.saveProgramme).not.toHaveBeenCalled();
  });
  it('shows no plan-day controls on an archived programme (the store would refuse them)', async () => {
    await renderKit(<ProgrammeDetailScreen />);
    expect(screen.queryByLabelText(/^Manage day /)).toBeNull();
  });
  it('a delete refused as in use offers no Archive instead, because it is already archived', async () => {
    mockRpc.mockResolvedValueOnce({ data: null, error: { code: '23503', message: 'used' } });
    await openManage();
    await press('Delete');
    await act(async () => {
      fireEvent.press(within(screen.getByTestId('dialog')).getByText('Delete'));
    });
    expect(screen.getByText(/workouts started from this programme/)).toBeOnTheScreen();
    expect(screen.queryByText('Archive instead')).toBeNull();
  });
  it('offers Restore and Delete, not Archive or Rename, from its detail screen and restores after confirming', async () => {
    await openManage();
    const sheet = within(screen.getByTestId('sheet'));
    expect(sheet.queryByText('Archive')).toBeNull();
    expect(sheet.queryByText('Rename')).toBeNull();
    expect(sheet.getByText('Delete')).toBeOnTheScreen();
    await press('Restore');
    expect(mockMember.store.restoreProgramme).not.toHaveBeenCalled();
    await press('Confirm');
    expect(mockMember.store.restoreProgramme).toHaveBeenCalledWith(PLAN);
  });
});

describe('plan days', () => {
  const openDay = async (name: string) => {
    await renderKit(<ProgrammeDetailScreen />);
    fireEvent.press(screen.getByLabelText(`Manage day ${name}`));
  };
  it('renames one day, leaving the others and the exercises as they were', async () => {
    await openDay('Pull day');
    await press('Rename');
    fireEvent.changeText(screen.getByLabelText('Name'), 'Back day');
    await press('Save name');
    const [saved] = mockMember.store.saveProgramme.mock.calls[0] as [ReturnType<typeof plan>];
    expect(saved.days.map((d) => d.name)).toEqual(['Push day', 'Back day']);
    expect(saved.days[0]!.exercises).toEqual([rx]);
  });
  it('makes a copy of a day right after it, named "(copy)", with fresh ids and no weekdays', async () => {
    await openDay('Push day');
    await press('Make a copy');
    const [saved] = mockMember.store.saveProgramme.mock.calls[0] as [ReturnType<typeof plan>];
    expect(saved.days.map((d) => d.name)).toEqual(['Push day', 'Push day (copy)', 'Pull day']);
    expect(saved.days[1]).toMatchObject({ weekdays: [] });
    expect(saved.days[1]!.id).not.toBe(PUSH);
    expect(saved.days[1]!.exercises[0]!.id).not.toBe(rx.id);
  });
  it('archives a day only after confirming: future planned days cancelled, it can be restored', async () => {
    await openDay('Push day');
    await press('Archive');
    expect(screen.getByText('Archive this day?')).toBeOnTheScreen();
    expect(screen.getByText(/Future planned days of Push day are cancelled/)).toBeOnTheScreen();
    expect(mockMember.store.archiveDay).not.toHaveBeenCalled();
    await press('Confirm');
    expect(mockMember.store.archiveDay).toHaveBeenCalledWith(PLAN, PUSH);
  });
  it('deletes a day only after confirming, by saving the programme without it', async () => {
    await openDay('Pull day');
    await press('Delete');
    expect(screen.getByText('Delete this day?')).toBeOnTheScreen();
    expect(mockMember.store.saveProgramme).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.press(within(screen.getByTestId('dialog')).getByText('Delete'));
    });
    const [saved] = mockMember.store.saveProgramme.mock.calls[0] as [ReturnType<typeof plan>];
    expect(saved.days.map((d) => d.id)).toEqual([PUSH]);
    expect(mockRpc).not.toHaveBeenCalled();
  });
  it('lists an archived day apart, not startable, and restores it after confirming', async () => {
    mockMember = trainMember({
      data: {
        programmes: [
          plan({
            days: [
              { id: PUSH, name: 'Push day', notes: '', weekdays: [1], exercises: [rx] },
              {
                id: PULL,
                name: 'Pull day',
                notes: '',
                weekdays: [3],
                exercises: [rx],
                archived: true,
              },
            ],
          }),
        ],
      },
    });
    await renderKit(<ProgrammeDetailScreen />);
    expect(screen.getByText('Archived days')).toBeOnTheScreen();
    expect(screen.queryByText('Start Pull day')).toBeNull();
    expect(screen.getByText('Start Push day')).toBeOnTheScreen();
    fireEvent.press(screen.getByLabelText('Manage day Pull day'));
    const sheet = within(screen.getByTestId('sheet'));
    expect(sheet.queryByText('Archive')).toBeNull();
    expect(sheet.queryByText('Rename')).toBeNull();
    await press('Restore');
    expect(mockMember.store.restoreDay).not.toHaveBeenCalled();
    await press('Confirm');
    expect(mockMember.store.restoreDay).toHaveBeenCalledWith(PLAN, PULL);
  });
});
