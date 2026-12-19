/**
 * SC-1.review box 2 (unit part): a same-set conflict (a stale set edit or delete, a stale finish) offers Keep server and
 * Apply as correction through `store.applyAsCorrection` (MB-3.merge, docs/evidence/MB-3/review-api.md §4). It is confirmed
 * first, clears once decided, never blocks Finish, and when the store refuses it falls back to Keep server with a reason.
 * Real member store (MB-3) and the fake server of `outbox-world`; the sync screen is the one the app routes to.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { CorrectionRefusedError, type CorrectionRefusal } from '@/data/correction';
import { setInput, world } from '@/data/__tests__/outbox-world';
import type { MemberStore } from '@/data/member-store';
import { SyncScreen } from '@/features/settings/SyncScreen';
import { setCurrentLocale, t } from '@/lib/i18n';
import { renderKit, words } from '@/ui/__tests__/kit-harness';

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
jest.mock('expo-router', () => ({
  useRouter: () => ({ canGoBack: () => true, back: jest.fn(), replace: jest.fn() }),
}));
let mockStore: MemberStore | undefined;
jest.mock('@/data/MemberProvider', () => ({
  useMember: () => {
    const { useSyncExternalStore: use } = jest.requireActual<typeof import('react')>('react');
    if (!mockStore) throw new Error('Test store missing');
    const store = mockStore;
    const snapshot = use(store.subscribe, store.getSnapshot, store.getSnapshot);
    return { store, profile: store.profile, ...snapshot };
  },
}));

jest.setTimeout(30000); // a real store and a fake server per test: cold start under load
afterEach(() => setCurrentLocale('en'));

const reviewRow = () => screen.getByTestId(/^review-/);
const apply = () => within(reviewRow()).getByRole('button', { name: t('syncApplyCorrection') });
const confirm = () =>
  fireEvent.press(screen.getAllByRole('button', { name: t('syncApplyCorrection') }).at(-1)!);

/** One synced set; another device then moves the workout on (a revision bump), so the next change to that set is stale. */
async function staleWorld() {
  const w = world();
  const store = w.open();
  mockStore = store;
  const { sessionId, instanceId } = await w.started(store);
  await act(async () => store.logSet(sessionId, setInput(instanceId), 90));
  await act(async () => store.sync());
  const session = () => store.getSnapshot().data.sessions.find((s) => s.id === sessionId)!;
  const set = session().sets[0]!;
  w.server.bump(sessionId);
  return { w, store, sessionId, set, session };
}
const kinds = (store: MemberStore) => store.reviewItems().map((r) => [r.kind, r.status]);

