/**
 * AP-11 box 2: a swap keeps the sets already performed under the old exercise, and the substitute keeps its own
 * history. Driven over the real member store and the live logger, then read back through the history rules the app uses.
 */
import { useSyncExternalStore } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { previousPerformance, trainingRecords, type Exercise } from '@fitlog/domain';
import type { MemberTransport } from '@/data/member-store';
import { exercise as bench, world } from '@/data/__tests__/outbox-world';
import { setCurrentLocale, t } from '@/lib/i18n';
import { ThemeProvider } from '@/theme';
import { createPreferenceStore } from '@/theme/preference-store';
import { compareSessions } from '../history/history-model';
import { swapInstance } from '../library/library-model';
import { setProgress } from '../logger/logger-model';
import { LoggerView, type LoggerNav } from '../logger/LoggerView';
import { DOUBLE_TAP_WINDOW_MS } from '../logger/use-set-commit';
import { moveInstance } from '../session/session-model';

jest.mock('react-native-reanimated', () =>
  jest.requireActual('@/motion/__tests__/reanimated-fake'),
);
jest.mock('expo-crypto', () => {
  let n = 7000;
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

type Store = ReturnType<ReturnType<typeof world>['open']>;

const offline: MemberTransport = {
  load: async () => {
    throw new Error('Network request failed');
  },
  send: async () => {
    throw new Error('Network request failed');
  },
};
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

const dumbbell: Exercise = {
  ...bench,
  id: '00000000-0000-4000-8000-0000000000d1',
  name: 'Dumbbell bench press',
  equipment: 'Dumbbells',
};
const squat: Exercise = { ...bench, id: '00000000-0000-4000-8000-0000000000d2', name: 'Squat' };

async function open(exercises: Exercise[]) {
  const w = world({ start: Date.now() });
  const store = w.open(offline);
  const sessionId = await store.startWorkout('Push');
  await store.updateWorkout(sessionId, (s) => ({
    ...s,
    instances: exercises.map((exercise) => ({
      id: w.uuid(),
      exercise,
      prescription: null,
      skipped: false,
    })),
  }));
  const themes = createPreferenceStore({ getItem: async () => null, setItem: async () => {} });
  await themes.hydrate();
  const show = () =>
    render(
      <ThemeProvider store={themes}>
        <Harness store={store} sessionId={sessionId} />
      </ThemeProvider>,
    );
  let view = show();
  const reopen = () => {
    view.unmount();
    view = show();
  };
  const workout = () => store.getSnapshot().data.sessions.find((s) => s.id === sessionId)!;
  const log = async (kg: string, reps: string) => {
    const before = workout().sets.length;
    await act(async () => {
      fireEvent.changeText(screen.getByLabelText('Weight (kg)'), kg);
      fireEvent.changeText(screen.getByLabelText(t('loggerReps')), reps);
      fireEvent.press(screen.getByRole('button', { name: t('logSet') }));
    });
    await waitFor(() => expect(workout().sets).toHaveLength(before + 1));
  };
  // The rest timer covers the set pad; end it the way the store does it for the End rest button.
  const endRest = async () => {
    await act(async () => {
      await store.adjustRest(sessionId, null);
    });
    // A commit ignores a second Log set for a moment, so a double tap cannot log twice.
    await act(async () => {
      await new Promise((r) => setTimeout(r, DOUBLE_TAP_WINDOW_MS + 100));
    });
  };
  const swap = async (at: number, to: Exercise) => {
    await act(async () => {
      await store.updateWorkout(sessionId, (s) =>
        swapInstance(s, s.instances[at]!.id, to, w.uuid()),
      );
    });
  };
  return { store, sessionId, workout, log, endRest, swap, reopen };
}

const loggedUnder = (w: ReturnType<Store['getSnapshot']>['data']['sessions'][number]) =>
  w.sets.map((s) => w.instances.find((i) => i.id === s.instanceId)!.exercise.name);

afterEach(() => setCurrentLocale('en'));

describe('swapping in the live logger (AP-11 box 2)', () => {
  it('moves the logger to the substitute, keeps the old sets, and records new sets under the substitute', async () => {
    const t0 = await open([bench, squat]);
    await t0.log('60', '8');
    await t0.endRest();
    await t0.swap(0, dumbbell);
    await t0.log('22.5', '10');
    expect(loggedUnder(t0.workout())).toEqual([bench.name, dumbbell.name]);
    expect(t0.workout().instances.map((i) => [i.exercise.name, i.skipped])).toEqual([
      [bench.name, true],
      [dumbbell.name, false],
      [squat.name, false],
    ]);
  });

  it('stays on the replacement when nothing had been performed', async () => {
    const t0 = await open([bench, squat]);
    await t0.swap(0, dumbbell);
    await t0.log('22.5', '10');
    expect(loggedUnder(t0.workout())).toEqual([dumbbell.name]);
  });

  it('keeps the member on their exercise when an earlier one is swapped', async () => {
    const t0 = await open([bench, squat]);
    await t0.log('60', '8');
    await t0.endRest();
    await act(async () => {
      fireEvent.press(screen.getByRole('radio', { name: squat.name }));
    });
    await t0.swap(0, dumbbell);
    await t0.log('100', '5');
    expect(loggedUnder(t0.workout())).toEqual([bench.name, squat.name]);
  });

  it('leaves the logger where it is when exercises are only reordered', async () => {
    const t0 = await open([bench, squat]);
    await act(async () => {
      await t0.store.updateWorkout(t0.sessionId, (s) => moveInstance(s, s.instances[0]!.id, 1));
    });
    await t0.log('100', '5');
    expect(loggedUnder(t0.workout())).toEqual([squat.name]);
  });

  it('reopens on the substitute, not on the swapped-out exercise', async () => {
    const t0 = await open([bench, squat]);
    await t0.log('60', '8');
    await t0.endRest();
    await t0.swap(0, dumbbell);
    t0.reopen();
    await t0.log('22.5', '10');
    expect(loggedUnder(t0.workout())).toEqual([bench.name, dumbbell.name]);
  });

  it('keeps counting the sets done on a swapped-out exercise', async () => {
    const t0 = await open([bench]);
    await t0.log('60', '8');
    await t0.endRest();
    await t0.swap(0, dumbbell);
    expect(setProgress(t0.workout())).toEqual({ done: 1, total: 1 });
  });

  it('gives each exercise its own history, and keeps the swapped-out one in records and comparisons', async () => {
    const t0 = await open([bench]);
    await t0.log('60', '8');
    await t0.endRest();
    await t0.swap(0, dumbbell);
    await t0.log('22.5', '10');
    await act(async () => {
      await t0.store.finishWorkout(t0.sessionId, false, '');
    });
    const done = t0.workout();
    expect(done.status).toBe('completed');
    const later = new Date(Date.parse(done.startedAt) + 86_400_000).toISOString();

    const figures = (exercise: Exercise) =>
      previousPerformance([done], exercise, later)!.sets.map((s) => [s.loadKg, s.reps]);
    expect(figures(bench)).toEqual([[60, 8]]);
    expect(figures(dumbbell)).toEqual([[22.5, 10]]);

    const records = trainingRecords([done]);
    expect(records.map((r) => r.exerciseId).sort()).toEqual([bench.id, dumbbell.id].sort());

    const compared = compareSessions(done, done).exercises.map((r) => [
      r.exercise.name,
      r.sets.length,
    ]);
    expect(compared).toEqual([
      [bench.name, 1],
      [dumbbell.name, 1],
    ]);
  });
});
