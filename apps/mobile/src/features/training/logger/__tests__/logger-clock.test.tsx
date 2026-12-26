/**
 * SC-1.perf box 2: the logger's once-a-second clock (and the rest countdown) must not re-render the logger, so its JS work
 * never queues in front of a press. Only the elapsed chip and the rest timer own a clock; the screen, the set pad and the
 * footer render when the data changes, not every second. Measured on the phone in docs/evidence/SC-1.perf/.
 */
import { useSyncExternalStore } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { MemberTransport } from '@/data/member-store';
import { setCurrentLocale, t, tf } from '@/lib/i18n';
import { ThemeProvider } from '@/theme';
import { createPreferenceStore } from '@/theme/preference-store';
import { exercise as bench, world } from '@/data/__tests__/outbox-world';
import { LoggerView, type LoggerNav } from '../LoggerView';

jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('expo-crypto', () => {
  let n = 5000;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(n++).padStart(12, '0')}` };
});
jest.mock('expo-haptics', () => ({
  notificationAsync: jest.fn(async () => {}),
  impactAsync: jest.fn(async () => {}),
  performAndroidHapticsAsync: jest.fn(async () => {}),
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
  ImpactFeedbackStyle: {
    Light: 'light',
    Medium: 'medium',
    Heavy: 'heavy',
    Soft: 'soft',
    Rigid: 'rigid',
  },
  AndroidHaptics: { Confirm: 'confirm', Reject: 'reject' },
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);

const mockRenders = { pad: 0, chips: 0 };
jest.mock('../SetPad', () => {
  const actual = jest.requireActual('../SetPad');
  return {
    ...actual,
    SetPad: (props: Parameters<typeof actual.SetPad>[0]) => {
      mockRenders.pad += 1;
      return actual.SetPad(props);
    },
    SetChips: (props: Parameters<typeof actual.SetChips>[0]) => {
      mockRenders.chips += 1;
      return actual.SetChips(props);
    },
  };
});

type Store = ReturnType<ReturnType<typeof world>['open']>;
const nav = (): LoggerNav => ({
  back: jest.fn(),
  toSync: jest.fn(),
  toEditSet: jest.fn(),
  toAddExercise: jest.fn(),
  toPlates: jest.fn(),
  toToday: jest.fn(),
  toHistory: jest.fn(),
});

function Harness({ store, sessionId }: { store: Store; sessionId: string }) {
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  return (
    <LoggerView
      member={{ store, profile: store.profile, ...snapshot }}
      sessionId={sessionId}
      nav={nav()}
    />
  );
}

const offline: MemberTransport = {
  load: async () => {
    throw new Error('Network request failed');
  },
  send: async () => {
    throw new Error('Network request failed');
  },
};

async function workoutOnBench() {
  const w = world({ start: Date.now() });
  const store = w.open(offline);
  const sessionId = await store.startWorkout('Chest day');
  await store.updateWorkout(sessionId, (s) => ({
    ...s,
    instances: [
      {
        id: w.uuid(),
        exercise: bench,
        prescription: {
          id: w.uuid(),
          exercise: bench,
          sets: 3,
          repsMin: 8,
          repsMax: 10,
          loadKg: 60,
          durationSeconds: null,
          distanceMetres: null,
          restSeconds: 120,
          supersetId: null,
        },
        skipped: false,
      },
    ],
  }));
  return { store, sessionId, world: w };
}

async function show(store: Store, sessionId: string) {
  const themes = createPreferenceStore({ getItem: async () => null, setItem: async () => {} });
  await themes.hydrate();
  render(
    <ThemeProvider store={themes}>
      <Harness store={store} sessionId={sessionId} />
    </ThemeProvider>,
  );
}

const tick = (ms: number) => act(() => void jest.advanceTimersByTime(ms));

beforeEach(() => {
  mockRenders.pad = 0;
  mockRenders.chips = 0;
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
  setCurrentLocale('en');
});

describe('the logger clock (SC-1.perf)', () => {
  it('does not re-render the set pad or the chips on the once-a-second tick', async () => {
    const { store, sessionId } = await workoutOnBench();
    await show(store, sessionId);
    const pad = mockRenders.pad;
    const chips = mockRenders.chips;
    expect(pad).toBeGreaterThan(0);
    tick(5000);
    expect(mockRenders.pad).toBe(pad);
    expect(mockRenders.chips).toBe(chips);
  });

  it('still counts the elapsed time up, in the elapsed chip', async () => {
    const { store, sessionId } = await workoutOnBench();
    await show(store, sessionId);
    const label = (time: string) => tf('loggerElapsed', { time });
    expect(screen.getByLabelText(label('0:00'))).toBeTruthy();
    tick(3000);
    expect(screen.getByLabelText(label('0:03'))).toBeTruthy();
    tick(62_000);
    expect(screen.getByLabelText(label('1:05'))).toBeTruthy();
  });

  it('counts the rest down without re-rendering the logger, and returns to Log set at the deadline', async () => {
    const { store, sessionId } = await workoutOnBench();
    await show(store, sessionId);
    fireEvent.press(screen.getByRole('button', { name: t('logSet') }));
    await act(async () => {});
    expect(screen.getByTestId('rest-timer')).toBeTruthy();
    const chips = mockRenders.chips;
    expect(screen.getByText('2:00')).toBeTruthy();
    // Two seconds: the "saved" note clears itself at three, which is a real change and renders the screen once.
    tick(2000);
    expect(screen.getByText('1:58')).toBeTruthy();
    expect(mockRenders.chips).toBe(chips);
    tick(119_000);
    expect(screen.queryByTestId('rest-timer')).toBeNull();
    expect(screen.getByRole('button', { name: t('logSet') })).toBeTruthy();
  });

  describe('a rest that runs out by itself', () => {
    const plank = { ...bench, id: '00000000-0000-4000-8000-0000000000f2', name: 'Plank' };
    /** Bench with its one planned set just logged, then an exercise not started. */
    async function restAfterLastSet() {
      const { store, sessionId, world: w } = await workoutOnBench();
      await store.updateWorkout(sessionId, (s) => ({
        ...s,
        instances: [
          { ...s.instances[0]!, prescription: { ...s.instances[0]!.prescription!, sets: 1 } },
          { id: w.uuid(), exercise: plank, prescription: null, skipped: false },
        ],
      }));
      await show(store, sessionId);
      fireEvent.press(screen.getByRole('button', { name: t('logSet') }));
      await act(async () => {});
      expect(screen.getByTestId('rest-timer')).toBeTruthy();
    }

    it('leads to the exercise it named, and a tap meant for End rest logs nothing there', async () => {
      await restAfterLastSet();
      tick(121_000);
      expect(screen.queryByTestId('rest-timer')).toBeNull();
      expect(screen.getByRole('header', { name: 'Plank' })).toBeTruthy();
      fireEvent.press(screen.getByRole('button', { name: t('logSet') }));
      await act(async () => {});
      expect(screen.queryByTestId('rest-timer')).toBeNull();
    });

    it('leaves the member on an exercise they picked meanwhile', async () => {
      await restAfterLastSet();
      fireEvent.press(screen.getByRole('radio', { name: 'Plank' }));
      tick(121_000);
      expect(screen.getByRole('header', { name: 'Plank' })).toBeTruthy();
    });
  });

  it('shows the length of the rest, not the time since the screen opened, when a set is logged after a long wait', async () => {
    const { store, sessionId, world: w } = await workoutOnBench();
    await show(store, sessionId);
    // Five minutes on the screen with nothing logged: the clock the footer checks is not read again until a rest ends.
    tick(300_000);
    w.clock.now = Date.now(); // the store's own clock moves with the wall clock, as it does on a phone
    fireEvent.press(screen.getByRole('button', { name: t('logSet') }));
    await act(async () => {});
    expect(screen.getByTestId('rest-timer')).toBeTruthy();
    expect(screen.getByText(tf('loggerRestOf', { total: '2:00' }))).toBeTruthy();
    expect(screen.getByText('2:00')).toBeTruthy();
  });

  it('closes the Undo window for a deleted workout ten seconds on, with no other change to the screen', async () => {
    const { store, sessionId } = await workoutOnBench();
    await show(store, sessionId);
    fireEvent.press(screen.getByRole('button', { name: t('logSet') }));
    await act(async () => {});
    await act(async () => {
      await store.finishWorkout(sessionId);
      await store.deleteWorkout(sessionId);
    });
    expect(screen.getByRole('button', { name: t('undo') })).toBeTruthy();
    tick(9_000);
    expect(screen.getByRole('button', { name: t('undo') })).toBeTruthy();
    tick(2_000);
    expect(screen.queryByRole('button', { name: t('undo') })).toBeNull();
    expect(screen.getByRole('button', { name: t('done') })).toBeTruthy();
  });
});
