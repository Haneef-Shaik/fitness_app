/**
 * SC-1 box 4: which review items can offer Keep mine. MB-3's review API (docs/evidence/MB-3/review-api.md §4):
 * `retryOperation` resends the operation unchanged, so it can only succeed when the cause was outside the
 * operation. A stale base or a reused id fails again in the same way, so offering Keep mine there would send
 * the member round in a circle.
 */
import { canKeepMine, reviewReason } from '../sync-review';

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
