import assert from 'node:assert/strict';
import test from 'node:test';
import { judgeCheckin } from './gym-checkin-judge.mjs';

// The judge of the check-in journeys: it decides whether the phone runs of AC08 and AC13 passed, so each way it can be wrong is pinned.
const MEMBER = 'member-1';
const FROM = Date.parse('2026-12-21T10:00:00Z');
const TO = Date.parse('2026-12-21T10:10:00Z');
const visit = (over = {}) => ({
  id: 'aaaaaaaa-0000',
  memberId: MEMBER,
  source: 'self',
  verification: 'unverified',
  locationBand: null,
  occurredAt: '2026-12-21T10:02:00Z',
  receivedAt: '2026-12-21T10:02:01Z',
  ...over,
});
const judge = (visits, want = {}) =>
  judgeCheckin({ count: 1, from: FROM, to: TO, ...want }, { visits, memberId: MEMBER });

test('one unverified self check-in inside the journey passes', () => {
  assert.deepEqual(judge([visit()]), []);
  assert.deepEqual(judge([visit({ locationBand: 'unknown' })]), []);
});

test('no check-in, two check-ins, or a check-in of another kind fails the count', () => {
  assert.match(judge([]).join(), /0 self check-in/);
  assert.match(judge([visit(), visit({ id: 'b' })]).join(), /2 self check-in/);
  assert.match(judge([visit(), visit({ id: 'c', source: 'staff' })]).join(), /not a self/);
  assert.deepEqual(judge([visit(), visit({ id: 'b' })], { count: null }), []);
});

test('a visit of another member is not counted', () => {
  assert.match(judge([visit({ memberId: 'other' })]).join(), /0 self check-in/);
});

test('the original time must be the scan time: outside the journey, or received before it was scanned, fails', () => {
  assert.match(judge([visit({ occurredAt: '2026-12-21T09:00:00Z' })]).join(), /original time/);
  assert.match(judge([visit({ occurredAt: '2026-12-21T10:20:00Z' })]).join(), /original time/);
  assert.match(
    judge([visit({ receivedAt: '2026-12-21T10:01:00Z' })]).join(),
    /received before it was scanned/,
  );
});

test('a check-in queued offline must be delivered later than it was scanned, with the scan time kept', () => {
  const late = visit({ receivedAt: '2026-12-21T10:02:20Z' });
  assert.deepEqual(judge([late], { minDelayMs: 15_000 }), []);
  assert.match(judge([visit()], { minDelayMs: 15_000 }).join(), /time was not kept/);
});

test('a band or a staff verification cannot come from the app, and no coordinate field may exist', () => {
  assert.match(judge([visit({ verification: 'self_verified' })]).join(), /expected unverified/);
  assert.match(judge([visit({ locationBand: 'inside' })]).join(), /location band is inside/);
  assert.match(judge([visit({ latitude: 12.9 })]).join(), /latitude/);
  assert.match(judge([visit({ coordinates: [1, 2] })]).join(), /coordinates/);
});
