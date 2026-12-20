import assert from 'node:assert/strict';
import test from 'node:test';
import { JOURNEY_PROJECT_ID } from './config.mjs';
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

test('a directory whose database container is not the journey replay is refused before anything is written', async () => {
  const open = () => ({
    container: 'supabase_db_fitlog_shared',
    psql: () => assert.fail('no SQL'),
  });
  await assert.rejects(
    run({ ...base, stackDir: '/x', open, args: { action: 'backdate' } }),
    /not the journey replay's database/,
  );
});

const replayDb = (stdout) => ({
  container: `supabase_db_${JOURNEY_PROJECT_ID}`,
  psql: () => ({ status: 0, stdout }),
});
const withState = async (fn) => {
  const state = { cleanups: [] };
  try {
    return await fn(state);
  } finally {
    for (const cleanup of state.cleanups) cleanup();
  }
};

test('an unknown action is refused, and the temporary directory is removed with the journey', async () =>
  withState(async (state) => {
    await assert.rejects(
      run({ ...base, state, stackDir: '/x', open: () => replayDb('[]'), args: { action: 'nope' } }),
      /unknown action/,
    );
    assert.equal(state.cleanups.length, 1);
  }));

test('count reports a problem when the set did not arrive, and when it arrived twice', async () =>
  withState(async (state) => {
    const none = await run({
      ...base,
      state,
      stackDir: '/x',
      open: () => replayDb('[{"v":"0"}]'),
      args: { action: 'count', sets: 1, waitMs: 50 },
    });
    assert.match(none.problems.join('\n'), /0 sets on the server, expected 1/);
    const twice = await run({
      ...base,
      state,
      stackDir: '/x',
      open: () => replayDb('[{"v":"2"}]'),
      args: { action: 'count', sets: 1, waitMs: 50 },
    });
    assert.match(twice.problems.join('\n'), /2 sets on the server, expected 1/);
    const once = await run({
      ...base,
      state,
      stackDir: '/x',
      open: () => replayDb('[{"v":"1"}]'),
      args: { action: 'count', sets: 1, waitMs: 50 },
    });
    assert.deepEqual(once.problems, []);
  }));
