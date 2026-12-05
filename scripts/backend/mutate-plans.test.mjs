import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MUTATIONS, runMutation } from './mutate-plans.mjs';

const fake = (overrides = {}) => {
  const calls = [];
  const mutation = {
    name: 'fake',
    suite: 'plans',
    expect: 'the named check',
    apply: () => calls.push('apply'),
    snapshot: () => 'original',
    restoreFrom: (original) => calls.push(`restore ${original}`),
    current: () => 'original',
    ...overrides,
  };
  return { mutation, calls };
};
const outcome = (status, lines = []) => ({ status, lines });

test('every mutation names its suite and the check that must catch it', () => {
  const names = MUTATIONS.map((mutation) => mutation.name);
  assert.equal(new Set(names).size, names.length, 'names are unique');
  assert.ok(MUTATIONS.length >= 30);
  for (const mutation of MUTATIONS) {
    assert.ok(['plans', 'schedule', 'snapshots', 'guards'].includes(mutation.suite), mutation.name);
    assert.ok(mutation.expect.length > 3, `${mutation.name} names no check`);
  }
});

test('a mutation counts as caught only when the named check fails', () => {
  const run = (results) => {
    const queue = [...results];
    return () => queue.shift();
  };
  const caught = runMutation(
    fake().mutation,
    'dir',
    run([outcome(1, ['not ok - the named check', '  boom']), outcome(0)]),
  );
  assert.deepEqual(
    [caught.caught, caught.restoredExactly, caught.greenAfterRestore],
    [true, true, true],
  );
  const wrongCheck = runMutation(
    fake().mutation,
    'dir',
    run([outcome(1, ['not ok - some other check']), outcome(0)]),
  );
  assert.equal(wrongCheck.caught, false, 'an unrelated failure is not a catch');
  const survived = runMutation(fake().mutation, 'dir', run([outcome(0), outcome(0)]));
  assert.equal(survived.caught, false, 'a mutation that nothing noticed');
});

test('the original is restored even when applying or running the mutation throws', () => {
  const broken = fake({
    apply: () => {
      throw new Error('the text to break is not there');
    },
  });
  const row = runMutation(broken.mutation, 'dir', () => outcome(0));
  assert.equal(row.caught, false);
  assert.match(row.problem, /not there/);
  assert.deepEqual(broken.calls, ['restore original']);
  const drifted = fake({ current: () => 'changed' });
  const driftRow = runMutation(drifted.mutation, 'dir', () =>
    outcome(1, ['not ok - the named check']),
  );
  assert.equal(driftRow.restoredExactly, false);
  assert.equal(driftRow.greenAfterRestore, false, 'no green claim when the restore is not exact');
});
