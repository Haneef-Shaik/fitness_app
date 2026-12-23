import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createAiGateway } from '../../supabase/functions/_shared/ai/gateway.ts';
import { testProvider } from '../../supabase/functions/_shared/ai/test-provider.ts';
import { handleAiWorker, workerLedger } from '../../supabase/functions/_shared/ai/worker.ts';
import { okData, serviceRpc } from './account-harness.mjs';
import { brief } from './identity-harness.mjs';
import { localDatabase, REPO_ROOT, spawnRunner } from './local-stack.mjs';
import { activeMember, localDate } from './plans-harness.mjs';

// Shared plumbing for AI-3's two suites: synthetic members who are entitled and have given AI permission, the worker-v1
// handler run in this process against the stack's database and storage with the test provider, and a JPEG of a chosen size.

const BUCKET = 'personal-images';
const FUNCTION = '/functions/v1/personal-image-url-v1';

/** A JPEG whose header says `width` by `height`, of exactly `n` bytes: enough for the server's walk of its segments. */
export function jpegBytes(n = 4_096, width = 640, height = 480) {
  const bytes = Buffer.alloc(n, 0xab);
  Buffer.from([
    0xff,
    0xd8,
    0xff,
    0xe0,
    0x00,
    0x10,
    0x4a,
    0x46,
    0x49,
    0x46,
    0x00,
    0x01,
    0x01,
    0x00,
    0x00,
    0x01,
    0x00,
    0x01,
    0x00,
    0x00,
    0xff,
    0xc0,
    0x00,
    0x0b,
    0x08,
    height >> 8,
    height & 0xff,
    width >> 8,
    width & 0xff,
    0x01,
    0x01,
    0x11,
    0x00,
    0xff,
    0xda,
    0x00,
    0x08,
    0x01,
    0x01,
    0x00,
    0x00,
    0x3f,
    0x00,
  ]).copy(bytes, 0);
  bytes.set([0xff, 0xd9], n - 2);
  return bytes;
}

/**
 * A member's status reads in a transaction that stays open until `release()`: what a poll in flight looks like to the rest
 * of the database. PostgREST's own role and claims, in a psql session this process holds, so the order is not left to timing.
 */
