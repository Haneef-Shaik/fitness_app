import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { registerStandIn } from '../backend/register-standin.mjs';
import { probeRegister } from './register-probe.mjs';
import {
  eraseCheck,
  exportCheck,
  main,
  readiness,
  setRegister,
  setWake,
} from './deletion-setup.mjs';

// Account deletion on staging needs two settings: the Vault secrets that let the database wake worker-v1, and the
// write-once register. No test reaches a project or a real store: the APIs are fakes and the store is the local stand-in.
const REF = 'stagingrefabcdefghij';
const ENV = {
  SUPABASE_ACCESS_TOKEN: 'sbp_fake_access_token_value_123456',
  SUPABASE_STAGING_PROJECT_REF: REF,
  SUPABASE_STAGING_DB_PASSWORD: 'fake-db-password-value-123456',
};
const jwt = (role) =>
  ['{"alg":"HS256"}', JSON.stringify({ role })]
    .map((part) => Buffer.from(part).toString('base64url'))
    .concat('c2lnbmF0dXJl')
    .join('.');
const SERVICE = jwt('service_role');
const STORE = {
  TOMBSTONE_S3_REGION: 'ap-south-1',
  TOMBSTONE_S3_ACCESS_KEY_ID: 'AKIAFAKEFAKEFAKE',
  TOMBSTONE_S3_SECRET_ACCESS_KEY: 'fake-store-secret-value-123456',
};
let store;
before(async () => (store = await registerStandIn()));
after(() => store.close());

/** A fake Management API: `answers` maps a word in the query to its rows. */
function project({ name = 'fitness_log_staging', key = SERVICE, secrets = [], answers = {} } = {}) {
  const calls = [];
  const reply = (data, ok = true, status = 200) => ({ ok, status, json: async () => data });
  const api = async (path, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ path, method: init.method ?? 'GET', body });
    if (path.endsWith('/api-keys?reveal=true'))
      return reply([{ name: 'service_role', api_key: key }]);
    if (path.endsWith('/secrets') && init.method === 'POST') return reply(null, true, 201);
    if (path.endsWith('/secrets')) return reply(secrets.map((secret) => ({ name: secret })));
    if (path.endsWith('/database/query')) {
      const match = Object.keys(answers).find((word) => body.query.includes(word));
      return match ? reply(answers[match]) : reply({ message: `leak ${SERVICE}` }, false, 400);
    }
    return reply({ name });
  };
  return { api, calls };
}
const collect = () => {
  const lines = [];
  return { write: (text) => lines.push(text), text: () => lines.join('') };
};

test('setWake stores the worker address and the service-role token, and prints neither', async () => {
  const done = [
    { name: 'ai_worker_url', done: true },
    { name: 'ai_worker_key', done: true },
  ];
  const { api, calls } = project({ answers: { 'vault.create_secret': done } });
  const out = collect();
  await setWake({ env: ENV, api, write: out.write });
  const { query, parameters, read_only: readOnly } = calls.at(-1).body;
  assert.deepEqual(parameters, [`https://${REF}.supabase.co/functions/v1/worker-v1`, SERVICE]);
  assert.ok(query.includes('vault.update_secret'));
  // Bound, not written into the statement: Postgres logs the text of a statement that fails.
  assert.ok(!query.includes(SERVICE));
  assert.equal(readOnly, false);
  assert.ok(!out.text().includes(SERVICE));
});

test('setWake refuses another project, a key the worker would refuse, and an answer without both names', async () => {
  const wrong = project({ name: 'fitness_log_production' });
  await assert.rejects(
    setWake({ env: ENV, api: wrong.api, write() {} }),
    /not the staging project/,
  );
  assert.equal(wrong.calls.length, 1);
  for (const key of ['sb_secret_abcdefghijklmnop', jwt('anon'), undefined, `${SERVICE}'; drop`]) {
    const { api, calls } = project({ key: key ?? null });
    await assert.rejects(setWake({ env: ENV, api, write() {} }), /service_role token/);
    assert.ok(calls.every(({ path }) => !path.endsWith('/database/query')));
  }
  const half = project({
    answers: {
      'vault.create_secret': [
        { name: 'ai_worker_url', done: true },
        { name: 'ai_worker_key', done: false },
      ],
    },
  });
  await assert.rejects(setWake({ env: ENV, api: half.api, write() {} }), /did not confirm/);
});

test('a refused query is reported by its status, never by its text, which can quote a secret', async () => {
  const { api } = project();
  await assert.rejects(setWake({ env: ENV, api, write() {} }), (error) => {
    assert.match(error.message, /status 400/);
    return !error.message.includes(SERVICE);
  });
});

