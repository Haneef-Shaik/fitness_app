/**
 * SC-1 box 1: the live logger's states over the real member store (MB-3) and a fake server that
 * behaves like apply_operation_v1: data, empty, offline, pending, durable, synced and rejected, plus
 * the record celebration and the finished workout. Every string is looked up through t()/tf().
 */
import { useSyncExternalStore } from 'react';
import { StyleSheet, AccessibilityInfo } from 'react-native';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import type { MemberTransport } from '@/data/member-store';
import { setCurrentLocale, t, tf } from '@/lib/i18n';
import { ThemeProvider } from '@/theme';
import { createPreferenceStore } from '@/theme/preference-store';
import { exercise as bench, setInput, world } from '@/data/__tests__/outbox-world';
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

function Harness({
  store,
  sessionId,
  routes,
}: {
  store: Store;
  sessionId: string;
  routes: LoggerNav;
}) {
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  return (
    <LoggerView
      member={{ store, profile: store.profile, ...snapshot }}
      sessionId={sessionId}
      nav={routes}
    />
  );
}

async function show(store: Store, sessionId: string, routes = nav()) {
  const themes = createPreferenceStore({ getItem: async () => null, setItem: async () => {} });
  await themes.hydrate();
  render(
    <ThemeProvider store={themes}>
      <Harness store={store} sessionId={sessionId} routes={routes} />
    </ThemeProvider>,
  );
  return routes;
}

const plank = {
  ...bench,
  id: '00000000-0000-4000-8000-0000000000e2',
  name: 'Plank',
  type: 'timed' as const,
  loadBasis: 'none' as const,
};
const prescribed = (id: string) => ({
  id,
  exercise: bench,
  sets: 3,
  repsMin: 8,
  repsMax: 10,
  loadKg: 60,
  durationSeconds: null,
  distanceMetres: null,
  restSeconds: 120,
  supersetId: null,
});

/** A workout on Bench (prescribed 3 × 8 at 60 kg) then Plank, over the given transport. */
async function chestDay(w: ReturnType<typeof world>, transport?: MemberTransport) {
  const store = w.open(transport);
  const sessionId = await store.startWorkout('Chest day');
  await store.updateWorkout(sessionId, (s) => ({
    ...s,
    instances: [
      { id: w.uuid(), exercise: bench, prescription: prescribed(w.uuid()), skipped: false },
      { id: w.uuid(), exercise: plank, prescription: null, skipped: false },
    ],
  }));
  return { store, sessionId };
}

/** The store's clock starts at the real time, so the rest deadline it writes and the screen's clock agree. */
const now = () => world({ start: Date.now() });

const offline: MemberTransport = {
  load: async () => {
    throw new Error('Network request failed');
  },
  send: async () => {
    throw new Error('Network request failed');
  },
};
const hanging: MemberTransport = {
  load: () => new Promise(() => {}),
  send: () => new Promise(() => {}),
};

const logSet = () => fireEvent.press(screen.getByRole('button', { name: t('logSet') }));
const chip = (n: number, value: string) =>
  screen.queryByRole('button', { name: tf('loggerSetDone', { n: String(n), value }) });

/** Sets the screen's wall clock `ms` ahead of real time, past the guard that keeps a double tap on Log set from also ending the rest. */
let clockSpy: jest.SpyInstance<number, []> | null = null;
function later(ms: number) {
  clockSpy?.mockRestore();
  const real = Date.now.bind(Date);
  clockSpy = jest.spyOn(Date, 'now').mockImplementation(() => real() + ms);
}
/** Freezes the screen's wall clock at `ms`, to test the edges of the footer's double-tap window. */
function at(ms: number) {
  clockSpy?.mockRestore();
  clockSpy = jest.spyOn(Date, 'now').mockImplementation(() => ms);
}
const endRest = () =>
  fireEvent.press(screen.getByRole('button', { name: new RegExp(`^${t('loggerEndRestDone')}`) }));

