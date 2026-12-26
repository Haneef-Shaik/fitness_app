/** L-02b: the sync centre lists what waits to sync, with no raw server text or stack traces. */
import { fireEvent, screen } from '@testing-library/react-native';
import { formatDateTime, t } from '@/lib/i18n';
import { iconNames, renderKit, schemes, words } from '@/ui/__tests__/kit-harness';
import { SyncCentre, type SyncItem } from '../SyncCentre';
import { supportReference } from '../support-reference';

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

const ZONE = 'Asia/Kolkata';
const CREATED = '2026-12-05T04:00:00Z';
const item = (patch: Partial<SyncItem> & Pick<SyncItem, 'id' | 'kind' | 'status'>): SyncItem => ({
  createdAt: CREATED,
  ...patch,
});
const base = {
  syncing: false,
  offline: false,
  lastUpdated: null,
  timeZone: ZONE,
  onSync: () => {},
};

describe('SyncCentre', () => {
  it.each(schemes)('says everything is synced when nothing waits, in %s', async (scheme) => {
    await renderKit(<SyncCentre {...base} items={[]} />, { scheme });
    expect(
      screen.getByRole('header', { name: 'Everything is saved to your account.' }),
    ).toBeOnTheScreen();
    expect(iconNames()).toContain('check_circle');
  });

  it('lists each waiting change by plain name and time, never by its internal kind', async () => {
    await renderKit(
      <SyncCentre
        {...base}
        items={[
          item({ id: 'a', kind: 'set.commit', status: 'pending' }),
          item({ id: 'b', kind: 'session.finish', status: 'pending' }),
          item({ id: 'c', kind: 'programme.save', status: 'pending' }),
        ]}
      />,
    );
    expect(screen.getByText('Set')).toBeOnTheScreen();
    expect(screen.getByText('Workout')).toBeOnTheScreen();
    expect(screen.getByText('Plan')).toBeOnTheScreen();
    const drawn = words().join(' | ');
    expect(drawn).not.toMatch(/set\.commit|session\.finish|programme\.save/);
    expect(
      screen.getAllByText(
        new RegExp(`Saved on this device · still to upload.*${formatDateTime(CREATED, ZONE)}`),
      ),
    ).toHaveLength(3);
  });

  it('shows a rejected change as needing attention with a support reference, not the server’s words', async () => {
    const raw =
      'duplicate key value violates unique constraint "sets_pkey" at Object.run (/srv/app/pg.js:1:1)';
    await renderKit(
      <SyncCentre
        {...base}
        items={[item({ id: 'op-77', kind: 'set.edit', status: 'rejected', error: raw })]}
      />,
    );
    expect(screen.getByText(/Needs attention/)).toBeOnTheScreen();
    expect(screen.getByText(`Support reference: ${supportReference('op-77')}`)).toBeOnTheScreen();
    const drawn = words().join(' | ');
    expect(drawn).not.toContain('duplicate key');
    expect(drawn).not.toContain('sets_pkey');
    expect(drawn).not.toContain('pg.js');
    expect(iconNames()).toContain('error');
  });

  it('marks a conflict and opens its review only when the member presses the row', async () => {
    const review = jest.fn();
    await renderKit(
      <SyncCentre
        {...base}
        items={[item({ id: 'x', kind: 'set.edit', status: 'conflict' })]}
        onReview={review}
      />,
    );
    expect(screen.getByText(/Needs your choice/)).toBeOnTheScreen();
    expect(iconNames()).toContain('warning');
    expect(review).not.toHaveBeenCalled();
    fireEvent.press(screen.getByRole('button', { name: /Set, Needs your choice/ }));
    expect(review).toHaveBeenCalledWith('x');
  });

  it('makes only a conflict pressable, even when a review is offered for all', async () => {
    await renderKit(
      <SyncCentre
        {...base}
        onReview={() => {}}
        items={[
          item({ id: 'p', kind: 'set.commit', status: 'pending' }),
          item({ id: 'r', kind: 'set.edit', status: 'rejected' }),
          item({ id: 's', kind: 'set.edit', status: 'syncing' }),
        ]}
      />,
    );
    expect(screen.queryAllByRole('button', { name: /^Set,/ })).toHaveLength(0);
    expect(screen.getAllByText(/still to upload/)).toHaveLength(2);
  });

  it('names an unknown kind, and the keys every object has, as a plain change', async () => {
    await renderKit(
      <SyncCentre
        {...base}
        items={[
          item({ id: 'u', kind: 'weird.thing', status: 'pending' }),
          item({ id: 'c', kind: 'constructor', status: 'pending' }),
          item({ id: 'h', kind: '__proto__.x', status: 'pending' }),
        ]}
      />,
    );
    expect(screen.getAllByText('Change')).toHaveLength(3);
  });

  it('leaves out what has synced, and says all caught up when only synced items remain', async () => {
    const view = await renderKit(
      <SyncCentre
        {...base}
        items={[
          item({ id: 'a', kind: 'set.commit', status: 'synced' }),
          item({ id: 'b', kind: 'session.finish', status: 'pending' }),
        ]}
      />,
    );
    expect(screen.queryByText('Set')).toBeNull();
    expect(screen.getByText('Workout')).toBeOnTheScreen();
    view.unmount();
    await renderKit(
      <SyncCentre {...base} items={[item({ id: 'a', kind: 'set.commit', status: 'synced' })]} />,
    );
    expect(
      screen.getByRole('header', { name: 'Everything is saved to your account.' }),
    ).toBeOnTheScreen();
  });

  it('keeps the row, without a time, when its time cannot be read', async () => {
    await renderKit(
      <SyncCentre
        {...base}
        items={[item({ id: 'a', kind: 'set.commit', status: 'pending', createdAt: 'garbage' })]}
      />,
    );
    expect(screen.getByText('Set')).toBeOnTheScreen();
    expect(screen.getByText('Saved on this device · still to upload')).toBeOnTheScreen();
  });

  it('shows the offline notice once', async () => {
    await renderKit(<SyncCentre {...base} offline items={[]} />);
    expect(screen.getAllByText('You are offline')).toHaveLength(1);
    expect(screen.queryByText(/workout logging is available/i)).toBeNull();
  });

  it('uploads what waits when asked, and shows the button busy while it runs', async () => {
    const sync = jest.fn();
    const items = [item({ id: 'a', kind: 'set.commit', status: 'pending' })];
    const view = await renderKit(<SyncCentre {...base} items={items} onSync={sync} />);
    fireEvent.press(screen.getByRole('button', { name: 'Upload now' }));
    expect(sync).toHaveBeenCalledTimes(1);
    view.unmount();
    await renderKit(<SyncCentre {...base} items={items} syncing onSync={sync} />);
    expect(screen.getByRole('button', { name: 'Upload now' })).toBeBusy();
    fireEvent.press(screen.getByRole('button', { name: 'Upload now' }));
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it('offers a check, not an upload, when nothing waits', async () => {
    const sync = jest.fn();
    await renderKit(<SyncCentre {...base} items={[]} onSync={sync} />);
    expect(screen.queryByRole('button', { name: 'Upload now' })).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: 'Check again' }));
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it('says it is offline, keeps the list, and shows Last updated when it is known', async () => {
    await renderKit(
      <SyncCentre
        {...base}
        offline
        lastUpdated="2026-12-05T03:00:00Z"
        items={[item({ id: 'a', kind: 'set.commit', status: 'pending' })]}
      />,
    );
    expect(screen.getByText('You are offline')).toBeOnTheScreen();
    expect(screen.getByText(/Last updated/)).toBeOnTheScreen();
    expect(screen.getByText('Set')).toBeOnTheScreen();
  });

  it('is not offline-banner noise when online', async () => {
    await renderKit(<SyncCentre {...base} items={[]} />);
    expect(screen.queryByText('You are offline')).toBeNull();
  });

  describe('review choices (SC-1.review)', () => {
    const stale = item({
      id: 'e',
      kind: 'set.edit',
      status: 'conflict',
      error: 'Workout changed; review conflict',
    });

    it('offers Apply as correction beside Keep server for a stale set edit, and passes the id', async () => {
      const apply = jest.fn();
      await renderKit(
        <SyncCentre {...base} items={[stale]} onKeepServer={() => {}} onApplyCorrection={apply} />,
      );
      expect(screen.getByText(t('syncReviewCorrectable'))).toBeOnTheScreen();
      expect(screen.queryByText(t('syncReviewNoKeepMine'))).toBeNull();
      expect(screen.getByRole('button', { name: t('syncKeepServer') })).toBeOnTheScreen();
      fireEvent.press(screen.getByRole('button', { name: t('syncApplyCorrection') }));
      expect(apply).toHaveBeenCalledWith('e');
    });

    it('promises nothing it cannot do: without a handler it says only that the item changed, and Keep server is all there is', async () => {
      await renderKit(<SyncCentre {...base} items={[stale]} onKeepServer={() => {}} />);
      expect(screen.getByText(t('syncReviewChanged'))).toBeOnTheScreen();
      expect(screen.getByText(t('syncReviewNoKeepMine'))).toBeOnTheScreen();
      expect(screen.queryByRole('button', { name: t('syncApplyCorrection') })).toBeNull();
    });

    it('shows a refusal as its sentence with Keep server only, and no second hint', async () => {
      await renderKit(
        <SyncCentre
          {...base}
          items={[stale]}
          onKeepServer={() => {}}
          onApplyCorrection={() => {}}
          refusals={{ e: 'set-state', other: 'workout-closed' }}
        />,
      );
      expect(screen.getByText(t('syncRefusedSetState'))).toBeOnTheScreen();
      expect(screen.queryByText(t('syncReviewNoKeepMine'))).toBeNull();
      expect(screen.queryByRole('button', { name: t('syncApplyCorrection') })).toBeNull();
      expect(screen.getByRole('button', { name: t('syncKeepServer') })).toBeOnTheScreen();
    });

    it('does not offer it for a rejection, a set commit, or a stale item of another kind', async () => {
      await renderKit(
        <SyncCentre
          {...base}
          onKeepServer={() => {}}
          onApplyCorrection={() => {}}
          items={[
            item({ id: 'r', kind: 'set.edit', status: 'rejected', error: 'Workout changed' }),
            item({ id: 'c', kind: 'set.commit', status: 'conflict', error: 'Workout changed' }),
          ]}
        />,
      );
      expect(screen.queryByRole('button', { name: t('syncApplyCorrection') })).toBeNull();
    });

    it('shows the choice busy while it is in flight, and Keep server cannot be pressed meanwhile', async () => {
      const keep = jest.fn();
      await renderKit(
        <SyncCentre
          {...base}
          items={[stale]}
          onKeepServer={keep}
          onApplyCorrection={() => {}}
          busyIds={new Set(['e'])}
        />,
      );
      expect(screen.getByRole('button', { name: t('syncApplyCorrection') })).toBeBusy();
      fireEvent.press(screen.getByRole('button', { name: t('syncKeepServer') }));
      expect(keep).not.toHaveBeenCalled();
    });
  });
});
