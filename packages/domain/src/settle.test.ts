import assert from 'node:assert/strict';
import { test } from 'node:test';
import { settleOccurrences, type SettleOccurrence, type SettleSession } from './settle.ts';

const day = (id: string, over: Partial<SettleOccurrence> = {}): SettleOccurrence => ({
  id,
  status: 'pending',
  sessionId: null,
  ...over,
});
const workout = (over: Partial<SettleSession> = {}): SettleSession => ({
  id: 's1',
  occurrenceId: 'mon',
  status: 'completed',
  deletedAt: null,
  ...over,
});

test('a workout finished on the phone completes its planned day before the server answers', () => {
  assert.deepEqual(settleOccurrences([day('mon'), day('wed')], [workout()]), [
    day('mon', { status: 'completed', sessionId: 's1' }),
    day('wed'),
  ]);
});

test('a workout under way holds its day without completing it', () => {
  assert.deepEqual(settleOccurrences([day('mon')], [workout({ status: 'in_progress' })]), [
    day('mon', { sessionId: 's1' }),
  ]);
});

test('a day the server holds as started is completed once the phone has finished it', () => {
  assert.deepEqual(settleOccurrences([day('mon', { sessionId: 's1' })], [workout()]), [
    day('mon', { status: 'completed', sessionId: 's1' }),
  ]);
});

test('a workout deleted or discarded on the phone takes no day', () => {
  const days = [day('mon')];
  assert.equal(settleOccurrences(days, [workout({ deletedAt: '2026-10-12T00:00:00Z' })]), days);
  assert.equal(settleOccurrences(days, [workout({ status: 'discarded' })]), days);
});

test('a day the server holds stays held until the server lets it go', () => {
  const held = [day('mon', { status: 'completed', sessionId: 's1' })];
  assert.equal(settleOccurrences(held, [workout({ deletedAt: '2026-10-12T00:00:00Z' })]), held);
  assert.equal(settleOccurrences(held, [workout({ status: 'discarded' })]), held);
});

test('a workout moved to another day ticks one day, not two, until the server has moved it', () => {
  const days = [day('mon', { status: 'completed', sessionId: 's1' }), day('wed')];
  assert.equal(settleOccurrences(days, [workout({ occurrenceId: 'wed' })]), days);
});

test('never takes a cancelled day, nor one another workout holds', () => {
  const cancelled = day('mon', { status: 'cancelled' });
  const other = day('mon', { status: 'completed', sessionId: 'other' });
  assert.deepEqual(settleOccurrences([cancelled], [workout()]), [cancelled]);
  assert.deepEqual(settleOccurrences([other], [workout()]), [other]);
});

test('a workout that only shares the date completes nothing', () => {
  assert.deepEqual(settleOccurrences([day('mon')], [workout({ occurrenceId: null })]), [
    day('mon'),
  ]);
});

test('gives back the same array when there is nothing to fill in', () => {
  const days = [day('mon'), day('wed', { status: 'completed', sessionId: 's2' })];
  assert.equal(settleOccurrences(days, []), days);
  const done = [day('mon', { status: 'completed', sessionId: 's1' })];
  assert.equal(settleOccurrences(done, [workout()]), done);
});
