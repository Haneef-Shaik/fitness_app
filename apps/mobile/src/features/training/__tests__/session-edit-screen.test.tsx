/**
 * F-04 (AP-2, AC17) on the real member store: a workout from three days ago is edited through the screen, and its start, end and
 * duration stay as they were unless the member uses Change times. The records and totals recompute from what is left.
 */
import { Modal, Platform, StyleSheet } from 'react-native';
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { sessionSummary } from '@fitlog/domain';
import { renderKit } from '@/ui/__tests__/kit-harness';
import { selectionColor } from '@/ui/selection';
import { createTheme, momentum } from '@/theme';
import { profile as worldProfile, setInput, world } from '@/data/__tests__/outbox-world';
import { SessionEditScreen } from '../history/SessionEditScreen';
import { SessionDetailScreen } from '../history/SessionDetailScreen';
import { memberFixture } from './train-fixtures';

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
const mockReplace = jest.fn(() => mockRemove());
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({
    back: mockBack,
    push: mockPush,
    replace: mockReplace,
    canGoBack: () => true,
  }),
  useLocalSearchParams: () => mockParams,
  useNavigation: () => mockNavigation,
}));
const mockListeners: Record<string, (event: unknown) => void> = {};
const mockNavigation = {
  addListener: (name: string, listener: (event: unknown) => void) => {
    mockListeners[name] = listener;
    return () => {};
  },
  dispatch: jest.fn(),
};
/** Like the real navigator: any navigation that removes the screen first asks the beforeRemove listener; true = it was held. */
const mockBlocked: boolean[] = [];
const mockRemove = () => {
  const event = { preventDefault: jest.fn(), data: { action: 'BACK' } };
  mockListeners.beforeRemove?.(event);
  mockBlocked.push(event.preventDefault.mock.calls.length > 0);
};
let mockMember: ReturnType<typeof memberOf>;
jest.mock('@/data/MemberProvider', () => ({ useMember: () => mockMember }));

type Store = ReturnType<ReturnType<typeof world>['open']>;

/** The screens' view of a real store: data and operations are read live, so the screen sees each write. */
function memberOf(store: Store, weightUnit: 'kg' | 'lb' = 'kg') {
  const base = { ...memberFixture(), profile: { ...worldProfile, weightUnit }, store };
  // Babel's object spread would read a getter once; define them so every read sees the store as it is now.
  return Object.defineProperties(base, {
    data: { enumerable: true, get: () => store.getSnapshot().data },
    operations: { enumerable: true, get: () => store.getSnapshot().operations },
  });
}

/** Bench 100 x 5, 90 x 10 (the best e1RM, 120), 80 x 8; a 40-minute workout, edited three days later. */
async function pastWorkout(weightUnit: 'kg' | 'lb' = 'kg') {
  const w = world();
  const store = w.open();
  const { sessionId, instanceId } = await w.started(store);
  for (const [reps, loadKg] of [
    [5, 100],
    [10, 90],
    [8, 80],
  ]) {
    await store.logSet(sessionId, setInput(instanceId, { reps, loadKg }), 90, w.uuid());
    w.clock.now += 5_000;
  }
  w.clock.now += 40 * 60_000;
  await store.finishWorkout(sessionId);
  w.clock.now += 3 * 86_400_000;
  mockParams = { id: sessionId };
  mockMember = memberOf(store, weightUnit);
  const session = () => {
    const found = store.getSnapshot().data.sessions.find((s) => s.id === sessionId);
    if (!found) throw new Error('no session');
    return found;
  };
  return { w, store, sessionId, session };
}
const times = (s: ReturnType<Awaited<ReturnType<typeof pastWorkout>>['session']>) => ({
  startedAt: s.startedAt,
  endedAt: s.endedAt,
  localDate: s.localDate,
  pauses: s.pauses,
  duration: sessionSummary(s).durationSeconds,
});
const press = async (label: string) => {
  await act(async () => {
    fireEvent.press(screen.getByLabelText(label));
  });
};
const save = async () => {
  await act(async () => {
    fireEvent.press(screen.getByText('Save'));
  });
};
const kinds = (store: Store) => store.getSnapshot().operations.map((o) => o.kind);

beforeEach(() => {
  mockBack.mockClear();
  mockPush.mockClear();
  mockReplace.mockClear();
});

