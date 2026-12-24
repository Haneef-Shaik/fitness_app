import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  hostedAccountPass,
  runAccountJobs,
  serviceCall,
  unavailableRegister,
} from '../../supabase/functions/_shared/account/jobs.ts';
import { handleAiWorker } from '../../supabase/functions/_shared/ai/worker.ts';

// QA-12: worker-v1 runs the account jobs beside the AI jobs. The stack half is verify-account-worker.mjs.

const bearer = (role) =>
  `Bearer x.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.y`;
const post = (role) =>
  new Request('http://worker', { method: 'POST', headers: { authorization: bearer(role) } });
const ports = (extra) => ({
  env: () => undefined,
  rpc: async (name) => (name === 'ai_job_claim_v1' || name.startsWith('ai_images') ? [] : null),
  gateway: { analyse: async () => assert.fail('no AI job was claimed') },
  store: { read: async () => null, remove: async () => true },
  ...extra,
});

test('only the service role starts the account jobs', async () => {
  let runs = 0;
  const alongside = async () => (runs += 1);
  assert.equal((await handleAiWorker(post('authenticated'), ports({ alongside }))).status, 401);
  assert.equal(runs, 0);
  assert.equal((await handleAiWorker(post('service_role'), ports({ alongside }))).status, 200);
  assert.equal(runs, 1);
});

test('a failed account pass is reported and leaves the AI answer alone, and a failed AI pass still waits for it', async () => {
  const reported = [];
  const report = async (error) => reported.push(error.message);
  const broken = async () => {
    throw new Error('row text that must not travel');
  };
  const ok = await handleAiWorker(post('service_role'), ports({ alongside: broken, report }));
  assert.equal(ok.status, 200);
  assert.deepEqual(reported, ['account jobs failed']);

  let finished = false;
  const slow = async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
    finished = true;
  };
  const down = async () => {
    throw new Error('database down');
  };
  const failed = await handleAiWorker(
    post('service_role'),
    ports({ alongside: slow, rpc: down, report }),
  );
  assert.equal(failed.status, 500);
  assert.equal(finished, true);
});

test('the deployed call carries the service key to the project, and an unregistered erasure reports, not erases', async () => {
  const calls = [];
  const env = (name) => ({ SUPABASE_URL: 'http://db', SUPABASE_SERVICE_ROLE_KEY: 'k' })[name];
  const answers = {
    account_job_claim_v1: [{ id: 'j1', kind: 'account.erase', attempt: 2 }],
    account_erasure_next_v1: { next: 'tombstone', actorId: 'a1' },
    account_erasure_failed_v1: {},
  };
  const send = async (url, init) => {
    calls.push({ url, key: init.headers.authorization, body: JSON.parse(init.body) });
    return { ok: true, status: 200, json: async () => answers[url.split('/').pop()] };
  };
  const results = await runAccountJobs(serviceCall(env, send), {
    worker: 'w',
    register: unavailableRegister,
  });
  assert.deepEqual(results, [{ jobId: 'j1', failed: 'REGISTER_UNAVAILABLE' }]);
  assert.deepEqual(
    calls.map((c) => c.url),
    [
      'http://db/rest/v1/rpc/account_job_claim_v1',
      'http://db/rest/v1/rpc/account_erasure_next_v1',
      'http://db/rest/v1/rpc/account_erasure_failed_v1',
    ],
  );
  assert.ok(calls.every((c) => c.key === 'Bearer k'));
  assert.equal(calls[2].body.p_retry_seconds, 120);
  await assert.rejects(
    serviceCall(() => undefined)('/x', { method: 'POST', body: {} }),
    /is not set/,
  );
});

test('a failed export or an unrecorded failure reaches monitoring by its code; a waiting register does not, the database alerts', async () => {
  const jobs = [
    { id: 'export', kind: 'account.export', attempt: 1 },
    { id: 'erase', kind: 'account.erase', attempt: 1 },
    { id: 'stuck', kind: 'account.erase', attempt: 1 },
  ];
  const call = async (path, { body }) => {
    const name = path.split('/').pop();
    if (name === 'account_job_claim_v1') return { ok: true, status: 200, data: jobs };
    if (name === 'account_export_run_v1')
      return { ok: false, status: 500, data: { code: '23514', message: 'row text' } };
    if (name === 'account_erasure_failed_v1' && body.p_job === 'stuck')
      return { ok: false, status: 400, data: { code: '23514' } };
    if (name === 'account_erasure_next_v1')
      return { ok: true, status: 200, data: { next: 'tombstone', actorId: 'a' } };
    return { ok: true, status: 200, data: {} };
  };
  const reported = [];
  await hostedAccountPass(call, async (error) => reported.push(error.message));
  assert.deepEqual(reported, [
    'account job failed: SQL_23514',
    'account job failed: REGISTER_UNAVAILABLE, unrecorded SQL_23514',
  ]);
});
