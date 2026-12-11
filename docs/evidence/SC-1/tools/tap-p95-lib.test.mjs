// node --test docs/evidence/SC-1/tools/tap-p95-lib.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TAG, parseLog, percentile, verdict } from './tap-p95-lib.mjs';

const line = (session, index, total, dispatch = 5) =>
  `${TAG} ${JSON.stringify({ session, index, touchToDurableMs: total, touchToHandlerMs: dispatch, handlerToDurableMs: total - dispatch })}`;
const run = (n, sessions, total = 30) => [
  `${TAG}_READY`,
  ...Array.from({ length: n }, (_, i) => line(`s${i % sessions}`, i, total)),
  `${TAG}_DONE ${JSON.stringify({ sessions, durableCommits: n })}`,
];

test('reads a complete run and judges it against the bar', () => {
  const { samples } = parseLog(run(200, 20).join('\n'));
  const v = verdict(samples);
  assert.equal(v.total.count, 200);
  assert.equal(v.sessions, 20);
  assert.ok(v.enough && v.under);
});

test('a p95 at the bar is over it', () => {
  const { samples } = parseLog(run(200, 20, 100).join('\n'));
  assert.equal(verdict(samples).under, false);
});

test('too few commits or sessions are not enough', () => {
  assert.equal(verdict(parseLog(run(199, 20).join('\n')).samples).enough, false);
  assert.equal(verdict(parseLog(run(200, 19).join('\n')).samples).enough, false);
});

test('refuses a run without its done line, an error, or a count the outbox does not match', () => {
  assert.throws(() => parseLog(run(10, 2).slice(0, -1).join('\n')), /done line/);
  assert.throws(() => parseLog([...run(10, 2), `${TAG}_ERROR boom`].join('\n')), /error/);
  const lines = run(10, 2);
  lines[lines.length - 1] = `${TAG}_DONE ${JSON.stringify({ sessions: 2, durableCommits: 11 })}`;
  assert.throws(() => parseLog(lines.join('\n')), /durable outbox/);
});

test('refuses clocks that disagree', () => {
  const lines = run(3, 1);
  lines[1] = line('s0', 0, 30, -4);
  assert.throws(() => parseLog(lines.join('\n')), /clock/);
});

test('nearest-rank percentile', () => {
  assert.equal(percentile([5, 1, 4, 2, 3], 50), 3);
  assert.equal(
    percentile(
      Array.from({ length: 100 }, (_, i) => i + 1),
      95,
    ),
    95,
  );
});