describe('F-04 the number boxes', () => {
  let restorePlatform: (() => void) | null = null;
  afterEach(() => restorePlatform?.());
  it('select their text on the readable highlight, not the primary colour (QA-3.rest)', async () => {
    const replaced = jest.replaceProperty(Platform, 'OS', 'android');
    restorePlatform = () => replaced.restore();
    await pastWorkout();
    await renderKit(<SessionEditScreen />);
    // the test kit renders the dark theme
    const { colors } = createTheme(momentum, 'dark', 'android');
    expect(screen.getByLabelText('Reps, set 3').props.selectionColor).toBe(
      selectionColor(colors, 'android'),
    );
    expect(screen.getByLabelText('Reps, set 3').props.selectionColor).not.toBe(colors.primary);
  });
});

describe('F-04 edit a workout from three days ago', () => {
  it('removes the strongest set and edits another: start, end and duration stay, it stays finished, and the records recompute', async () => {
    const { store, session } = await pastWorkout();
    const before = session();
    const sent = kinds(store).length;
    await renderKit(<SessionEditScreen />);
    await press('Remove set 2');
    fireEvent.changeText(screen.getByLabelText('Reps, set 3'), '6');
    await save();

    const after = session();
    expect(times(after)).toEqual(times(before));
    expect(after.status).toBe('completed');
    expect(after.deletedAt).toBeNull();
    expect(store.getSnapshot().data.sessions.filter((s) => s.status === 'in_progress')).toEqual([]);
    expect(after.sets.filter((s) => !s.deletedAt).map((s) => [s.reps, s.loadKg])).toEqual([
      [5, 100],
      [6, 80],
    ]);
    // Only set commands went out. No `session.correct`: the time never moved.
    expect(kinds(store).slice(sent).sort()).toEqual(['set.delete', 'set.edit']);
    expect(kinds(store)).not.toContain('session.correct');

    // The totals and the best e1RM are said in words, and they are the recomputed ones.
    expect(screen.getByTestId('session-edit-saved')).toBeOnTheScreen();
    expect(screen.getByText(/Total weight lifted: 2,040 kg to 980 kg/)).toBeOnTheScreen();
    expect(screen.getByText(/Sets: 3 to 2/)).toBeOnTheScreen();
    expect(screen.getByText(/Bench: best estimated max 120 kg to 116\.67 kg/)).toBeOnTheScreen();
    expect(screen.getByTestId('session-edit-kept')).toHaveTextContent(
      /Same as before: .*, .* to .*, 40 min/,
    );
  });

  it('removing every set leaves a finished workout with no working sets, never a live one', async () => {
    const { store, sessionId } = await pastWorkout();
    await renderKit(<SessionEditScreen />);
    await press('Remove set 2');
    await press('Remove set 1');
    await press('Remove set 3');
    await save();
    expect(screen.getByText(/Sets: 3 to 0/)).toBeOnTheScreen();
    expect(
      store
        .getSnapshot()
        .data.sessions.find((s) => s.id === sessionId)
        ?.sets.every((s) => s.deletedAt),
    ).toBe(true);
  });

  it('offers Save only after a change, and sends nothing for an untouched workout', async () => {
    const { store } = await pastWorkout();
    const sent = kinds(store).length;
    await renderKit(<SessionEditScreen />);
    expect(screen.queryByText('Changes not saved yet')).toBeNull();
    await save();
    expect(kinds(store)).toHaveLength(sent);
    expect(screen.queryByTestId('session-edit-saved')).toBeNull();
    expect(screen.getByLabelText('Save')).toBeDisabled();
    // Even called directly, past the disabled button, an untouched draft sends nothing and shows no Saved.
    await act(async () => {
      let node = screen.getByLabelText('Save') as {
        props: { onPress?: () => void };
        parent: unknown;
      };
      while (typeof node.props.onPress !== 'function') node = node.parent as typeof node;
      node.props.onPress();
    });
    expect(kinds(store)).toHaveLength(sent);
    expect(screen.queryByTestId('session-edit-saved')).toBeNull();
    fireEvent.changeText(screen.getByLabelText('Reps, set 1'), '7');
    expect(screen.getByText('Changes not saved yet')).toBeOnTheScreen();
  });

  it('puts a removed set back before saving, and then nothing is sent', async () => {
    const { store } = await pastWorkout();
    const sent = kinds(store).length;
    await renderKit(<SessionEditScreen />);
    await press('Remove set 2');
    expect(screen.getByText('Removed when you save')).toBeOnTheScreen();
    await press('Put set 2 back');
    expect(screen.queryByText('Removed when you save')).toBeNull();
    await save();
    expect(kinds(store)).toHaveLength(sent);
  });

  it('refuses reps or a load that cannot be saved, marks the set and sends nothing', async () => {
    const { store } = await pastWorkout();
    const sent = kinds(store).length;
    await renderKit(<SessionEditScreen />);
    // The box around a field: the nearest parent that draws a border.
    const border = (label: string) => {
      let node = screen.getByLabelText(label) as { props: { style?: unknown }; parent: unknown };
      for (;;) {
        const colour = (
          StyleSheet.flatten(node.props.style as never) as { borderColor?: string } | undefined
        )?.borderColor;
        if (colour) return colour;
        node = node.parent as typeof node;
      }
    };
    const calm = border('Reps, set 1');
    fireEvent.changeText(screen.getByLabelText('Reps, set 1'), '0');
    await save();
    expect(border('Reps, set 1')).not.toBe(calm);
    expect(border('Reps, set 2')).toBe(calm);
    expect(screen.getByText(/Check the marked sets/)).toBeOnTheScreen();
    expect(kinds(store)).toHaveLength(sent);
  });

  it('shows and saves a pound member’s loads in pounds, and an untouched set keeps its kilograms', async () => {
    const { session } = await pastWorkout('lb');
    const stored = session().sets.map((s) => s.loadKg);
    await renderKit(<SessionEditScreen />);
    expect(screen.getByDisplayValue('220.46')).toBeOnTheScreen();
    fireEvent.changeText(screen.getByLabelText('Reps, set 2'), '9');
    await save();
    expect(session().sets.map((s) => s.loadKg)).toEqual(stored);
  });

  it('has no time field: only Change times on the workout page moves the times', async () => {
    await pastWorkout();
    await renderKit(<SessionEditScreen />);
    expect(screen.queryByLabelText(/Start|End/)).toBeNull();
    expect(screen.getByText(/The day, start and end stay as they are/)).toBeOnTheScreen();
  });

  it('shows a save that failed with Try again, keeps what was typed, and a retry sends only what is left', async () => {
    const { store, session } = await pastWorkout();
    const realEdit = store.editSet;
    let failOnce = true;
    jest.spyOn(store, 'editSet').mockImplementation(async (...args) => {
      if (failOnce) {
        failOnce = false;
        throw new Error('disk full');
      }
      return realEdit(...args);
    });
    const del = jest.spyOn(store, 'deleteSet');
    await renderKit(<SessionEditScreen />);
    await press('Remove set 2');
    fireEvent.changeText(screen.getByLabelText('Reps, set 1'), '6');
    await save();
    expect(screen.getByTestId('action-failure')).toBeOnTheScreen();
    expect(screen.getByDisplayValue('6')).toBeOnTheScreen();
    await act(async () => {
      fireEvent.press(screen.getByText('Try again'));
    });
    expect(del).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('session-edit-saved')).toBeOnTheScreen();
    expect(
      session()
        .sets.filter((s) => !s.deletedAt)
        .map((s) => s.reps),
    ).toEqual([6, 8]);
    expect(screen.getByText(/Total weight lifted: 2,040 kg to 1,240 kg/)).toBeOnTheScreen();
  });

  it('sends the draft as it is now on Try again, not as it was when Save was pressed', async () => {
    const { store, session } = await pastWorkout();
    const realEdit = store.editSet;
    let failOnce = true;
    jest.spyOn(store, 'editSet').mockImplementation(async (...args) => {
      if (failOnce) {
        failOnce = false;
        throw new Error('disk full');
      }
      return realEdit(...args);
    });
    await renderKit(<SessionEditScreen />);
    fireEvent.changeText(screen.getByLabelText('Reps, set 1'), '6');
    await save();
    expect(screen.getByTestId('action-failure')).toBeOnTheScreen();
    fireEvent.changeText(screen.getByLabelText('Reps, set 3'), '7');
    await act(async () => {
      fireEvent.press(screen.getByText('Try again'));
    });
    expect(session().sets.map((x) => x.reps)).toEqual([6, 10, 7]);
  });

  it('a second press on Save while it is saving sends the work once', async () => {
    const { store, session } = await pastWorkout();
    const del = jest.spyOn(store, 'deleteSet');
    await renderKit(<SessionEditScreen />);
    await press('Remove set 2');
    await act(async () => {
      fireEvent.press(screen.getByText('Save'));
      fireEvent.press(screen.getByText('Save'));
    });
    expect(del).toHaveBeenCalledTimes(1);
    expect(session().sets.filter((x) => x.deletedAt)).toHaveLength(1);
  });

  it('shows the saved best e1RM in the member’s unit', async () => {
    await pastWorkout('lb');
    await renderKit(<SessionEditScreen />);
    await press('Remove set 2');
    await save();
    expect(
      screen.getByText(/Bench: best estimated max 264\.55 lb to 257\.21 lb/),
    ).toBeOnTheScreen();
  });

  it('a set that changes while the editor is open follows the sync until it is touched', async () => {
    const { store, sessionId, session } = await pastWorkout();
    await renderKit(<SessionEditScreen />);
    fireEvent.changeText(screen.getByLabelText('Reps, set 1'), '6');
    // Another device edits set 3 meanwhile; the member never touched it here.
    await act(async () => {
      await store.editSet(sessionId, { ...session().sets[2]!, reps: 12 });
    });
    // The provider re-renders the screen on a sync; here a keystroke does.
    fireEvent.changeText(screen.getByLabelText('Reps, set 2'), '10');
    await save();
    expect(session().sets.map((x) => x.reps)).toEqual([6, 10, 12]);
  });

  it('deletes the whole workout only after a confirmation, then goes to its page where Undo is offered', async () => {
    const { store, sessionId, session } = await pastWorkout();
    await renderKit(<SessionEditScreen />);
    await act(async () => {
      fireEvent.press(screen.getByText('Delete workout'));
    });
    expect(session().deletedAt).toBeNull();
    expect(kinds(store)).not.toContain('session.delete');
    await act(async () => {
      fireEvent.press(screen.getAllByText('Delete workout').at(-1)!);
    });
    // The fake server does not model a delete, so the settled copy is not read here; the queued command is.
    expect(kinds(store)).toContain('session.delete');
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/session/[id]',
      params: { id: sessionId },
    });
  });

  it('does not delete when the confirmation is cancelled', async () => {
    const { session } = await pastWorkout();
    await renderKit(<SessionEditScreen />);
    await act(async () => {
      fireEvent.press(screen.getByText('Delete workout'));
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Keep it'));
    });
    expect(session().deletedAt).toBeNull();
  });

  it('says a workout that is deleted, still running or not the member’s is not available', async () => {
    const { store, session } = await pastWorkout();
    await store.deleteWorkout(session().id);
    await renderKit(<SessionEditScreen />);
    expect(screen.getByText('This is not available')).toBeOnTheScreen();
  });

  it('says a link to a workout that does not exist is not available', async () => {
    await pastWorkout();
    mockParams = { id: '00000000-0000-4000-8000-0000000000ff' };
    await renderKit(<SessionEditScreen />);
    expect(screen.getByText('This is not available')).toBeOnTheScreen();
  });

  it('never opens a workout in progress for a past edit', async () => {
    const w = world();
    const store = w.open();
    const { sessionId } = await w.started(store);
    mockParams = { id: sessionId };
    mockMember = memberOf(store);
    await renderKit(<SessionEditScreen />);
    expect(screen.getByText('This is not available')).toBeOnTheScreen();
  });

  it('keeps a timed exercise’s set for its own screen, and a tap there opens it', async () => {
    const w = world();
    const store = w.open();
    const { sessionId } = await w.started(store);
    await store.updateWorkout(sessionId, (s) => {
      const plank = {
        ...s.instances[0]!,
        id: '00000000-0000-4000-8000-0000000000b1',
        exercise: {
          ...s.instances[0]!.exercise,
          id: '00000000-0000-4000-8000-0000000000e2',
          name: 'Plank',
          type: 'timed' as const,
        },
      };
      return { ...s, instances: [plank] };
    });
    const instanceId = '00000000-0000-4000-8000-0000000000b1';
    await store.logSet(
      sessionId,
      setInput(instanceId, { reps: null, loadKg: null, durationSeconds: 60 }),
      60,
      w.uuid(),
    );
    await store.finishWorkout(sessionId);
    mockParams = { id: sessionId };
    mockMember = memberOf(store);
    await renderKit(<SessionEditScreen />);
    expect(screen.queryByLabelText(/Reps, set/)).toBeNull();
    fireEvent.press(screen.getByLabelText(/More details/));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/set-edit',
      params: { sessionId, setId: expect.any(String) },
    });
  });
});

