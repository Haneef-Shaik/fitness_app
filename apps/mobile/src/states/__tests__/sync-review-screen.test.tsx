/**
 * SC-1 box 4 (unit part): a conflict from another device, or a set the server rejects, is listed in the
 * sync centre with Keep mine (where it can work) and Keep server, never blocks Finish, and clears once
 * decided. Real member store (MB-3) and a fake server; the sync screen is the one the app routes to.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { setInput, world } from '@/data/__tests__/outbox-world';
import type { MemberStore } from '@/data/member-store';
import { SyncScreen } from '@/features/settings/SyncScreen';
import { t } from '@/lib/i18n';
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
const reviewRow = () => screen.getByTestId(/^review-/);

describe('sync centre review (SC-1)', () => {
  it('a workout started while another device had one active: Keep mine after the other is finished, then it clears', async () => {
    const w = world();
    const store = w.open();
    mockStore = store;
    w.server.failNext.push({ code: '40001', message: 'Another workout is active' });
    const { sessionId, instanceId } = await w.started(store);
    await act(async () => store.logSet(sessionId, setInput(instanceId), 90));
    await act(async () => store.sync());
    expect(store.reviewItems()).toEqual([
      expect.objectContaining({ kind: 'session.create', status: 'conflict' }),
    ]);

    // Finish is never blocked: it is saved on this device, and only its sync waits for the review.
    await act(async () => store.finishWorkout(sessionId));
    expect(store.getSnapshot().data.sessions[0]?.status).toBe('completed');

    await renderKit(<SyncScreen />);
    const row = reviewRow();
    expect(within(row).getByText(t('syncReviewAnotherActive'))).toBeOnTheScreen();
    expect(within(row).getByRole('button', { name: t('syncKeepServer') })).toBeOnTheScreen();
    // The server's own message is for logs; the screen shows catalog copy only.
    expect(screen.queryByText('Another workout is active')).toBeNull();

    // The member finished the other workout on the other device; keeping theirs now sends it.
    fireEvent.press(within(row).getByRole('button', { name: t('syncKeepMine') }));
    await waitFor(() => expect(store.reviewItems()).toEqual([]));
    expect(screen.queryByTestId(/^review-/)).toBeNull();
    expect(store.getSnapshot().operations.every((o) => o.status === 'synced')).toBe(true);
    expect(w.server.sessions.get(sessionId)?.status).toBe('completed');
    expect(w.server.setRows.size).toBe(1);
  });

  it('a set edited on a workout that changed elsewhere: Keep server, confirmed first, and then the server copy wins', async () => {
    const w = world();
    const store = w.open();
    mockStore = store;
    const { sessionId, instanceId } = await w.started(store);
    await act(async () => store.logSet(sessionId, setInput(instanceId), 90));
    await act(async () => store.sync());
    const synced = store.getSnapshot().data.sessions.find((s) => s.id === sessionId)!.sets[0]!;
    // Another device changes the workout; this phone then edits the set on its old copy. A new set would merge on the
    // server (PRD 20.3, MB-3.merge), but an edit on a stale workout still needs review.
    w.server.bump(sessionId);
    await act(async () => store.editSet(sessionId, { ...synced, reps: synced.reps! + 2 }));
    await act(async () => store.sync());
    expect(store.reviewItems()).toEqual([
      expect.objectContaining({ kind: 'set.edit', status: 'conflict' }),
    ]);

    await renderKit(<SyncScreen />);
    const row = reviewRow();
    // SC-1.review: a stale edit now also offers Apply as correction (its own tests: sync-correction-screen.test.tsx).
    expect(within(row).getByText(t('syncReviewCorrectable'))).toBeOnTheScreen();
    expect(within(row).getByRole('button', { name: t('syncApplyCorrection') })).toBeOnTheScreen();
    expect(within(row).queryByText(t('syncReviewNoKeepMine'))).toBeNull();
    expect(within(row).queryByRole('button', { name: t('syncKeepMine') })).toBeNull();

    fireEvent.press(within(row).getByRole('button', { name: t('syncKeepServer') }));
    // Nothing is dropped until the member confirms.
    expect(store.reviewItems()).toHaveLength(1);
    fireEvent.press(screen.getByRole('button', { name: t('cancel') }));
    expect(store.reviewItems()).toHaveLength(1);
    fireEvent.press(within(reviewRow()).getByRole('button', { name: t('syncKeepServer') }));
    const dialog = screen.getByText(t('syncKeepServerBody'));
    expect(dialog).toBeOnTheScreen();
    fireEvent.press(screen.getAllByRole('button', { name: t('syncKeepServer') }).at(-1)!);
    await waitFor(() => expect(store.reviewItems()).toEqual([]));
    expect(screen.queryByTestId(/^review-/)).toBeNull();
    // The server's copy of the set wins: the local edit is gone.
    const kept = store.getSnapshot().data.sessions.find((s) => s.id === sessionId)?.sets;
    expect(kept?.map((x) => [x.id, x.reps])).toEqual([[synced.id, synced.reps]]);
    expect(w.server.setRows.get(synced.id)).toEqual(expect.objectContaining({ reps: synced.reps }));
  });

  it('a set the server rejects: Keep server clears it with a support reference and no server text', async () => {
    const w = world();
    const store = w.open();
    mockStore = store;
    const { sessionId, instanceId } = await w.started(store);
    await act(async () => store.sync());
    w.server.failNext.push({ code: '22023', message: 'Required set values missing' });
    await act(async () => store.logSet(sessionId, setInput(instanceId), 90));
    await act(async () => store.sync());

    await renderKit(<SyncScreen />);
    const row = reviewRow();
    expect(within(row).getByText(t('syncReviewRejected'))).toBeOnTheScreen();
    expect(within(row).queryByRole('button', { name: t('syncKeepMine') })).toBeNull();
    expect(words().join(' ')).not.toContain('Required set values missing');
    fireEvent.press(within(row).getByRole('button', { name: t('syncKeepServer') }));
    fireEvent.press(screen.getAllByRole('button', { name: t('syncKeepServer') }).at(-1)!);
    await waitFor(() => expect(store.reviewItems()).toEqual([]));
    expect(screen.getByRole('header', { name: t('emptySync') })).toBeOnTheScreen();
  });

  it('says so, and keeps the item, when a decision fails', async () => {
    const w = world();
    const store = w.open();
    mockStore = store;
    w.server.failNext.push({ code: '40001', message: 'Another workout is active' });
    await w.started(store);
    await act(async () => store.sync());
    await renderKit(<SyncScreen />);
    jest.spyOn(store, 'retryOperation').mockRejectedValueOnce(new Error('disk full'));
    fireEvent.press(within(reviewRow()).getByRole('button', { name: t('syncKeepMine') }));
    expect(await screen.findByText(t('syncReviewFailed'))).toBeOnTheScreen();
    expect(store.reviewItems()).toHaveLength(1);
    expect(words().join(' ')).not.toContain('disk full');
  });
});
