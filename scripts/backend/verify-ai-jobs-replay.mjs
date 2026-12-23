import assert from 'node:assert/strict';
import { AI_MODEL, maxCostMicros } from '../../supabase/functions/_shared/ai/models.ts';
import { aiJobs, jpegBytes } from './ai-jobs-harness.mjs';
import { invokedDirectly, LOCAL_API_URL } from './local-stack.mjs';
import { withFoodCleanup } from './food-harness.mjs';
import { runPlanSuite } from './plans-harness.mjs';

// AI-3 on a disposable replay only (it sets Vault secrets and swaps a function, which no shared stack may see): the deployed
// worker-v1 woken by the database itself, the allowance seam G15.api will fill, the guards on stored results, the 30-second
// tick, the generic job claim, and export and erasure of the AI records.

const HELD = maxCostMicros(AI_MODEL);
const WORKER = 'http://kong:8000/functions/v1/worker-v1';

async function until(read, done, what, seconds = 20) {
  for (let i = 0; i < seconds * 4; i += 1) {
    const value = await read();
    if (done(value)) return value;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`timed out waiting for ${what}`);
}

async function suite(context) {
  const { check, h, ids, options } = context;
  assert.notEqual(options.expectedApiUrl ?? LOCAL_API_URL, LOCAL_API_URL, 'replay only');
  withFoodCleanup(h, ids, [], []);
  const ai = aiJobs(context);
  const {
    service,
    sql,
    ok,
    refused,
    member,
    request,
    describe,
    submit,
    get,
    work,
    confirm,
    confirmRow,
  } = ai;
  await ai.cap(1_000_000_000_000);

  await check(
    'the deployed worker refuses a member, the public key and a forged token, and claims nothing',
    async () => {
      const m = await member();
      const sent = describe(m, 'waiting');
      await submit(m, sent);
      const forged = `x.${Buffer.from('{"role":"service_role"}').toString('base64url')}.y`;
      for (const extra of [{ token: m.token }, {}, { token: forged }])
        assert.equal(
          (await h.call('/functions/v1/worker-v1', { method: 'POST', body: {}, ...extra })).status,
          401,
        );
      assert.equal((await get(m, sent.id)).status, 'queued');
      await ok(m, 'ai_cancel_v1', { p_id: sent.id });
    },
  );

  await check(
    'accepting a request wakes the deployed worker, which answers text and photo with the test provider',
    async () => {
      await sql(
        `select vault.create_secret('${WORKER}','ai_worker_url'); select vault.create_secret('${ai.serviceKey}','ai_worker_key')`,
      );
      try {
        const m = await member();
        const text = describe(m);
        const started = performance.now();
        await submit(m, text);
        assert.ok(performance.now() - started < 1_000, 'NF-09: a text request with the wake on');
        const answered = await until(
          () => get(m, text.id),
          (a) => a.status !== 'queued' && a.status !== 'processing',
          'the text answer',
        );
        assert.deepEqual([answered.status, answered.candidates.length], ['ready', 3]);
        const photo = await ai.photo(m, jpegBytes(6_000, 1024, 768));
        const sent = request(m, { kind: 'photo', assetId: photo.assetId });
        const uploaded = performance.now();
        await submit(m, sent);
        assert.ok(performance.now() - uploaded < 1_000, 'NF-09: a photo request with the wake on');
        const seen = await until(
          () => get(m, sent.id),
          (a) => a.status !== 'queued' && a.status !== 'processing',
          'the photo answer',
        );
        assert.equal(seen.status, 'ready', seen.failureCode);
        // A 5-second retry is waited for by the worker itself: two tries are made without the tick.
        const slow = describe(m, 'test:busy');
        await submit(m, slow);
        await until(
          () =>
            sql(
              `select j.attempts from private.jobs j join private.ai_analyses a on a.job_id=j.id where a.id='${slow.id}'`,
            ),
          (attempts) => Number(attempts) >= 2,
          'the second try',
        );
        await ok(m, 'ai_cancel_v1', { p_id: slow.id });
      } finally {
        await sql(`delete from vault.secrets where name in ('ai_worker_url','ai_worker_key')`);
      }
    },
  );

  await check(
    'the allowance seam sees one reserve, one consume and at most one release for each request',
    async () => {
      const original = await sql(
        `select pg_get_functiondef('private.ai_allowance(text,uuid,uuid,text,date)'::regprocedure)`,
      );
      await sql(`create table private.ai_allowance_probe(event text,analysis uuid,refuse boolean)`);
      await sql(`create or replace function private.ai_allowance(p_event text,p_uid uuid,p_analysis uuid,p_kind text,p_day date) returns text
      language plpgsql volatile security definer set search_path='' as $f$ begin
        if exists(select 1 from private.ai_allowance_probe where refuse) then return 'none'; end if;
        insert into private.ai_allowance_probe values(p_event,p_analysis,false); return 'ok'; end $f$`);
      const events = async (id) =>
        await sql(
          `select coalesce(string_agg(event,',' order by ctid),'') from private.ai_allowance_probe where analysis='${id}'`,
        );
      try {
        const m = await member();
        const good = describe(m);
        await submit(m, good);
        await work();
        const [egg] = (await get(m, good.id)).candidates;
        await confirm(m, good.id, [confirmRow(egg)]);
        assert.equal(await events(good.id), 'reserve,consume');

        const broken = describe(m, 'test:malformed');
        await submit(m, broken);
        await work();
        await get(m, broken.id);
        assert.equal(await events(broken.id), 'reserve,consume,release');

        const stopped = describe(m, 'stop');
        await submit(m, stopped);
        await ok(m, 'ai_cancel_v1', { p_id: stopped.id });
        await ok(m, 'ai_cancel_v1', { p_id: stopped.id });
        assert.equal(await events(stopped.id), 'reserve,release');

        const flaky = describe(m, 'test:timeout');
        await submit(m, flaky);
        for (let i = 0; i < 4; i += 1) {
          await work();
          await sql(
            `update private.jobs set run_after=now() where id=(select job_id from private.ai_analyses where id='${flaky.id}')`,
          );
        }
        assert.equal((await get(m, flaky.id)).status, 'failed');
        assert.equal(await events(flaky.id), 'reserve,consume,release');

        // An answer that is not food was delivered: the allowance stays used (PRD 10.3 restores it for failures).
        const notFood = describe(m, 'test:not-food');
        await submit(m, notFood);
        await work();
        assert.equal(await events(notFood.id), 'reserve,consume');

        // Cancelled while waiting for its retry: the dispatch already happened.
        const between = describe(m, 'test:timeout again');
        await submit(m, between);
        await work();
        await ok(m, 'ai_cancel_v1', { p_id: between.id });
        assert.equal(await events(between.id), 'reserve,consume');

        await sql(`insert into private.ai_allowance_probe values('none',null,true)`);
        const over = describe(m, 'over');
        const before = await ai.spent();
        await refused(m, 'ai_submit_v1', { p_request: over }, 429, 'AI_QUOTA');
        assert.equal(await ai.spent(), before);
        assert.equal(
          await sql(`select count(*) from private.ai_analyses where id='${over.id}'`),
          '0',
        );
      } finally {
        await sql(original);
        await sql(`drop table private.ai_allowance_probe`);
      }
    },
  );

  await check('a ledger that cannot reserve refuses the request with nothing written', async () => {
    const reserve = 'private.ai_spend_reserve(uuid,text,text,bigint)';
    const original = await sql(`select pg_get_functiondef('${reserve}'::regprocedure)`);
    await sql(`create or replace function private.ai_spend_reserve(p_dispatch uuid,p_model text,p_kind text,p_micros bigint) returns jsonb
        language sql volatile security definer set search_path='' as $f$ select jsonb_build_object('status','not_configured') $f$`);
    try {
      const m = await member();
      await refused(m, 'ai_submit_v1', { p_request: describe(m) }, 503, 'AI_UNAVAILABLE');
      assert.equal(await sql(`select count(*) from private.jobs where user_id='${m.id}'`), '0');
    } finally {
      await sql(original);
    }
  });

  await check(
    'stored proposals and raw output refuse updates and truncation, and the money held cannot be undercut',
    async () => {
      for (const table of ['ai_outputs', 'ai_proposals'])
        for (const statement of [
          `update private.${table} set analysis_id=analysis_id`,
          `truncate private.${table}`,
        ]) {
          const out = await ai.db.psql(['-c', statement]);
          assert.notEqual(out.status, 0, statement);
          assert.match(out.stderr, /never changed/, statement);
        }
      assert.equal(await sql(`select (private.ai_reservation()->>'micros')`), String(HELD));
    },
  );

  await check(
    'the 30-second tick ends an overdue job with no caller, and the generic job claim never takes an AI job',
    async () => {
      const m = await member();
      const sent = describe(m, 'tick');
      await submit(m, sent);
      const claimed = await service('job_claim_v1', {
        p_worker: 'generic',
        p_limit: 50,
        p_lease_seconds: 60,
      });
      assert.equal(claimed.filter((job) => job.kind.startsWith('ai.')).length, 0);
      assert.equal(await sql(`select status from private.jobs where user_id='${m.id}'`), 'queued');
      await sql(`update private.jobs set deadline=now() where user_id='${m.id}'`);
      await service('job_claim_v1', { p_worker: 'generic', p_limit: 50, p_lease_seconds: 60 });
      assert.equal(
        await sql(`select status from private.jobs where user_id='${m.id}'`),
        'queued',
        'nor expires it',
      );
      // A running AI job whose lease lapsed is the AI worker's to judge: the generic claim leaves it alone.
      await service('ai_job_claim_v1', { p_worker: 'gone', p_limit: 1, p_lease_seconds: 60 });
      await sql(`update private.jobs set lease_expires_at=now() where user_id='${m.id}'`);
      await service('job_claim_v1', { p_worker: 'generic', p_limit: 50, p_lease_seconds: 60 });
      assert.equal(
        await sql(`select status||'|'||lease_owner from private.jobs where user_id='${m.id}'`),
        'running|gone',
      );
      await sql(`update private.ai_analyses set deadline=now() where id='${sent.id}'`);
      await sql(`select private.ai_tick()`);
      assert.equal(
        await sql(
          `select status||'|'||failure_code from private.ai_analyses where id='${sent.id}'`,
        ),
        'failed|TIMEOUT',
      );
      assert.equal(
        await sql(
          `select count(*) from cron.job where jobname='ai-food-tick' and schedule='30 seconds' and active`,
        ),
        '1',
      );
    },
  );

  await check(
    'the export holds the AI records, and erasing the account removes every one',
    async () => {
      const m = await member();
      const sent = describe(m);
      await submit(m, sent);
      await work();
      const [egg] = (await get(m, sent.id)).candidates;
      await confirm(m, sent.id, [confirmRow(egg, { quantity: 4 })]);
      const manifest = await sql(`select private.account_export_build('${m.id}',now())::text`);
      const files = JSON.parse(manifest).files;
      assert.equal(files['ai_analyses.json'][0].input_text, sent.text);
      assert.equal(files['ai_outputs.json'].length, 1);
      assert.equal(files['ai_proposals.json'].length, 2);
      assert.equal(files['ai_confirmations.json'].length, 1);
      assert.equal('request_hash' in files['ai_analyses.json'][0], false);
      // The purge of the erasure order, run in a transaction that is rolled back: the foreign keys must allow it.
      const left =
        await sql(`begin; select private.erasure_purge_rows('${m.id}'); select (select count(*) from private.ai_analyses where owner_id='${m.id}')
      +(select count(*) from private.ai_outputs where owner_id='${m.id}')+(select count(*) from private.ai_proposals where owner_id='${m.id}')
      +(select count(*) from private.ai_confirmations where owner_id='${m.id}')+(select count(*) from private.pro_grants where user_id='${m.id}')
      +(select count(*) from private.ai_allowance_events where owner_id='${m.id}'); rollback;`);
      assert.equal(
        left
          .split('\n')
          .filter((line) => /^\d+$/.test(line))
          .join(),
        '0',
      );
    },
  );
}

export const verifyAiJobsReplay = (options) =>
  runPlanSuite('verify-ai-jobs-replay', suite, options);

if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await verifyAiJobsReplay({ projectDir, expectedApiUrl });
}