afterEach(() => {
  setCurrentLocale('en');
  clockSpy?.mockRestore();
  clockSpy = null;
});

describe('live logger states', () => {
  it('data: shows the exercise, its prescription as the prefill, the set chips and what is next', async () => {
    const w = now();
    const { store, sessionId } = await chestDay(w, offline);
    await show(store, sessionId);
    expect(screen.getByText(tf('loggerExerciseOf', { current: '1', total: '2' }))).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Bench' })).toBeTruthy();
    expect(screen.getByLabelText('Weight (kg)').props.value).toBe('60');
    expect(screen.getByLabelText(t('loggerReps')).props.value).toBe('8');
    expect(screen.getByText(tf('loggerSetN', { n: '1' }))).toBeTruthy();
    expect(screen.getByText(tf('loggerSetN', { n: '3' }))).toBeTruthy();
    expect(screen.getByText(t('loggerUpNext'))).toBeTruthy();
    expect(screen.getByText(t('noPrevious'))).toBeTruthy();
    expect(screen.getByRole('button', { name: t('logSet') })).toBeTruthy();
  });

  it('keeps every exercise in one sideways row, and says which are finished in words', async () => {
    const w = now();
    const { store, sessionId } = await chestDay(w, offline);
    const instanceId = store.getSnapshot().data.sessions[0]!.instances[0]!.id;
    for (const reps of [8, 9, 10]) await store.logSet(sessionId, setInput(instanceId, { reps }), 0);
    await show(store, sessionId);
    expect(screen.getByTestId('exercise-row').props.horizontal).toBe(true);
    expect(
      screen.getByRole('radio', { name: tf('loggerExerciseDone', { name: 'Bench' }) }),
    ).toBeTruthy();
    fireEvent.press(screen.getByRole('radio', { name: 'Plank' }));
    expect(screen.getByRole('header', { name: 'Plank' })).toBeTruthy();
  });

  it('checks an exercise only when its planned sets are logged, never for being the current one', async () => {
    const w = now();
    const { store, sessionId } = await chestDay(w, offline);
    await show(store, sessionId);
    const current = screen.getByRole('radio', { name: 'Bench' });
    expect(current.props.accessibilityState).toMatchObject({ checked: true, selected: true });
    const checks = () =>
      screen.queryAllByTestId('exercise-check', { includeHiddenElements: true }).length;
    expect(checks()).toBe(0);
    const instanceId = store.getSnapshot().data.sessions[0]!.instances[0]!.id;
    await act(async () => {
      for (const reps of [8, 9, 10])
        await store.logSet(sessionId, setInput(instanceId, { reps }), 0);
    });
    expect(checks()).toBe(1);
  });

  it('once the planned sets are done it leads to the next exercise, during the rest and after it', async () => {
    const w = now();
    const { store, sessionId } = await chestDay(w, offline);
    const instanceId = store.getSnapshot().data.sessions[0]!.instances[0]!.id;
    for (const reps of [8, 9]) await store.logSet(sessionId, setInput(instanceId, { reps }), 0);
    // The store takes the same values at the same instant for one tap.
    w.clock.now += 120_000;
    await show(store, sessionId);
    logSet();
    expect(await screen.findByTestId('rest-timer')).toBeTruthy();
    expect(screen.getByText(t('loggerNextExercise'))).toBeTruthy();
    expect(screen.getByRole('button', { name: t('loggerEndRestNext') })).toBeTruthy();
    expect(screen.queryByText(tf('loggerSetN', { n: '4' }))).toBeNull();
    later(1_000);
    endRest();
    await act(async () => {});
    expect(screen.getByRole('header', { name: 'Plank' })).toBeTruthy();
    fireEvent.press(
      screen.getByRole('radio', { name: tf('loggerExerciseDone', { name: 'Bench' }) }),
    );
    expect(screen.getByTestId('exercise-done')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: tf('loggerGoTo', { name: 'Plank' }) }));
    expect(screen.getByRole('header', { name: 'Plank' })).toBeTruthy();
  });

  it('a warm-up leaves every planned set still to come', async () => {
    const { store, sessionId } = await chestDay(now(), offline);
    const instanceId = store.getSnapshot().data.sessions[0]!.instances[0]!.id;
    await store.logSet(sessionId, setInput(instanceId, { type: 'warmup' }), 0);
    await show(store, sessionId);
    expect(screen.getByText(tf('loggerSetN', { n: '4' }))).toBeTruthy();
    expect(screen.queryByText(tf('loggerSetN', { n: '5' }))).toBeNull();
  });

  it('a plan with no rule shows what to aim for, and up next counts its sets', async () => {
    const w = now();
    const { store, sessionId } = await chestDay(w, offline);
    await store.updateWorkout(sessionId, (s) => ({ ...s, instances: [...s.instances].reverse() }));
    await show(store, sessionId);
    expect(screen.queryByTestId('set-aim')).toBeNull();
    expect(screen.getByText('Bench · 3 sets')).toBeTruthy();
    fireEvent.press(screen.getByRole('radio', { name: 'Bench' }));
    expect(screen.getByText(tf('loggerAimRange', { min: '8', max: '10' }))).toBeTruthy();
  });

  it('empty: a workout with no exercises offers Add exercise, no Log set, and Finish waits for a set', async () => {
    const w = now();
    const store = w.open(offline);
    const sessionId = await store.startWorkout('Empty');
    const routes = await show(store, sessionId);
    expect(screen.getByText(t('loggerNoExercises'))).toBeTruthy();
    expect(screen.getByText(t('loggerChooseExercise'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: t('logSet') })).toBeNull();
    expect(screen.getByRole('button', { name: t('finishWorkout') })).toBeDisabled();
    expect(screen.getByText(t('loggerFinishNeedsSet'))).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: t('addExercise') }));
    expect(routes.toAddExercise).toHaveBeenCalled();
  });

  it('first exercise: the empty figures show a 0 to type over, and another exercise is one tap away', async () => {
    const w = now();
    const store = w.open(offline);
    const { sessionId } = await w.started(store);
    const routes = await show(store, sessionId);
    for (const label of ['Weight (kg)', t('loggerReps')]) {
      expect(screen.getByLabelText(label).props.value).toBe('');
      expect(screen.getByLabelText(label).props.placeholder).toBe('0');
    }
    // The 0 is only a hint: nothing was entered, so nothing can be logged.
    logSet();
    expect(await screen.findByText(t('loggerNeedWeight'))).toBeTruthy();
    expect(store.getSnapshot().data.sessions[0]?.sets).toHaveLength(0);
    fireEvent.press(screen.getByRole('button', { name: t('addExercise') }));
    expect(routes.toAddExercise).toHaveBeenCalledTimes(1);
  });

  it('pending: work saved on the device and not yet sent says so, never "synced"', async () => {
    const w = now();
    const { store, sessionId } = await chestDay(w, offline);
    await show(store, sessionId);
    expect(screen.getByTestId('sync-line-pending')).toBeTruthy();
    expect(screen.getByText(t('loggerSyncPending'))).toBeTruthy();
  });

  it('durable: right after Log set the set is on the device and the logged banner shows', async () => {
    const w = now();
    const { store, sessionId } = await chestDay(w, hanging);
    await show(store, sessionId);
    logSet();
    await waitFor(() => expect(screen.getByTestId('sync-line-durable')).toBeTruthy());
    expect(store.getSnapshot().data.sessions[0]?.sets).toHaveLength(1);
    expect(chip(1, '60 kg × 8')).not.toBeNull();
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith(t('setLogged'));
  });

  it('offline: a set logged with no network is kept and the line says it syncs on reconnect', async () => {
    const w = now();
    const { store, sessionId } = await chestDay(w, offline);
    await show(store, sessionId);
    logSet();
    await waitFor(() => expect(screen.getByTestId('sync-line-offline')).toBeTruthy());
    expect(screen.getByText(t('loggerSyncOffline'))).toBeTruthy();
    expect(store.getSnapshot().operations.filter((o) => o.kind === 'set.commit')).toHaveLength(1);
  });

  it('synced: once the server accepts the set, the line says synced', async () => {
    const w = now();
    const { store, sessionId } = await chestDay(w);
    await show(store, sessionId);
    logSet();
    await waitFor(() => expect(screen.getByTestId('sync-line-synced')).toBeTruthy());
    expect(w.server.setRows.size).toBe(1);
  });

  it('rejected: a set the server refuses is flagged for review, links to the sync centre, and Finish still works', async () => {
    const w = now();
    const { store, sessionId } = await chestDay(w);
    await act(async () => store.sync());
    w.server.failNext.push({ code: '22023', message: 'Required set values missing' });
    const routes = await show(store, sessionId);
    logSet();
    await waitFor(() => expect(screen.getByTestId('sync-line-review')).toBeTruthy());
    expect(screen.queryByText('Required set values missing')).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: t('loggerSyncReviewAction') }));
    expect(routes.toSync).toHaveBeenCalled();
    expect(screen.getByTestId('finish-review-note')).toBeTruthy();
    const finish = screen.getByRole('button', { name: t('finishWorkout') });
    expect(finish).not.toBeDisabled();
    fireEvent.press(finish);
    fireEvent.press(screen.getByRole('button', { name: t('finishSave') }));
    await waitFor(() => expect(screen.getByTestId('workout-complete')).toBeTruthy());
    expect(store.getSnapshot().data.sessions[0]?.status).toBe('completed');
    expect(screen.getByTestId('complete-provisional')).toBeTruthy();
  });

  it('names the field a set still needs, saves nothing, and goes quiet on the next edit', async () => {
    const w = now();
    const { store, sessionId } = await chestDay(w, offline);
    await show(store, sessionId);
    fireEvent.changeText(screen.getByLabelText(t('loggerReps')), '');
    logSet();
    expect(await screen.findByText(t('loggerNeedReps'))).toBeTruthy();
    expect(store.getSnapshot().data.sessions[0]?.sets).toHaveLength(0);
    expect(screen.getByLabelText('Weight (kg)').props.value).toBe('60');
    fireEvent.changeText(screen.getByLabelText(t('loggerReps')), '8');
    expect(screen.queryByText(t('loggerNeedReps'))).toBeNull();
  });

  it('a double tap on Log set saves exactly one set', async () => {
    const w = now();
    const { store, sessionId } = await chestDay(w, offline);
    await show(store, sessionId);
    logSet();
    logSet();
    await waitFor(() => expect(screen.getByTestId('sync-line-offline')).toBeTruthy());
    expect(store.getSnapshot().data.sessions[0]?.sets).toHaveLength(1);
  });

  it('rest: after a set the durable rest timer runs, moves by 15 s, and End rest returns to the pad', async () => {
    const w = now();
    const { store, sessionId } = await chestDay(w, offline);
    await show(store, sessionId);
    logSet();
    expect(await screen.findByTestId('rest-timer')).toBeTruthy();
    expect(screen.getByTestId('logged-banner')).toBeTruthy();
    expect(screen.getByText(tf('loggerSetLoggedTitle', { n: '1' }))).toBeTruthy();
    expect(screen.getByText(tf('loggerRestOf', { total: '2:00' }))).toBeTruthy();
    expect(screen.getByText(tf('loggerNextSet', { n: '2' }))).toBeTruthy();
    const deadline = () => Date.parse(store.getSnapshot().data.sessions[0]!.restDeadline!);
    const before = deadline();
    fireEvent.press(screen.getByRole('button', { name: t('loggerRestMore') }));
    await waitFor(() => expect(deadline()).toBe(before + 15_000));
    later(1_000);
    endRest();
    await waitFor(() => expect(screen.getByRole('button', { name: t('logSet') })).toBeTruthy());
    expect(store.getSnapshot().data.sessions[0]?.restDeadline).toBeNull();
    expect(screen.queryByTestId('rest-timer')).toBeNull();
  });

  it('a second tap while the first set is still being written does not call the store again', async () => {
    const w = now();
    const { store, sessionId } = await chestDay(w, offline);
    await show(store, sessionId);
    const write = jest.spyOn(store, 'logSet').mockImplementation(() => new Promise(() => {}));
    logSet();
    logSet();
    await act(async () => {});
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('a retry after a failed write is the same command: it reuses the mutation id', async () => {
    const w = now();
    const { store, sessionId } = await chestDay(w, offline);
    await show(store, sessionId);
    const write = jest
      .spyOn(store, 'logSet')
      .mockRejectedValueOnce(new Error('Storage full'))
      .mockResolvedValueOnce(undefined);
    logSet();
    expect(await screen.findByText(t('loggerSetNotSaved'))).toBeTruthy();
    logSet();
    await waitFor(() => expect(write).toHaveBeenCalledTimes(2));
    expect(write.mock.calls[1]?.[3]).toBe(write.mock.calls[0]?.[3]);
    expect(write.mock.calls[0]?.[3]).toEqual(expect.any(String));
  });

  it('a double tap on a superset logs one set: the second tap does not log the partner exercise', async () => {
    const w = now();
    const store = w.open(offline);
    const sessionId = await store.startWorkout('Superset day');
    const pair = w.uuid();
    await store.updateWorkout(sessionId, (s) => ({
      ...s,
      instances: [
        {
          id: w.uuid(),
          exercise: bench,
          prescription: { ...prescribed(w.uuid()), supersetId: pair },
          skipped: false,
        },
        {
          id: w.uuid(),
          exercise: bench,
          prescription: { ...prescribed(w.uuid()), supersetId: pair },
          skipped: false,
        },
      ],
    }));
    await show(store, sessionId);
    logSet();
    await waitFor(() => expect(store.getSnapshot().data.sessions[0]?.sets).toHaveLength(1));
    // No rest between partners, so the footer is Log set again, now for the partner, under the same finger.
    logSet();
    await act(async () => {});
    expect(store.getSnapshot().data.sessions[0]?.sets).toHaveLength(1);
  });

  it('the next set after the rest is a new command: a second set with its own mutation id', async () => {
    const w = now();
    const { store, sessionId } = await chestDay(w, offline);
    await show(store, sessionId);
    logSet();
    expect(await screen.findByTestId('rest-timer')).toBeTruthy();
    later(1_000);
    endRest();
    await waitFor(() => expect(screen.getByRole('button', { name: t('logSet') })).toBeTruthy());
    // A moment later, past the footer's double-tap window that End rest opened.
    w.clock.now += 2_000;
    later(3_000);
    fireEvent.press(
      screen.getByRole('button', { name: tf('loggerIncrease', { field: t('loggerReps') }) }),
    );
    logSet();
    await waitFor(() => expect(store.getSnapshot().data.sessions[0]?.sets).toHaveLength(2));
    const ids = store.getSnapshot().data.sessions[0]!.sets.map((x) => x.mutationId);
    expect(new Set(ids).size).toBe(2);
  });

  it('a second tap of a double tap on Log set does not end the rest that just began', async () => {
    const w = now();
    const { store, sessionId } = await chestDay(w, offline);
    await show(store, sessionId);
    logSet();
    expect(await screen.findByTestId('rest-timer')).toBeTruthy();
    // The footer is End rest now, under the same finger: an immediate second tap is the double tap.
    endRest();
    await act(async () => {});
    expect(screen.getByTestId('rest-timer')).toBeTruthy();
    expect(store.getSnapshot().data.sessions[0]?.restDeadline).not.toBeNull();
    later(1_000);
    endRest();
    // Settled with act rather than waitFor: waitFor's own polling reads the mocked Date.now.
    await act(async () => {});
    expect(screen.queryByTestId('rest-timer')).toBeNull();
    expect(store.getSnapshot().data.sessions[0]?.restDeadline).toBeNull();
  });

  it('a second tap of a double tap on End rest does not log a set', async () => {
    const w = now();
    const { store, sessionId } = await chestDay(w, offline);
    await show(store, sessionId);
    logSet();
    expect(await screen.findByTestId('rest-timer')).toBeTruthy();
    // Time passes for the store as well as the screen, so the store's own same-input guard does not mask the screen's.
    w.clock.now += 1_500;
    later(1_500);
    endRest();
    await act(async () => {});
    expect(screen.queryByTestId('rest-timer')).toBeNull();
    expect(store.getSnapshot().data.sessions[0]?.restDeadline).toBeNull();
    // The footer is Log set now, under the same finger: an immediate second tap is the double tap.
    logSet();
    await act(async () => {});
    expect(store.getSnapshot().data.sessions[0]?.sets.filter((s) => !s.deletedAt)).toHaveLength(1);
    expect(screen.queryByTestId('rest-timer')).toBeNull();
    w.clock.now += 3_000;
    later(4_500);
    logSet();
    // Settled with act rather than findBy: its polling reads the mocked Date.now.
    await act(async () => {});
    expect(store.getSnapshot().data.sessions[0]?.sets.filter((s) => !s.deletedAt)).toHaveLength(2);
    expect(screen.getByTestId('rest-timer')).toBeTruthy();
  });

  it('the footer ignores Log set for 999 ms after End rest and acts at 1000 ms', async () => {
    const w = now();
    const { store, sessionId } = await chestDay(w, offline);
    await show(store, sessionId);
    logSet();
    expect(await screen.findByTestId('rest-timer')).toBeTruthy();
    const t0 = Date.now() + 5_000;
    at(t0);
    endRest();
    await act(async () => {});
    expect(screen.queryByTestId('rest-timer')).toBeNull();
    w.clock.now += 5_000;
    const live = () => store.getSnapshot().data.sessions[0]?.sets.filter((s) => !s.deletedAt);
    // The window is one second (the store's own double-tap window), written out so a changed constant fails here.
    at(t0 + 999);
    logSet();
    await act(async () => {});
    expect(live()).toHaveLength(1);
    at(t0 + 1_000);
    logSet();
    await act(async () => {});
    expect(live()).toHaveLength(2);
  });

  it('a wall clock stepped backwards does not hold the footer: End rest still works', async () => {
    const w = now();
    const { store, sessionId } = await chestDay(w, offline);
    await show(store, sessionId);
    logSet();
    expect(await screen.findByTestId('rest-timer')).toBeTruthy();
    // The phone's clock is corrected back a minute (NTP, or the member changes it) right after the set.
    at(Date.now() - 60_000);
    endRest();
    await act(async () => {});
    expect(screen.queryByTestId('rest-timer')).toBeNull();
    expect(store.getSnapshot().data.sessions[0]?.restDeadline).toBeNull();
  });

  it('steps the weight and reps with the dial buttons', async () => {
    const w = now();
    const { store, sessionId } = await chestDay(w, offline);
    await show(store, sessionId);
    fireEvent.press(
      screen.getByRole('button', { name: tf('loggerIncrease', { field: t('loggerWeight') }) }),
    );
    fireEvent.press(
      screen.getByRole('button', { name: tf('loggerDecrease', { field: t('loggerReps') }) }),
    );
    expect(screen.getByLabelText('Weight (kg)').props.value).toBe('62.5');
    expect(screen.getByLabelText(t('loggerReps')).props.value).toBe('7');
  });

  it('shows every visible word in Hindi when the language is Hindi', async () => {
    setCurrentLocale('hi');
    const w = now();
    const { store, sessionId } = await chestDay(w, offline);
    await show(store, sessionId);
    expect(screen.getByRole('button', { name: t('logSet', 'hi') })).toBeTruthy();
    expect(screen.getByText(t('loggerSyncPending', 'hi'))).toBeTruthy();
    expect(screen.queryByText(t('logSet', 'en'))).toBeNull();
  });
});

