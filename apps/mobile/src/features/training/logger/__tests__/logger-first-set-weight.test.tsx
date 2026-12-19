/**
 * SC-1 box 1: the live logger's states over the real member store (MB-3) and a fake server that
 * behaves like apply_operation_v1: data, empty, offline, pending, durable, synced and rejected, plus
 * the record celebration and the finished workout. Every string is looked up through t()/tf().
 */
import { useSyncExternalStore } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { MemberTransport } from '@/data/member-store';
import { setCurrentLocale, t, tf } from '@/lib/i18n';
import { ThemeProvider } from '@/theme';
import { createPreferenceStore } from '@/theme/preference-store';
import { exercise as bench, world } from '@/data/__tests__/outbox-world';
import { LoggerView, type LoggerNav } from '../LoggerView';
import { draftFrom, stepDraft } from '../set-draft';

const NOTHING = { loadKg: null, reps: null, durationSeconds: null, distanceMetres: null };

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

/**
 * QA-3 (SC-1 bug found by the QA-11 journeys): the weight typed for the first set of a freshly added exercise was
 * sometimes lost and the set saved at 0 kg. The pad's handlers must act on what the member has typed, not on the last
 * render: a tap that lands before React has re-rendered the typed figure (a quick tap straight after typing) used to log
 * the old, empty draft, and a second field typed in the same instant replaced the first.
 */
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

/** A workout whose only exercise was just added: no prescription, no earlier sets, so nothing is prefilled. */
async function freshExercise() {
  const w = world({ start: Date.now() });
  const store = w.open(offline);
  const sessionId = await store.startWorkout('Fresh');
  await store.updateWorkout(sessionId, (s) => ({
    ...s,
    instances: [{ id: w.uuid(), exercise: bench, prescription: null, skipped: false }],
  }));
  const themes = createPreferenceStore({ getItem: async () => null, setItem: async () => {} });
  await themes.hydrate();
  render(
    <ThemeProvider store={themes}>
      <Harness store={store} sessionId={sessionId} />
    </ThemeProvider>,
  );
  return store;
}

/** Bench prescribed 60 kg x 8 and Squat prescribed 100 kg x 5: each opens with its own prefill. */
async function twoExercises() {
  const w = world({ start: Date.now() });
  const store = w.open(offline);
  const sessionId = await store.startWorkout('Two');
  const squat = { ...bench, id: '00000000-0000-4000-8000-0000000000e3', name: 'Squat' };
  const planned = (exercise: typeof bench, loadKg: number, reps: number) => ({
    id: w.uuid(),
    exercise,
    sets: 3,
    repsMin: reps,
    repsMax: reps,
    loadKg,
    durationSeconds: null,
    distanceMetres: null,
    restSeconds: 120,
    supersetId: null,
  });
  await store.updateWorkout(sessionId, (s) => ({
    ...s,
    instances: [
      { id: w.uuid(), exercise: bench, prescription: planned(bench, 60, 8), skipped: false },
      { id: w.uuid(), exercise: squat, prescription: planned(squat, 100, 5), skipped: false },
    ],
  }));
  const themes = createPreferenceStore({ getItem: async () => null, setItem: async () => {} });
  await themes.hydrate();
  render(
    <ThemeProvider store={themes}>
      <Harness store={store} sessionId={sessionId} />
    </ThemeProvider>,
  );
  return store;
}

const field = (label: string) => screen.getByLabelText(label);
const logButton = () => screen.getByRole('button', { name: t('logSet') });
const committed = (store: Store) => store.getSnapshot().data.sessions[0]?.sets ?? [];

afterEach(() => setCurrentLocale('en'));