function holdReads(container, token, analysisId) {
  const claims = Buffer.from(token.split('.')[1], 'base64url').toString().replaceAll("'", "''");
  const child = spawn(
    'docker',
    // prettier-ignore
    ['exec', '-i', container, 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1'],
    { stdio: ['pipe', 'pipe', 'pipe'] },
  );
  let out = '';
  let errors = '';
  child.stderr.on('data', (chunk) => (errors += chunk));
  const closed = new Promise((resolve) => child.on('close', resolve));
  // Fails if the session ended on its own: a check that relied on the open transaction then proved nothing.
  const release = async () => {
    child.stdin.end('rollback;\n');
    assert.equal(await closed, 0, `the held read ended badly: ${errors.slice(0, 500)}`);
  };
  return new Promise((resolve, reject) => {
    const fail = (why) => {
      clearTimeout(timer);
      child.kill();
      reject(new Error(`the held read ${why}: ${errors.slice(0, 500)}`));
    };
    const timer = setTimeout(() => fail('did not answer in 30 s'), 30_000);
    closed.then((code) => fail(`ended early (${code})`));
    child.stdout.on('data', (chunk) => {
      out += chunk;
      if (!out.includes('held\n')) return;
      clearTimeout(timer);
      resolve({ status: /read:(\w+)/.exec(out)?.[1], release });
    });
    // The timeout ends the session inside the container even if this process is gone.
    child.stdin.write(`begin;
set local idle_in_transaction_session_timeout = '60s';
set local role authenticated;
select 'claims' from set_config('request.jwt.claims', '${claims}', true);
select 'read:' || (public.ai_analysis_v1('${analysisId}') ->> 'status');
select 'list' from public.ai_analyses_v1(30);
select 'status' from public.ai_food_status_v1();
select 'held';
`);
  });
}

/**
 * A transaction that runs `statement` as postgres and stays open until `release()`, so a check can queue calls behind its
 * locks and choose their order instead of leaving it to timing.
 */
export function holdSql(container, statement) {
  const child = spawn(
    'docker',
    // prettier-ignore
    ['exec', '-i', container, 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1'],
    { stdio: ['pipe', 'pipe', 'pipe'] },
  );
  let out = '';
  let errors = '';
  child.stderr.on('data', (chunk) => (errors += chunk));
  const closed = new Promise((resolve) => child.on('close', resolve));
  const release = async () => {
    child.stdin.end('commit;\n');
    assert.equal(await closed, 0, `the held transaction ended badly: ${errors.slice(0, 500)}`);
  };
  return new Promise((resolve, reject) => {
    const fail = (why) => {
      clearTimeout(timer);
      child.kill();
      reject(new Error(`the held transaction ${why}: ${errors.slice(0, 500)}`));
    };
    const timer = setTimeout(() => fail('did not answer in 30 s'), 30_000);
    closed.then((code) => fail(`ended early (${code})`));
    child.stdout.on('data', (chunk) => {
      out += chunk;
      if (!out.includes('held\n')) return;
      clearTimeout(timer);
      resolve({ release });
    });
    child.stdin.write(`begin;
set local idle_in_transaction_session_timeout = '60s';
${statement};
select 'held';
`);
  });
}

export function aiJobs({ h, ids, target, options, send }) {
  const db = localDatabase({
    projectDir: options.projectDir,
    expectedApiUrl: options.expectedApiUrl ?? target.apiUrl,
  });
  const keys = JSON.parse(
    spawnRunner(
      'pnpm',
      ['exec', 'supabase', 'status', '-o', 'json', '--workdir', options.projectDir ?? REPO_ROOT],
      { cwd: REPO_ROOT },
    ).stdout,
  );
  const serviceKey = keys.SERVICE_ROLE_KEY;
  const service = async (name, args = {}) => okData(await serviceRpc(h, name, args), name);

  /** psql as postgres: one value per line. */
  const sql = async (query) => {
    const out = await db.psql(['-At', '-c', query]);
    assert.equal(out.status, 0, `psql: ${out.stderr}`);
    return out.stdout.trim();
  };

  const rpc = (member, name, args = {}) => h.rpc(name, args, member.token);
  const ok = async (member, name, args = {}) => {
    const out = await rpc(member, name, args);
    assert.equal(out.ok, true, `${name}: ${brief(out)}`);
    return out.data;
  };
  /** Asserts a refusal by its HTTP status and hint (or SQLSTATE). */
  const refused = async (member, name, args, status, hint) => {
    const out = await rpc(member, name, args);
    assert.equal(out.status, status, `${name}: ${brief(out)}`);
    if (hint) assert.equal(out.data?.hint ?? out.data?.code, hint, `${name}: ${brief(out)}`);
    return out;
  };

  /** The operator's expiring Pro grant: how a test account, or a staging tester, may use food AI (G15.api). */
  const grantPro = (m, hours = 24) =>
    service('pro_grant_v1', {
      p_user: m.id,
      p_expires_at: new Date(Date.now() + hours * 3_600_000).toISOString(),
      p_reason: 'synthetic account of a backend check',
      p_operator: 'backend-check',
    });
  const revokePro = (m) =>
    service('pro_revoke_v1', {
      p_user: m.id,
      p_reason: 'synthetic account of a backend check',
      p_operator: 'backend-check',
    });

  let serial = 0;
  async function member({ entitled = true, consented = true } = {}) {
    const m = await activeMember(h, `ai3-${serial++}`, ids);
    if (entitled) await grantPro(m);
    if (consented) await ok(m, 'ai_consent_set_v1', { p_decision: 'accepted' });
    return m;
  }

  const request = (m, fields) => ({
    id: randomUUID(),
    operationId: randomUUID(),
    date: localDate(m.timezone),
    category: 'lunch',
    timezone: m.timezone,
    ...fields,
  });
  const describe = (m, text = '2 eggs and 1 roti') => request(m, { kind: 'text', text });
  const submit = (m, body) => ok(m, 'ai_submit_v1', { p_request: body });
  const get = (m, id) => ok(m, 'ai_analysis_v1', { p_id: id });

  const object = (path, init = {}) =>
    send(`${target.apiUrl}/storage/v1/object/${BUCKET}/${path}`, {
      ...init,
      headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` },
    });
  const store = {
    read: async (path) => {
      const response = await object(path);
      return response.ok ? new Uint8Array(await response.arrayBuffer()) : null;
    },
    remove: async (path) => {
      const response = await object(path, { method: 'DELETE' });
      return response.ok || response.status === 400 || response.status === 404;
    },
  };

  /** Every provider call the in-process worker makes, so a check can count them. */
  const calls = [];
  const workerRpc = async (name, args) => service(name, args);
  const inner = testProvider();
  const gateway = createAiGateway({
    provider: {
      ...inner,
      complete: async (r) => (calls.push({ text: r.text, image: r.image }), inner.complete(r)),
    },
    ledger: workerLedger(workerRpc),
  });
  /** One run of worker-v1's handler. It never waits for a retry: a check moves the clock instead. */
  async function work() {
    const response = await handleAiWorker(
      new Request('http://local/worker-v1', {
        method: 'POST',
        headers: { authorization: `Bearer ${serviceKey}` },
      }),
      { env: () => 'test', rpc: workerRpc, gateway, store, sleep: async () => undefined },
    );
    assert.equal(response.status, 200, 'the worker ran');
    return response.json();
  }

  /** Reserve, upload and finalize one food photo through the app's own path; returns the asset id. */
  async function photo(m, bytes = jpegBytes(), type = 'image/jpeg') {
    const reserved = await ok(m, 'upload_intent_v1', {
      p_operation_id: randomUUID(),
      p_bytes: bytes.length,
      p_content_type: type,
      p_purpose: 'food_photo',
      p_variant: 'original',
    });
    const edge = async (action) => {
      const out = await h.call(FUNCTION, {
        method: 'POST',
        token: m.token,
        body: { action, assetId: reserved.assetId },
      });
      assert.equal(out.ok, true, `${action}: ${brief(out)}`);
      return out.data;
    };
    const { signedPath } = await edge('upload');
    const sent = await send(`${target.apiUrl}${signedPath}`, {
      method: 'PUT',
      headers: { 'Content-Type': type },
      body: bytes,
    });
    assert.equal(sent.ok, true, `upload: ${sent.status}`);
    return {
      assetId: reserved.assetId,
      objectPath: reserved.objectPath,
      finalized: await edge('finalize'),
    };
  }

  const spent = async () => (await service('ai_spend_summary_v1')).dayMicros;
  const cap = (micros) =>
    service('ai_spend_cap_set_v1', { p_daily_micros: micros, p_monthly_micros: micros });
  /** The day's confirmed totals, as the diary counts them. */
  const totals = (m) =>
    ok(m, 'diary_summary_v1', { p_from: localDate(m.timezone), p_to: localDate(m.timezone) });
  const confirmRow = (candidate, extra = {}) => ({
    candidateId: candidate.id,
    mealItemId: randomUUID(),
    name: candidate.name,
    quantity: candidate.quantity,
    unit: candidate.unit,
    foodId: candidate.foodId,
    foodVersion: candidate.foodVersion,
    nutrients: candidate.nutrients,
    ...extra,
  });
  const confirm = (m, analysisId, items, operationId = randomUUID()) =>
    ok(m, 'ai_confirm_v1', { p_command: { operationId, analysisId, items } });

  const openReads = (m, analysisId) => holdReads(db.container, m.token, analysisId);

  return {
    db,
    openReads,
    serviceKey,
    service,
    sql,
    rpc,
    ok,
    refused,
    member,
    grantPro,
    revokePro,
    request,
    describe,
    submit,
    get,
    work,
    calls,
    photo,
    spent,
    cap,
    totals,
    confirm,
    confirmRow,
  };
}
