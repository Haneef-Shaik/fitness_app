/**
 * SC-1 box 4: which review items can offer Keep mine. MB-3's review API (docs/evidence/MB-3/review-api.md §4):
 * `retryOperation` resends the operation unchanged, so it can only succeed when the cause was outside the
 * operation. A stale base or a reused id fails again in the same way, so offering Keep mine there would send
 * the member round in a circle.
 */
import { t } from '@/lib/i18n';
import { canApplyCorrection, canKeepMine, refusalCopy, reviewReason } from '../sync-review';

const item = (kind: string, status: 'conflict' | 'rejected', error: string | null) => ({
  id: 'op',
  kind,
  status,
  error,
});

describe('sync review policy', () => {
  it('offers Keep mine for a second workout refused while another is active', () => {
    const second = item('session.create', 'conflict', 'Another workout is active');
    expect(canKeepMine(second)).toBe(true);
    expect(reviewReason(second)).toBe('anotherActive');
  });

  it('offers only Keep server for a stale base, a reused id or a closed workout', () => {
    for (const error of [
      'Workout changed; review conflict',
      'Operation ID reused with different input',
      'Workout is no longer active',
      null,
    ]) {
      const stale = item('set.commit', 'conflict', error);
      expect(canKeepMine(stale)).toBe(false);
      expect(reviewReason(stale)).toBe('changed');
    }
  });

  it('offers only Keep server for a rejection, which would be refused again', () => {
    const rejected = item('set.commit', 'rejected', 'Required set values missing');
    expect(canKeepMine(rejected)).toBe(false);
    expect(reviewReason(rejected)).toBe('rejected');
  });

  it('never trusts the message alone: Another workout is active on a set is not a start', () => {
    expect(canKeepMine(item('set.commit', 'conflict', 'Another workout is active'))).toBe(false);
    expect(canKeepMine(item('session.create', 'rejected', 'Another workout is active'))).toBe(
      false,
    );
  });
});

describe('apply as correction policy (SC-1.review, MB-3.merge)', () => {
  it.each(['set.edit', 'set.delete', 'session.finish', 'session.update'])(
    'offers it for a %s refused because its base was stale',
    (kind) => {
      for (const error of ['Workout changed; review conflict', 'Set changed']) {
        const stale = item(kind, 'conflict', error);
        expect(canApplyCorrection(stale)).toBe(true);
        expect(reviewReason(stale)).toBe('correctable');
        // Keep mine (a resend as it is) stays for the cause outside the operation only.
        expect(canKeepMine(stale)).toBe(false);
      }
    },
  );

  it('does not offer it where the store would refuse or the server would refuse again', () => {
    const cases: [string, 'conflict' | 'rejected', string | null][] = [
      ['set.commit', 'conflict', 'Workout changed; review conflict'],
      ['set.restore', 'conflict', 'Set changed or undo window expired'],
      ['session.create', 'conflict', 'Workout changed'],
      ['set.edit', 'conflict', 'Workout is no longer active'],
      ['session.finish', 'conflict', 'Operation ID reused with different input'],
      ['session.finish', 'conflict', null],
      ['set.edit', 'rejected', 'Workout changed'],
      ['programme.save', 'conflict', 'Workout changed'],
    ];
    for (const [kind, status, error] of cases) {
      expect([kind, canApplyCorrection(item(kind, status, error))]).toEqual([kind, false]);
    }
  });

  it('gives every refusal the store can raise a sentence, never the raw reason', () => {
    const reasons = [
      'unsupported',
      'not-stale',
      'workout-missing',
      'workout-closed',
      'set-missing',
      'set-state',
    ] as const;
    const keys = reasons.map((reason) => refusalCopy(reason));
    for (const key of keys) {
      expect(t(key)).not.toMatch(/workout-|set-|unsupported|not-stale/);
      expect(t(key).length).toBeGreaterThan(20);
    }
    expect(new Set(keys).size).toBeGreaterThanOrEqual(5);
  });
});
