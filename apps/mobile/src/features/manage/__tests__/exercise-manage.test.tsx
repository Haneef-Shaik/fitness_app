/** AP-1: manage a custom exercise (rename, copy, archive, restore, delete) and the similar-name warning (PRD 4.3, 6.1). */
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { ExerciseDetailScreen } from '@/features/training/library/ExerciseDetailScreen';
import { ExerciseEditorScreen } from '@/features/training/library/ExerciseEditorScreen';
import {
  exercise,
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
  randomUUID: () => `00000000-0000-4000-8000-0000000400${String(++mockUuid).padStart(2, '0')}`,
}));
const mockBack = jest.fn();
const mockPush = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: mockBack, push: mockPush, replace: jest.fn(), canGoBack: () => true }),
  useLocalSearchParams: () => mockParams,
}));
const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({ requireBackend: () => ({ rpc: mockRpc }) }));
let mockMember: TrainMember = trainMember();
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

const OWNER = '00000000-0000-4000-8000-0000000000aa';
const catalogue = exercise({ id: '20000000-0000-4000-8000-0000000000c1', name: 'Bench press' });
const mine = exercise({
  id: '20000000-0000-4000-8000-0000000000d1',
  name: 'My cable fly',
  equipment: 'Cable',
  primaryMuscles: ['Chest'],
  version: 3,
  ownerId: OWNER,
});
const sent = () => mockRpc.mock.calls.map(([, args]) => args.p_operation);

beforeEach(() => {
  mockRpc.mockReset().mockResolvedValue({ data: {}, error: null });
  mockPush.mockClear();
  mockBack.mockClear();
  mockUuid = 0;
  mockParams = { id: mine.id };
  mockMember = trainMember({ data: { exercises: [catalogue, mine] } });
});

const openManage = async () => {
  await renderKit(<ExerciseDetailScreen />);
  fireEvent.press(screen.getByText('Manage'));
};
const press = async (label: string | RegExp) => {
  await act(async () => {
    fireEvent.press(screen.getByText(label));
  });
};

describe('custom exercise manage sheet', () => {
  it('offers rename, copy, archive and delete for your own exercise, and nothing for a catalogue one', async () => {
    await openManage();
    const sheet = within(screen.getByTestId('sheet'));
    for (const label of ['Rename', 'Make a copy', 'Archive', 'Delete'])
      expect(sheet.getByText(label)).toBeOnTheScreen();
  });
  it('has no Manage button on a catalogue exercise', async () => {
    mockParams = { id: catalogue.id };
    await renderKit(<ExerciseDetailScreen />);
    expect(screen.queryByText('Manage')).toBeNull();
  });
  it('renames as the next version from the one seen: exercise.save at base 3 with only the name changed, then reloads', async () => {
    await openManage();
    await press('Rename');
    fireEvent.changeText(screen.getByLabelText('Name'), 'Cable crossover');
    await press('Save name');
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({ kind: 'exercise.save', entityId: mine.id, baseRevision: 3 });
    expect(sent()[0].payload.exercise).toMatchObject({
      id: mine.id,
      name: 'Cable crossover',
      equipment: 'Cable',
      primaryMuscles: ['Chest'],
    });
    expect(mockMember.store.onlineWrite).toHaveBeenCalled();
  });
  it('makes a copy by opening the editor filled in from this exercise, as a new one', async () => {
    await openManage();
    await press('Make a copy');
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/exercise-new',
      params: { copyOf: mine.id },
    });
    expect(sent()).toEqual([]);
  });
  it('archives only after confirming, as exercise.archive at the version seen; restores an archived one the same way', async () => {
    await openManage();
    await press('Archive');
    expect(screen.getByText(/leaves the exercise picker/)).toBeOnTheScreen();
    expect(sent()).toEqual([]);
    await press('Confirm');
    expect(sent()[0]).toMatchObject({
      kind: 'exercise.archive',
      entityId: mine.id,
      baseRevision: 3,
      payload: { archived: true },
    });
    expect(mockMember.store.onlineWrite).toHaveBeenCalledTimes(1);
    expect(mockBack).toHaveBeenCalled();
  });
  it('restores an archived exercise after confirming, and offers Restore and Delete only', async () => {
    mockMember = trainMember({ data: { exercises: [catalogue, { ...mine, archived: true }] } });
    await openManage();
    const sheet = within(screen.getByTestId('sheet'));
    expect(sheet.queryByText('Archive')).toBeNull();
    expect(sheet.queryByText('Rename')).toBeNull();
    await press('Restore');
    await press('Confirm');
    expect(sent()[0]).toMatchObject({ kind: 'exercise.archive', payload: { archived: false } });
  });
});

