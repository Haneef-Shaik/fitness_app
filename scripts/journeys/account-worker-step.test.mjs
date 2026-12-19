import assert from 'node:assert/strict';
import test from 'node:test';
import { run } from './steps/account-worker.mjs';

// The account worker step starts processes and reads the replay's database, so a bad argument must stop it before either.
const ACCOUNT = { id: '11111111-1111-4111-8111-111111111111' };
const base = { account: ACCOUNT, keys: { secretKey: 'k' }, state: { cleanups: [] } };

test('without the replay directory the step refuses to run', async () => {
  await assert.rejects(run({ ...base, args: { action: 'count', sets: 1 } }), /--stack-dir/);
});

test('an account id that is not a uuid is refused before any SQL is built from it', async () => {
  await assert.rejects(
    run({
      ...base,
      account: { id: "x'; drop table a; --" },
      stackDir: '/x',
      args: { action: 'count' },
    }),
    /not a member id/,
  );
});

test('a kill or finish must name export or erasure', async () => {
  await assert.rejects(
    run({ ...base, stackDir: '/x', args: { action: 'kill', name: 'a', kind: 'other' } }),
    /export or erasure/,
  );
});

test('finish checks the kind too, before it starts anything', async () => {
  await assert.rejects(
    run({ ...base, stackDir: '/x', args: { action: 'finish', name: 'a', kind: 'nope' } }),
    /export or erasure/,
  );
});