describe('leaving F-04 with unsaved edits', () => {
  const leave = () => {
    const event = { preventDefault: jest.fn(), data: { action: 'BACK' } };
    act(() => mockListeners.beforeRemove?.(event));
    return event;
  };
  beforeEach(() => {
    mockNavigation.dispatch.mockReset();
    mockNavigation.dispatch.mockImplementation(() => mockRemove());
    mockBlocked.length = 0;
  });

  it('lets a clean editor go without asking', async () => {
    await pastWorkout();
    await renderKit(<SessionEditScreen />);
    expect(leave().preventDefault).not.toHaveBeenCalled();
    expect(screen.queryByText('Leave without saving?')).toBeNull();
  });
  it('holds the way out once something is changed, and Keep editing keeps the draft', async () => {
    await pastWorkout();
    await renderKit(<SessionEditScreen />);
    fireEvent.changeText(screen.getByLabelText('Reps, set 1'), '7');
    expect(leave().preventDefault).toHaveBeenCalled();
    expect(screen.getByText('Leave without saving?')).toBeOnTheScreen();
    fireEvent.press(screen.getByText('Keep editing'));
    expect(mockNavigation.dispatch).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue('7')).toBeOnTheScreen();
  });
  it('makes the safe answer the primary button: Keep editing first, Discard changes second', async () => {
    await pastWorkout();
    await renderKit(<SessionEditScreen />);
    fireEvent.changeText(screen.getByLabelText('Reps, set 1'), '7');
    leave();
    const actions = screen.getByTestId('leave-dialog-actions');
    expect(
      within(actions)
        .getAllByRole('button')
        .map((b) => within(b).getByText(/./).props.children),
    ).toEqual(['Keep editing', 'Discard changes']);
  });
  it('the back gesture on the dialog keeps editing; it never discards', async () => {
    await pastWorkout();
    await renderKit(<SessionEditScreen />);
    fireEvent.changeText(screen.getByLabelText('Reps, set 1'), '7');
    leave();
    const open = screen.UNSAFE_getAllByType(Modal).find((m) => m.props.visible);
    act(() => open?.props.onRequestClose());
    expect(mockNavigation.dispatch).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue('7')).toBeOnTheScreen();
  });
  it('Discard changes lets the held navigation through, once', async () => {
    await pastWorkout();
    await renderKit(<SessionEditScreen />);
    fireEvent.changeText(screen.getByLabelText('Reps, set 1'), '7');
    leave();
    fireEvent.press(screen.getByText('Discard changes'));
    expect(mockNavigation.dispatch).toHaveBeenCalledWith('BACK');
    expect(mockNavigation.dispatch).toHaveBeenCalledTimes(1);
    expect(mockBlocked).toEqual([false]); // the re-dispatched action is not held a second time
  });
  it('does not ask after the changes are saved', async () => {
    await pastWorkout();
    await renderKit(<SessionEditScreen />);
    await press('Remove set 2');
    await save();
    expect(leave().preventDefault).not.toHaveBeenCalled();
  });
  it('does not ask again after the whole workout is deleted from the editor', async () => {
    const { sessionId } = await pastWorkout();
    await renderKit(<SessionEditScreen />);
    fireEvent.changeText(screen.getByLabelText('Reps, set 1'), '7');
    await act(async () => {
      fireEvent.press(screen.getByText('Delete workout'));
    });
    await act(async () => {
      fireEvent.press(screen.getAllByText('Delete workout').at(-1)!);
    });
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/session/[id]',
      params: { id: sessionId },
    });
    expect(mockBlocked).toEqual([false]); // router.replace itself was let through by the guard
    expect(leave().preventDefault).not.toHaveBeenCalled();
  });
});

describe('F-03 leads to F-04', () => {
  it('has an Edit workout button that opens the editor for that workout', async () => {
    const { sessionId } = await pastWorkout();
    await renderKit(<SessionDetailScreen />);
    fireEvent.press(screen.getByText('Edit workout'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/session-edit', params: { id: sessionId } });
  });

  it('shows the edit as the member then sees it: the workout page keeps its date and duration, with new totals', async () => {
    await pastWorkout();
    await renderKit(<SessionDetailScreen />);
    expect(screen.getByText(/3 sets · 40 min/)).toBeOnTheScreen();
    screen.unmount();
    await renderKit(<SessionEditScreen />);
    await press('Remove set 2');
    await save();
    screen.unmount();
    await renderKit(<SessionDetailScreen />);
    expect(screen.getByText(/2 sets · 40 min/)).toBeOnTheScreen();
  });
});