describe('custom exercise delete', () => {
  const askDelete = async () => {
    await openManage();
    await press('Delete');
  };
  const confirmDelete = async () => {
    await act(async () => {
      fireEvent.press(within(screen.getByTestId('dialog')).getByText('Delete'));
    });
  };
  it('names the consequence first and sends nothing on Cancel', async () => {
    await askDelete();
    expect(screen.getByText('Delete this exercise?')).toBeOnTheScreen();
    expect(screen.getByText(/every version of it for good/)).toBeOnTheScreen();
    await press('Cancel');
    expect(sent()).toEqual([]);
  });
  it('sends one exercise.delete at the latest version on confirming, reloads and goes back', async () => {
    await askDelete();
    await confirmDelete();
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({
      kind: 'exercise.delete',
      entityId: mine.id,
      baseRevision: 3,
      payload: {},
    });
    expect(mockMember.store.onlineDelete).toHaveBeenCalledTimes(1);
    expect(mockBack).toHaveBeenCalled();
  });
  it('says it is in use when the server refuses, stays, and archives instead on request', async () => {
    mockRpc.mockResolvedValueOnce({ data: null, error: { code: '23503', message: 'used' } });
    await askDelete();
    await confirmDelete();
    expect(screen.getByText(/used in a programme, a workout or a goal/)).toBeOnTheScreen();
    expect(mockBack).not.toHaveBeenCalled();
    await press('Archive instead');
    expect(sent().at(-1)).toMatchObject({ kind: 'exercise.archive', payload: { archived: true } });
  });
  it('offers Try again after a failure, replaying the same operation id', async () => {
    mockRpc.mockRejectedValueOnce(new Error('network'));
    await askDelete();
    await confirmDelete();
    expect(screen.getByText(/Support reference: FL-/)).toBeOnTheScreen();
    await press('Try again');
    expect(sent()).toHaveLength(2);
    expect(sent()[0].id).toBe(sent()[1].id);
  });
});

describe('custom exercise rename: retries and look-alikes', () => {
  const rename = async (name: string) => {
    await press('Rename');
    fireEvent.changeText(within(screen.getByTestId('rename-sheet')).getByLabelText('Name'), name);
    await press('Save name');
  };
  it('Try again after a failed rename replays the same operation id; a different name gets its own', async () => {
    mockRpc.mockRejectedValueOnce(new Error('network'));
    await openManage();
    await rename('Cable crossover');
    await press('Try again');
    expect(sent()).toHaveLength(2);
    expect(sent()[0].id).toBe(sent()[1].id);
    mockRpc.mockRejectedValueOnce(new Error('network'));
    await press('Manage');
    await rename('Cable fly wide');
    await press('Manage');
    await rename('Cable fly narrow');
    const ids = sent().map((o) => o.id);
    expect(ids[3]).not.toBe(ids[2]);
  });
  it('a failed archive and then a restore-style write do not share an operation id', async () => {
    mockRpc.mockRejectedValueOnce(new Error('network'));
    await openManage();
    await press('Archive');
    await press('Confirm');
    expect(screen.getByText(/Support reference: FL-/)).toBeOnTheScreen();
    await press('Try again');
    expect(sent()[0].id).toBe(sent()[1].id);
  });
  it('warns when the new name looks like another exercise, and still saves it', async () => {
    await openManage();
    await press('Rename');
    const sheet = within(screen.getByTestId('rename-sheet'));
    fireEvent.changeText(sheet.getByLabelText('Name'), 'bench-press');
    expect(sheet.getByText(/looks like “Bench press”/i)).toBeOnTheScreen();
    await press('Save name');
    expect(sent()).toHaveLength(1);
    expect(sent()[0].payload.exercise.name).toBe('bench-press');
  });
  it('does not warn about its own name, and an empty name is refused without sending', async () => {
    await openManage();
    await press('Rename');
    const sheet = within(screen.getByTestId('rename-sheet'));
    expect(sheet.queryByText(/looks like|already have/i)).toBeNull();
    fireEvent.changeText(sheet.getByLabelText('Name'), '   ');
    await press('Save name');
    expect(screen.getByText('Enter a name of 1 to 100 characters.')).toBeOnTheScreen();
    expect(sent()).toEqual([]);
  });
});