test('probeRegister passes a store that keeps the rules, and leaves one short-lived entry', async () => {
  const result = await probeRegister({ url: store.url, send: (url, init) => fetch(url, init) });
  assert.deepEqual(result.failed, []);
  assert.equal(result.passed.length, 7);
  // Under its own prefix, so a restore never reads a test entry as a deleted account.
  assert.ok(
    store.requests.some(({ path }) => /^\/register\/probe\/[0-9a-f-]{36}\.json$/.test(path)),
  );
});

test('probeRegister names each rule that a store breaks', async () => {
  const lax = (rule) => async (url, init) => {
    const { method, headers = {} } = init;
    const listing = method === 'GET' && url.includes('list-type');
    const broken = {
      overwrite: method === 'PUT' && !headers['if-none-match'] && !url.includes('?'),
      read: method === 'GET' && !listing,
      list: listing,
      delete: method === 'DELETE',
    }[rule];
    return broken ? { status: 200 } : fetch(url, init);
  };
  for (const rule of ['overwrite', 'read', 'list', 'delete']) {
    const { failed } = await probeRegister({ url: store.url, send: lax(rule) });
    assert.equal(failed.length, 1, rule);
    assert.match(failed[0], new RegExp(rule));
  }
  const shortens = async (url, init) => {
    const response = await fetch(url, init);
    return url.includes('?retention') ? { status: 200 } : response;
  };
  assert.match((await probeRegister({ url: store.url, send: shortens })).failed.join(), /shorten/);
});

test('a refusal counts only when it is one: a store error does not prove a rule', async () => {
  const flaky = async (url, init) =>
    init.method === 'DELETE' ? { status: 503 } : fetch(url, init);
  const { failed } = await probeRegister({ url: store.url, send: flaky });
  assert.match(failed.join(), /delete.*503/);
});

test('a 403 for a bad signature proves nothing, and neither does no answer', async () => {
  const unsigned = async (url, init) =>
    init.method === 'GET'
      ? { status: 403, text: async () => '<Error><Code>SignatureDoesNotMatch</Code></Error>' }
      : fetch(url, init);
  const { failed } = await probeRegister({ url: store.url, send: unsigned });
  assert.equal(failed.length, 2);
  assert.match(failed.join(), /SignatureDoesNotMatch/);
  const silent = async (url, init) =>
    init.method === 'DELETE' ? Promise.reject(new Error('timeout')) : fetch(url, init);
  assert.match(
    (await probeRegister({ url: store.url, send: silent })).failed.join(),
    /delete.*no answer/,
  );
});

test('a store that ignores the write-once header fails', async () => {
  const ignores = async (url, init) => {
    const response = await fetch(url, init);
    return response.status === 412 ? { status: 200 } : response;
  };
  const { failed } = await probeRegister({ url: store.url, send: ignores });
  assert.match(failed.join(), /repeat.*not 412/);
});

test('a store that refuses the first entry stops the probe there, with its status', async () => {
  const { failed, passed } = await probeRegister({
    url: store.url,
    send: async () => ({ status: 403 }),
  });
  assert.deepEqual(passed, []);
  assert.equal(failed.length, 1);
  assert.match(failed[0], /first entry.*403/);
});

test('setRegister sets the Edge secrets only after the store passes', async () => {
  const bucket = 'https://register.store.example';
  const env = { ...ENV, ...STORE, TOMBSTONE_S3_URL: bucket };
  const signer = async () => (url, init) => fetch(url.replace(bucket, store.url), init);
  const good = project();
  const out = collect();
  await setRegister({ env, api: good.api, signer, write: out.write });
  const posted = good.calls.find(
    ({ method, path }) => method === 'POST' && path.endsWith('/secrets'),
  );
  assert.deepEqual(posted.body.map(({ name }) => name).sort(), [
    'TOMBSTONE_S3_ACCESS_KEY_ID',
    'TOMBSTONE_S3_REGION',
    'TOMBSTONE_S3_SECRET_ACCESS_KEY',
    'TOMBSTONE_S3_URL',
  ]);
  assert.ok(!out.text().includes(STORE.TOMBSTONE_S3_SECRET_ACCESS_KEY));

  const bad = project();
  const refusing = async () => async () => ({ status: 403 });
  await assert.rejects(
    setRegister({ env, api: bad.api, signer: refusing, write() {} }),
    /did not pass/,
  );
  assert.ok(bad.calls.every(({ method }) => method !== 'POST'));
});

test('setRegister refuses an address that is not a plain https bucket', async () => {
  for (const url of [
    store.url,
    'http://store.example/b',
    'https://u:p@store.example/b',
    'nonsense',
  ]) {
    const { api, calls } = project();
    const env = { ...ENV, ...STORE, TOMBSTONE_S3_URL: url };
    await assert.rejects(setRegister({ env, api, write() {} }), /TOMBSTONE_S3_URL/);
    assert.ok(calls.every(({ method }) => method !== 'POST'));
  }
});