describe('Apply as correction (SC-1.review)', () => {
  it('a stale set edit: both choices, confirmed first, then the member’s values land on the server and the item clears', async () => {
    const { w, store, sessionId, set } = await staleWorld();
    await act(async () => store.editSet(sessionId, { ...set, reps: set.reps! + 2 }));
    await act(async () => store.sync());
    expect(kinds(store)).toEqual([['set.edit', 'conflict']]);

    await renderKit(<SyncScreen />);
    const row = reviewRow();
    expect(within(row).getByText(t('syncReviewCorrectable'))).toBeOnTheScreen();
    expect(within(row).getByRole('button', { name: t('syncKeepServer') })).toBeOnTheScreen();
    expect(within(row).queryByRole('button', { name: t('syncKeepMine') })).toBeNull();
    expect(words().join(' ')).not.toContain('Workout changed');

    // Nothing is rewritten until the member confirms.
    fireEvent.press(apply());
    expect(screen.getByText(t('syncApplyCorrectionBody'))).toBeOnTheScreen();
    fireEvent.press(screen.getByRole('button', { name: t('cancel') }));
    expect(kinds(store)).toEqual([['set.edit', 'conflict']]);

    fireEvent.press(apply());
    confirm();
    await waitFor(() => expect(store.reviewItems()).toEqual([]));
    await waitFor(() => expect(screen.queryByTestId(/^review-/)).toBeNull());
    expect(screen.getByRole('header', { name: t('emptySync') })).toBeOnTheScreen();
    expect(store.getSnapshot().operations.every((o) => o.status === 'synced')).toBe(true);
    expect(w.server.setRows.get(set.id)).toEqual(expect.objectContaining({ reps: set.reps! + 2 }));
  });

  it('a stale set delete: Apply as correction deletes the set on the server', async () => {
    const { w, store, sessionId, set } = await staleWorld();
    await act(async () => store.deleteSet(sessionId, set.id));
    await act(async () => store.sync());
    expect(kinds(store)).toEqual([['set.delete', 'conflict']]);
    await renderKit(<SyncScreen />);
    fireEvent.press(apply());
    confirm();
    await waitFor(() => expect(store.reviewItems()).toEqual([]));
    expect(w.server.setRows.get(set.id)).toEqual(
      expect.objectContaining({ deletedAt: expect.any(String) }),
    );
  });

  it('a stale finish: Finish is never blocked, and Apply as correction sends it', async () => {
    const { w, store, sessionId, session } = await staleWorld();
    await act(async () => store.finishWorkout(sessionId));
    // Saved on this device at once; only its sync waits for the review.
    expect(session().status).toBe('completed');
    await act(async () => store.sync());
    expect(kinds(store)).toEqual([['session.finish', 'conflict']]);
    expect(session().status).toBe('completed');
    expect(w.server.sessions.get(sessionId)?.status).toBe('in_progress');

    await renderKit(<SyncScreen />);
    fireEvent.press(apply());
    confirm();
    await waitFor(() => expect(store.reviewItems()).toEqual([]));
    await waitFor(() => expect(w.server.sessions.get(sessionId)?.status).toBe('completed'));
    expect(store.getSnapshot().operations.every((o) => o.status === 'synced')).toBe(true);
  });

  it('Keep server stays available beside it and still drops the local change', async () => {
    const { store, sessionId, set } = await staleWorld();
    await act(async () => store.editSet(sessionId, { ...set, reps: set.reps! + 1 }));
    await act(async () => store.sync());
    await renderKit(<SyncScreen />);
    fireEvent.press(within(reviewRow()).getByRole('button', { name: t('syncKeepServer') }));
    expect(screen.getByText(t('syncKeepServerBody'))).toBeOnTheScreen();
    fireEvent.press(screen.getAllByRole('button', { name: t('syncKeepServer') }).at(-1)!);
    await waitFor(() => expect(store.reviewItems()).toEqual([]));
  });

  it('is pressed once: a second press while the correction is in flight does nothing', async () => {
    const { store, sessionId, set } = await staleWorld();
    await act(async () => store.editSet(sessionId, { ...set, reps: set.reps! + 2 }));
    await act(async () => store.sync());
    let release: () => void = () => {};
    const spy = jest.spyOn(store, 'applyAsCorrection').mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    await renderKit(<SyncScreen />);
    fireEvent.press(apply());
    confirm();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(apply()).toBeBusy();
    fireEvent.press(apply());
    expect(screen.queryByText(t('syncApplyCorrectionBody'))).toBeNull();
    expect(spy).toHaveBeenCalledTimes(1);
    await act(async () => release());
  });

  it.each<[CorrectionRefusal, string]>([
    ['unsupported', 'syncRefusedOther'],
    ['not-stale', 'syncRefusedOther'],
    ['workout-missing', 'syncRefusedWorkoutMissing'],
    ['workout-closed', 'syncRefusedWorkoutClosed'],
    ['set-missing', 'syncRefusedSetMissing'],
    ['set-state', 'syncRefusedSetState'],
  ])(
    'when the store refuses (%s): Keep server only, with the reason, and no crash',
    async (reason, key) => {
      const { store, sessionId, set } = await staleWorld();
      await act(async () => store.editSet(sessionId, { ...set, reps: set.reps! + 2 }));
      await act(async () => store.sync());
      jest
        .spyOn(store, 'applyAsCorrection')
        .mockRejectedValueOnce(new CorrectionRefusedError(reason));
      await renderKit(<SyncScreen />);
      fireEvent.press(apply());
      confirm();
      const row = await screen.findByTestId(/^review-/);
      await waitFor(() =>
        expect(within(row).getByText(t(key as Parameters<typeof t>[0]))).toBeOnTheScreen(),
      );
      expect(within(row).queryByRole('button', { name: t('syncApplyCorrection') })).toBeNull();
      expect(within(row).getByRole('button', { name: t('syncKeepServer') })).toBeOnTheScreen();
      expect(screen.queryByText(t('syncReviewFailed'))).toBeNull();
      expect(words().join(' ')).not.toMatch(
        /workout-closed|set-state|CorrectionRefused|Keep server only:/,
      );
      expect(kinds(store)).toEqual([['set.edit', 'conflict']]);
    },
  );

  type World = Awaited<ReturnType<typeof staleWorld>>;
  const serverEdit = (
    ctx: World,
    change: (s: World['session'] extends () => infer S ? S : never) => unknown,
  ) => {
    const held = ctx.w.server.sessions.get(ctx.sessionId)!;
    ctx.w.server.sessions.set(ctx.sessionId, change(held) as typeof held);
  };
  it.each<[string, 'edit' | 'finish', string, (ctx: World) => void]>([
    [
      'the workout was finished on the server',
      'finish',
      'syncRefusedWorkoutClosed',
      (ctx) => serverEdit(ctx, (s) => ({ ...s, status: 'completed', revision: s.revision + 1 })),
    ],
    [
      'the server has no such workout',
      'edit',
      'syncRefusedWorkoutMissing',
      (ctx) => void ctx.w.server.sessions.delete(ctx.sessionId),
    ],
    [
      'the server has no such set',
      'edit',
      'syncRefusedSetMissing',
      (ctx) => serverEdit(ctx, (s) => ({ ...s, sets: [] })),
    ],
    [
      'the server already deleted the set',
      'edit',
      'syncRefusedSetState',
      (ctx) =>
        serverEdit(ctx, (s) => ({
          ...s,
          sets: s.sets.map((x) => ({ ...x, deletedAt: '2026-12-05T10:00:00Z' })),
        })),
    ],
  ])('the real refusal, from what the server holds now: %s', async (_name, kind, key, change) => {
    const ctx = await staleWorld();
    const { store, sessionId, set } = ctx;
    if (kind === 'edit') await act(async () => store.editSet(sessionId, { ...set, reps: 12 }));
    else await act(async () => store.finishWorkout(sessionId));
    await act(async () => store.sync());
    change(ctx);
    await renderKit(<SyncScreen />);
    fireEvent.press(apply());
    confirm();
    await waitFor(() =>
      expect(within(reviewRow()).getByText(t(key as Parameters<typeof t>[0]))).toBeOnTheScreen(),
    );
    expect(
      within(reviewRow()).queryByRole('button', { name: t('syncApplyCorrection') }),
    ).toBeNull();
    expect(store.reviewItems()).toHaveLength(1);
    // Keep server is still the way out, and it clears the item.
    fireEvent.press(within(reviewRow()).getByRole('button', { name: t('syncKeepServer') }));
    fireEvent.press(screen.getAllByRole('button', { name: t('syncKeepServer') }).at(-1)!);
    await waitFor(() => expect(store.reviewItems()).toEqual([]));
  });

  it('a failure that is not a refusal (offline) says the choice failed, keeps the button and the item', async () => {
    const { store, sessionId, set } = await staleWorld();
    await act(async () => store.editSet(sessionId, { ...set, reps: set.reps! + 2 }));
    await act(async () => store.sync());
    jest
      .spyOn(store, 'applyAsCorrection')
      .mockRejectedValueOnce(new Error('Network request failed'));
    await renderKit(<SyncScreen />);
    fireEvent.press(apply());
    confirm();
    expect(await screen.findByText(t('syncReviewFailed'))).toBeOnTheScreen();
    expect(apply()).toBeOnTheScreen();
    expect(apply()).not.toBeBusy();
    expect(kinds(store)).toEqual([['set.edit', 'conflict']]);
    expect(words().join(' ')).not.toContain('Network request failed');
  });

  it('is entirely in Hindi when the language is Hindi', async () => {
    setCurrentLocale('hi');
    const { store, sessionId, set } = await staleWorld();
    await act(async () => store.editSet(sessionId, { ...set, reps: set.reps! + 2 }));
    await act(async () => store.sync());
    await renderKit(<SyncScreen />);
    expect(screen.getByRole('button', { name: t('syncApplyCorrection', 'hi') })).toBeOnTheScreen();
    expect(screen.getByText(t('syncReviewCorrectable', 'hi'))).toBeOnTheScreen();
    expect(screen.queryByText(t('syncApplyCorrection', 'en'))).toBeNull();
    expect(t('syncApplyCorrection', 'hi')).not.toBe(t('syncApplyCorrection', 'en'));
  });
});