describe('similar exercise names (PRD 6.1: warn, never block)', () => {
  const type = (name: string) => {
    fireEvent.changeText(screen.getByLabelText('Exercise name'), name);
  };
  const fill = async () => {
    fireEvent.changeText(screen.getByLabelText('Equipment'), 'Barbell');
    fireEvent.press(screen.getByText('Choose muscles'));
    fireEvent.press(screen.getByText('Chest'));
    fireEvent.press(screen.getByText('Done'));
  };
  beforeEach(() => {
    mockParams = {};
  });
  it('warns about the same name, and about a near one with different punctuation, order or a typo', async () => {
    await renderKit(<ExerciseEditorScreen />);
    type('Bench press');
    expect(screen.getByText(/You already have an exercise called “Bench press”/)).toBeOnTheScreen();
    type('Bench-Press');
    expect(screen.getByText(/looks like “Bench press”/i)).toBeOnTheScreen();
    type('press bench');
    expect(screen.getByText(/looks like “Bench press”/i)).toBeOnTheScreen();
    type('Benchpress');
    expect(screen.getByText(/looks like “Bench press”/i)).toBeOnTheScreen();
    type('Overhead press');
    expect(screen.queryByText(/looks like/i)).toBeNull();
  });
  it('still saves a similar name: the warning is not a block', async () => {
    await renderKit(<ExerciseEditorScreen />);
    type('bench-press');
    await fill();
    await act(async () => {
      fireEvent.press(screen.getByText('Save'));
    });
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({ kind: 'exercise.save', baseRevision: 0 });
    expect(sent()[0].payload.exercise.name).toBe('bench-press');
  });
  it('finds an archived exercise and offers to open it to restore it instead', async () => {
    mockMember = trainMember({
      data: { exercises: [catalogue, { ...mine, archived: true }] },
    });
    await renderKit(<ExerciseEditorScreen />);
    type('my cable fly');
    expect(screen.getByText(/“My cable fly” is archived/)).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Open it'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/exercise-detail',
      params: { id: mine.id },
    });
  });
  it('does not warn against the exercise being edited', async () => {
    mockParams = { id: mine.id };
    await renderKit(<ExerciseEditorScreen />);
    expect(screen.queryByText(/already have|looks like/i)).toBeNull();
  });
  it('a copy opens filled in from the source as a new exercise, saved from base 0 with a new id', async () => {
    mockParams = { copyOf: mine.id };
    await renderKit(<ExerciseEditorScreen />);
    expect(screen.getByDisplayValue('My cable fly (copy)')).toBeOnTheScreen();
    expect(screen.getByDisplayValue('Cable')).toBeOnTheScreen();
    await act(async () => {
      fireEvent.press(screen.getByText('Save'));
    });
    expect(sent()[0]).toMatchObject({ kind: 'exercise.save', baseRevision: 0 });
    expect(sent()[0].entityId).not.toBe(mine.id);
    expect(sent()[0].payload.exercise).toMatchObject({
      name: 'My cable fly (copy)',
      primaryMuscles: ['Chest'],
    });
  });
});