test('readiness says what is missing by name', async () => {
  const none = project({
    answers: { decrypted: [], 'vault.secrets': [], account_erasures: [{ waiting: 0 }] },
  });
  const nothing = await readiness({ env: ENV, api: none.api });
  assert.deepEqual([nothing.wake, nothing.register], [false, false]);
  const all = project({
    secrets: [...Object.keys(STORE), 'TOMBSTONE_S3_URL'],
    answers: {
      'vault.secrets': [{ name: 'ai_worker_key' }, { name: 'ai_worker_url' }],
      account_erasures: [{ waiting: 1 }],
    },
  });
  const ready = await readiness({ env: ENV, api: all.api });
  assert.deepEqual([ready.wake, ready.register, ready.waiting], [true, true, 1]);
  assert.ok(all.calls.every(({ body }) => !body || body.read_only === true));
});

test('exportCheck asks as the member and waits until the export is ready', async () => {
  const asked = [];
  const states = ['queued', 'running', 'succeeded'];
  const member = async (name) => {
    asked.push(name);
    return name === 'account_exports_v1'
      ? [{ jobId: 'j', status: states.shift(), exportId: 'x' }]
      : { jobId: 'j', status: 'queued' };
  };
  const out = await exportCheck({ member, sleep: async () => {}, write() {} });
  assert.equal(out.status, 'succeeded');
  assert.equal(asked[0], 'account_export_request_v1');
  const stuck = async (name) =>
    name === 'account_exports_v1' ? [{ jobId: 'j', status: 'queued' }] : { jobId: 'j' };
  await assert.rejects(
    exportCheck({ member: stuck, sleep: async () => {}, write() {} }),
    /still queued/,
  );
});

test('eraseCheck asks for no deletion until both settings are in place', async () => {
  const asked = [];
  const member = async (name, body) => {
    asked.push([name, body]);
    return { requestId: 'r', dueBy: '2027-01-26T00:00:00Z' };
  };
  for (const state of [
    { wake: false, register: true },
    { wake: true, register: false },
  ])
    await assert.rejects(
      eraseCheck({ state, member: async () => member, write() {} }),
      /not ready/,
    );
  assert.deepEqual(asked, []);
  const out = collect();
  await eraseCheck({
    state: { wake: true, register: true },
    member: async () => member,
    write: out.write,
  });
  assert.match(out.text(), /request r, due 2027-01-26/);
  assert.equal(asked[0][0], 'account_deletion_request_v1');
  assert.equal(asked[0][1].p_confirmed, true);
});

test('the command line refuses an unknown command before it reads anything', async () => {
  const err = collect();
  assert.equal(await main(['remove'], { err: err.write }), 2);
  assert.match(err.text(), /status \| wake \| register \| export-check \| erase-check/);
});

/** Runs `main` with a private env file and a fake project. */
async function run(command, { values = ENV, api, extra = [] }) {
  const dir = mkdtempSync(join(tmpdir(), 'fitlog-deletion-'));
  const file = join(dir, 'ops.env');
  writeFileSync(
    file,
    Object.entries(values)
      .map(([name, value]) => `${name}=${value}\n`)
      .join(''),
  );
  const [out, err] = [collect(), collect()];
  try {
    const code = await main([command, '--env-file', file, ...extra], {
      out: out.write,
      err: err.write,
      connect: () => api,
    });
    return { code, out: out.text(), err: err.text() };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('the production project is refused by its ref, whatever it is called', async () => {
  const { api, calls } = project();
  const values = { ...ENV, SUPABASE_PRODUCTION_PROJECT_REF: REF };
  const { code, err } = await run('wake', { values, api });
  assert.equal(code, 1);
  assert.match(err, /production project/);
  assert.deepEqual(calls, []);
});

test('an error never shows a value from the env file', async () => {
  const api = async () => {
    throw new Error(`"Bearer ${ENV.SUPABASE_ACCESS_TOKEN}" is an invalid header value`);
  };
  const { code, err } = await run('status', { api });
  assert.equal(code, 1);
  assert.ok(!err.includes(ENV.SUPABASE_ACCESS_TOKEN) && err.includes('***'));
});

test('status follows one request by its id, and refuses anything that is not one', async () => {
  const id = '22222222-2222-4222-8222-222222222222';
  const { api, calls } = project({
    answers: {
      'vault.secrets': [],
      account_deletion_status: [{ request: { requestId: id, status: 'completed' } }],
      account_erasures: [{ waiting: 0, completed: 1 }],
    },
  });
  const { code, out } = await run('status', { api, extra: ['--request', id] });
  assert.equal(code, 0);
  assert.match(out, /"status": "completed"/);
  assert.deepEqual(calls.at(-1).body.parameters, [id]);
  const refused = await run('status', { api, extra: ['--request', "x'; drop"] });
  assert.match(refused.err, /not a request id/);
});
