import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JOURNEY_API_URL } from './config.mjs';
import { seedRelink, WORKOUT_NAME } from './seed-relink.mjs';

const keys = {
  apiUrl: JOURNEY_API_URL,
  publishableKey: 'sb_publishable_p',
  secretKey: 'sb_secret_s',
};
const account = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'a@example.invalid',
  password: 'pw',
};
const prescription = { id: 'rx', exercise: { id: 'bench', name: 'Barbell bench press' }, sets: 3 };

/** A fake replay: records every call and answers the few reads the seed makes. */
function fakeReplay() {
  const calls = [];
  const send = async (url, init) => {
    const path = url.slice(JOURNEY_API_URL.length);
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ path, auth: init.headers.Authorization, body });
    const json = (value) => ({ ok: true, status: 200, text: async () => JSON.stringify(value) });
    if (path.startsWith('/auth/v1/token')) return json({ access_token: 'member-token' });
    if (path.startsWith('/rest/v1/programmes')) {
      const saved = calls.find((c) => c.body?.p_operation?.kind === 'day.save');
      return json([
        { days: [{ id: saved.body.p_operation.payload.day.id, exercises: [prescription] }] },
      ]);
    }
    if (path.startsWith('/rest/v1/schedule_occurrences?id=')) return json([{ revision: 4 }]);
    if (path === '/rest/v1/schedule_occurrences') return json(null);
    if (path.endsWith('apply_operation_v1')) return json({ revision: 7 });
    throw new Error(`unexpected ${path}`);
  };
  return { calls, send };
}

test('the relink member: a programme, two Missed planned days three days apart, one finished workout on the later one', async () => {
  const { calls, send } = fakeReplay();
  const seeded = await seedRelink(keys, account, { now: new Date('2026-12-19T06:00:00Z'), send });
  assert.equal(seeded.heldDate, '2026-12-17');
  assert.equal(seeded.targetDate, '2026-12-14');

  const operations = calls.filter((c) => c.body?.p_operation).map((c) => c.body.p_operation);
  assert.deepEqual(
    operations.map((o) => o.kind),
    [
      'programme.create',
      'day.save',
      'prescription.save',
      'session.create',
      'set.commit',
      'session.finish',
    ],
  );
  assert.ok(
    operations.every((o) => o.ownerId === account.id),
    "every command is the member's own",
  );
  assert.ok(
    calls.filter((c) => c.body?.p_operation).every((c) => c.auth === 'Bearer member-token'),
    "and goes out under the member's token",
  );

  const planned = calls.filter((c) => c.path === '/rest/v1/schedule_occurrences');
  assert.deepEqual(
    planned.map((c) => [c.body.local_date, c.body.status, c.body.owner_id, c.auth]),
    [
      ['2026-12-17', 'missed', account.id, 'Bearer sb_secret_s'],
      ['2026-12-14', 'missed', account.id, 'Bearer sb_secret_s'],
    ],
    'only the service role plans past days, and only these two',
  );

  const create = operations.find((o) => o.kind === 'session.create');
  assert.equal(create.payload.session.name, WORKOUT_NAME);
  assert.equal(create.payload.session.occurrenceId, seeded.held);
  assert.equal(create.payload.session.localDate, '2026-12-17');
  assert.equal(create.payload.occurrenceRevision, 4);
  assert.notEqual(seeded.held, seeded.target);
  assert.equal(operations.find((o) => o.kind === 'session.finish').payload.status, 'completed');
});

test('a replay other than the journey one is refused before anything is sent', async () => {
  await assert.rejects(
    seedRelink({ ...keys, apiUrl: 'http://127.0.0.1:55321' }, account, {
      send: async () => assert.fail('no call'),
    }),
    /refusing/,
  );
});