describe('first set of a freshly added exercise keeps the typed weight', () => {
  it('a Log set tap that lands before the typed figures have rendered logs the typed weight and reps', async () => {
    const store = await freshExercise();
    expect(field('Weight (kg)').props.value).toBe('');
    // One act: React renders only when it ends, so the tap meets the handlers of the render the member never saw change.
    await act(async () => {
      fireEvent.changeText(field('Weight (kg)'), '62.5');
      fireEvent.changeText(field(t('loggerReps')), '8');
      fireEvent.press(logButton());
    });
    await waitFor(() => expect(committed(store)).toHaveLength(1));
    expect(committed(store)[0]).toMatchObject({ loadKg: 62.5, reps: 8 });
  });

  it('two figures typed back to back both reach the pad (the second does not replace the first)', async () => {
    const store = await freshExercise();
    await act(async () => {
      fireEvent.changeText(field('Weight (kg)'), '62.5');
      fireEvent.changeText(field(t('loggerReps')), '8');
    });
    expect(field('Weight (kg)').props.value).toBe('62.5');
    expect(field(t('loggerReps')).props.value).toBe('8');
    fireEvent.press(logButton());
    await waitFor(() => expect(committed(store)).toHaveLength(1));
    expect(committed(store)[0]).toMatchObject({ loadKg: 62.5, reps: 8 });
  });

  it('typing then tapping in separate steps logs the typed weight (the ordinary path)', async () => {
    const store = await freshExercise();
    fireEvent.changeText(field('Weight (kg)'), '70');
    fireEvent.changeText(field(t('loggerReps')), '5');
    fireEvent.press(logButton());
    await waitFor(() => expect(committed(store)).toHaveLength(1));
    expect(committed(store)[0]).toMatchObject({ loadKg: 70, reps: 5 });
    expect(
      await screen.findByRole('button', {
        name: tf('loggerSetDone', { n: '1', value: '70 kg × 5' }),
      }),
    ).toBeTruthy();
  });

  it('a store change while the member is typing (a sync result) does not drop what was typed', async () => {
    const store = await freshExercise();
    fireEvent.changeText(field('Weight (kg)'), '62.5');
    await act(async () => {
      await store.updateWorkout(store.getSnapshot().data.sessions[0]!.id, (s) => ({
        ...s,
        notes: 'touched',
      }));
    });
    expect(field('Weight (kg)').props.value).toBe('62.5');
  });
});

describe('the pad follows the exercise on show', () => {
  it('the figures of the exercise the member switches to are the ones logged, not the previous exercise’s', async () => {
    const store = await twoExercises();
    expect(field('Weight (kg)').props.value).toBe('60');
    fireEvent.press(screen.getByText('Squat'));
    expect(field('Weight (kg)').props.value).toBe('100');
    fireEvent.press(logButton());
    await waitFor(() => expect(committed(store)).toHaveLength(1));
    expect(committed(store)[0]).toMatchObject({ loadKg: 100, reps: 5 });
  });
});

describe('the steppers and the set type act on the newest draft too', () => {
  it('two taps on Increase weight in one instant add two steps, not one', async () => {
    await freshExercise();
    fireEvent.changeText(field('Weight (kg)'), '60');
    const increase = screen.getByRole('button', {
      name: tf('loggerIncrease', { field: t('loggerWeight') }),
    });
    await act(async () => {
      fireEvent.press(increase);
      fireEvent.press(increase);
    });
    const once = stepDraft(draftFrom({ ...NOTHING, loadKg: 60 }, 'kg'), 'load', 1, 'kg');
    const twice = stepDraft(once, 'load', 1, 'kg');
    expect(field('Weight (kg)').props.value).toBe(twice.load);
    expect(twice.load).not.toBe(once.load);
  });

  it('choosing a set type after typing the weight keeps the weight', async () => {
    const store = await freshExercise();
    fireEvent.press(screen.getByRole('button', { name: t('loggerDetails') }));
    await act(async () => {
      fireEvent.changeText(field('Weight (kg)'), '55');
      fireEvent.changeText(field(t('loggerReps')), '6');
      fireEvent.press(screen.getByText(t('warmup')));
      fireEvent.press(logButton());
    });
    await waitFor(() => expect(committed(store)).toHaveLength(1));
    expect(committed(store)[0]).toMatchObject({ loadKg: 55, reps: 6, type: 'warmup' });
  });
});