describe('records and the finished workout', () => {
  async function withHistory() {
    const w = now();
    const historyId = w.uuid();
    const instanceId = w.uuid();
    w.server.sessions.set(historyId, {
      id: historyId,
      ownerId: '00000000-0000-4000-8000-000000000001',
      name: 'Chest day',
      programmeId: null,
      dayId: null,
      occurrenceId: null,
      startedAt: '2026-12-01T10:00:00.000Z',
      endedAt: '2026-12-01T11:00:00.000Z',
      timezone: 'Asia/Kolkata',
      localDate: '2026-12-01',
      status: 'completed',
      revision: 2,
      instances: [{ id: instanceId, exercise: bench, prescription: null, skipped: false }],
      sets: [
        {
          id: w.uuid(),
          mutationId: w.uuid(),
          instanceId,
          reps: 8,
          loadKg: 57.5,
          durationSeconds: null,
          distanceMetres: null,
          rpe: null,
          rir: null,
          type: 'working',
          notes: '',
          performedAt: '2026-12-01T10:10:00.000Z',
          revision: 1,
          deletedAt: null,
        },
      ],
      notes: '',
      pauses: [],
      restDeadline: null,
      deletedAt: null,
      syncState: 'synced',
    });
    const { store, sessionId } = await chestDay(w);
    await act(async () => store.sync());
    return { w, store, sessionId };
  }

  it('a second tap of a double tap on Log set does not dismiss the record celebration', async () => {
    const { store, sessionId } = await withHistory();
    await show(store, sessionId);
    logSet();
    const keepGoing = await screen.findByRole('button', { name: t('recordKeepGoing') });
    // Keep going sits where Log set was: an immediate second tap is the double tap.
    fireEvent.press(keepGoing);
    expect(screen.getByTestId('record-celebration')).toBeTruthy();
    later(1_000);
    fireEvent.press(screen.getByRole('button', { name: t('recordKeepGoing') }));
    expect(screen.queryByTestId('record-celebration')).toBeNull();
  });

  it('celebrates a real record once, provisionally, and never for the same set again', async () => {
    const { w, store, sessionId } = await withHistory();
    await show(store, sessionId);
    expect(
      screen.getByText(tf('loggerLastTimeOn', { value: '57.5 kg × 8', date: '1 Dec' })),
    ).toBeTruthy();
    logSet();
    const burst = await screen.findByTestId('record-celebration');
    expect(within(burst).getByText(t('recordNew').toLocaleUpperCase())).toBeTruthy();
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith(t('recordNew'));
    expect(AccessibilityInfo.announceForAccessibility).not.toHaveBeenCalledWith(t('setLogged'));
    later(1_000);
    fireEvent.press(screen.getByRole('button', { name: t('recordKeepGoing') }));
    expect(screen.queryByTestId('record-celebration')).toBeNull();
    // Same load again: equal is not a record, so the next set is only logged.
    jest.mocked(AccessibilityInfo.announceForAccessibility).mockClear();
    later(2_000);
    endRest();
    await waitFor(() => expect(screen.getByRole('button', { name: t('logSet') })).toBeTruthy());
    // Past the store's one-second double-tap window (and the footer's, opened by End rest), so the same values are a second set.
    w.clock.now += 2_000;
    later(4_000);
    logSet();
    await waitFor(() =>
      expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith(t('setLogged')),
    );
    expect(screen.queryByTestId('record-celebration')).toBeNull();
  });

  it('the finished workout shows its own four numbers, with the record it holds', async () => {
    const { store, sessionId } = await withHistory();
    await show(store, sessionId);
    logSet();
    const keepGoing = await screen.findByRole('button', { name: t('recordKeepGoing') });
    later(1_000);
    fireEvent.press(keepGoing);
    fireEvent.press(screen.getByRole('button', { name: t('finishWorkout') }));
    // One set of the planned three is logged, and the sheet says both.
    expect(screen.getByText(tf('finishCount', { sets: '1 set' }))).toBeTruthy();
    expect(screen.getByText(tf('finishLeft', { sets: '2 sets' }))).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: t('finishSave') }));
    const records = await screen.findByTestId('complete-records');
    expect(within(records).getByText('1')).toBeTruthy();
    expect(within(records).getByText('Bench')).toBeTruthy();
    // A normal set is not labelled, and nothing repeats its unit in jargon.
    expect(screen.getByText('Set 1 · 60 kg × 8')).toBeTruthy();
    expect(screen.getByText(t('completeVolume'))).toBeTruthy();
    expect(screen.queryByText('Plank')).toBeNull();
    // A long total ("1,23,237.5 kg") pushes its unit onto the next line instead of being cut off.
    const figures = screen.getAllByTestId('tile-figure');
    expect(figures).toHaveLength(4);
    for (const row of figures) expect(StyleSheet.flatten(row.props.style).flexWrap).toBe('wrap');
    expect(screen.getByText(tf('completeTitle', { name: 'Chest day' }))).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('complete-synced')).toBeTruthy());
  });

  it('finishing keeps the notes typed in the finish sheet (E-07), and an empty note stays empty', async () => {
    const { store, sessionId } = await withHistory();
    await show(store, sessionId);
    logSet();
    const keepGoing = await screen.findByRole('button', { name: t('recordKeepGoing') });
    later(1_000);
    fireEvent.press(keepGoing);
    fireEvent.press(screen.getByRole('button', { name: t('finishWorkout') }));
    fireEvent.changeText(screen.getByLabelText(t('finishNotes')), '  Left shoulder felt tight  ');
    fireEvent.press(screen.getByRole('button', { name: t('finishSave') }));
    await screen.findByTestId('workout-complete');
    expect(store.getSnapshot().data.sessions.find((x) => x.id === sessionId)?.notes).toBe(
      'Left shoulder felt tight',
    );
  });

  it('Discard in the more-actions sheet asks first, then discards instead of finishing', async () => {
    const { store, sessionId } = await withHistory();
    await show(store, sessionId);
    fireEvent.press(screen.getByRole('button', { name: t('loggerMoreActions') }));
    fireEvent.press(screen.getByText(t('discardWorkout')));
    expect(store.getSnapshot().data.sessions.find((x) => x.id === sessionId)?.status).toBe(
      'in_progress',
    );
    fireEvent.press(screen.getByRole('button', { name: t('discardWorkout') }));
    await waitFor(() =>
      expect(store.getSnapshot().data.sessions.find((x) => x.id === sessionId)?.status).toBe(
        'discarded',
      ),
    );
    expect(screen.queryByTestId('workout-complete')).toBeNull();
  });

  it('a discarded workout is not shown as a finished one', async () => {
    const w = now();
    const { store, sessionId } = await chestDay(w, offline);
    await store.finishWorkout(sessionId, true);
    expect(store.getSnapshot().data.sessions[0]?.status).toBe('discarded');
    await show(store, sessionId);
    expect(screen.queryByTestId('workout-complete')).toBeNull();
    expect(screen.getByText(t('notFound'))).toBeTruthy();
  });

  it('a workout that is not found says so', async () => {
    const w = now();
    const store = w.open(offline);
    await show(store, '00000000-0000-4000-8000-00000000dead');
    expect(screen.getByText(t('notFound'))).toBeTruthy();
  });
});
