import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JOURNEY_API_URL } from './config.mjs';
import { SETUP_STEPS, accountFor, seeder } from './seed.mjs';
import { readServer } from './verify-server.mjs';

const keys = {
  apiUrl: JOURNEY_API_URL,
  publishableKey: 'sb_publishable_p',
  secretKey: 'sb_secret_s',
};

test('seeding refuses any API but the journey replay', () => {
  assert.throws(() => seeder({ ...keys, apiUrl: 'http://127.0.0.1:55321' }), /refusing/);
  assert.throws(() => seeder({ ...keys, apiUrl: 'https://abc.supabase.co' }), /refusing/);
});

test('a run account is a reserved .invalid address with a letters-and-digits password', () => {
  const { email, password } = accountFor('a1b2c3d4', 'ac14');
  assert.equal(email, 'qa11-ac14-a1b2c3d4@example.invalid');
  assert.match(password, /^[A-Za-z0-9]{30,}$/);
  assert.notEqual(accountFor('a1b2c3d4', 'ac14').password, password);
  assert.throws(() => accountFor('a b', 'x'), /plain/);
});

test('an adult account is created, activated and taken through every setup step, with the right keys', async () => {
  const calls = [];
  const send = async (url, init) => {
    const path = url.slice(JOURNEY_API_URL.length);
    calls.push({ path, apikey: init.headers.apikey, body: init.body && JSON.parse(init.body) });
    const reply = path.startsWith('/auth/v1/admin/users')
      ? { id: '11111111-1111-4111-8111-111111111111' }
      : path.startsWith('/auth/v1/token')
        ? { access_token: 'member-token' }
        : path.endsWith('save_setup_step_v1')
          ? {
              setup_step:
                calls.filter((c) => c.path.endsWith('save_setup_step_v1')).length ===
                SETUP_STEPS.length
                  ? 'done'
                  : 'x',
            }
          : {};
    return new Response(JSON.stringify(reply), { status: 200 });
  };
  const account = await seeder(keys, send).adult('run1', 'ac01');
  assert.equal(account.id, '11111111-1111-4111-8111-111111111111');
  assert.equal(calls[0].apikey, 'sb_secret_s', 'only the admin call uses the secret key');
  assert.ok(calls.slice(1).every((c) => c.apikey === 'sb_publishable_p'));
  assert.equal(calls[2].body.p_dob, '1995-01-01', 'an adult date of birth');
  assert.deepEqual(
    calls.filter((c) => c.path.endsWith('save_setup_step_v1')).map((c) => c.body.p_step),
    SETUP_STEPS.map(([step]) => step),
  );
});

test('a failed call stops the seed with its status, and setup that does not reach done is refused', async () => {
  const failing = async () => new Response('{"message":"no"}', { status: 422 });
  await assert.rejects(seeder(keys, failing).adult('run2'), /failed with 422/);
  const stuck = async (url) =>
    new Response(
      JSON.stringify(
        url.includes('admin')
          ? { id: 'x' }
          : url.includes('token')
            ? { access_token: 't' }
            : { setup_step: 'body' },
      ),
      { status: 200 },
    );
  await assert.rejects(seeder(keys, stuck).adult('run3'), /not done/);
});

test('the server read takes a uuid owner id only and uses the secret key', async () => {
  await assert.rejects(readServer(keys, 'x&select=*'), /uuid/);
  await assert.rejects(
    readServer(
      { ...keys, apiUrl: 'http://127.0.0.1:55321' },
      '11111111-1111-4111-8111-111111111111',
    ),
    /refusing/,
  );
  const failing = async () => new Response('[]', { status: 503 });
  await assert.rejects(
    readServer(keys, '11111111-1111-4111-8111-111111111111', failing),
    /failed with 503/,
  );
  const seen = [];
  const send = async (url, init) => {
    seen.push({ url, key: init.headers.apikey });
    return new Response('[]', { status: 200 });
  };
  const read = await readServer(keys, '11111111-1111-4111-8111-111111111111', send);
  assert.deepEqual(read, {
    sessions: [],
    sets: [],
    occurrences: [],
    bodyEntries: [],
    goals: [],
    mealItems: [],
    profiles: [],
    exercises: [],
    foods: [],
  });
  assert.equal(
    seen.length,
    9,
    'sessions, sets, planned days, body entries, goals, meals, profile, exercises, foods',
  );
  assert.ok(seen.some((s) => s.url.includes('/profiles?id=eq.11111111')));
  assert.ok(seen.some((s) => s.url.includes('/schedule_occurrences?owner_id=eq.1111')));
  // every read is scoped to the member (the tenant guard), and the AC15 and AC29 checks read these columns
  const owner = (path) => seen.find((s) => s.url.includes(path)).url;
  assert.ok(owner('/exercises?').includes('owner_id=eq.11111111'));
  assert.ok(owner('/foods?').includes('owner_id=eq.11111111'));
  assert.ok(owner('/workout_sessions?').includes('instances'));
  assert.ok(owner('/meal_items?').includes('food_id,food_version'));
  assert.ok(seen.every((s) => s.key === 'sb_secret_s' && s.url.startsWith(JOURNEY_API_URL)));
});
