import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AI_MODEL, maxCostMicros } from '../../supabase/functions/_shared/ai/models.ts';
import { handleStore, memberFromAuth } from '../../supabase/functions/_shared/store/handler.ts';
import {
  proStatusSchema,
  storeVerifyResponseSchema,
  verifiedPurchaseSchema,
} from '../../packages/domain/src/pro.ts';
import { okData, serviceRpc } from './account-harness.mjs';
import { aiJobs, holdSql, jpegBytes } from './ai-jobs-harness.mjs';
import { invokedDirectly, REPO_ROOT } from './local-stack.mjs';
import { withFoodCleanup } from './food-harness.mjs';
import { runPlanSuite } from './plans-harness.mjs';
import { inDays, standInStore } from './store-stand-in.mjs';

// G15.api (PRD 10.3, 18, 18.1; AC12, AC27, AC40): the Pro entitlement and the AI allowance on a real database, through the
// member RPCs, the operator RPCs, the store handler with the stand-in verifier and the AI worker with the test provider.
// Every account is synthetic and removed afterwards. The real store is OW-23's.

const HELD = maxCostMicros(AI_MODEL);
const DISPATCH = (job) => ({ p_dispatch: job.dispatchId, p_model: AI_MODEL.id, p_micros: HELD });
const ANSWER = {
  outcome: 'ready',
  raw: '{"isFood":true,"items":[]}',
  items: [
    {
      name: 'Egg',
      quantity: 1,
      unit: 'piece',
      nutrients: { kcal: 70, protein: 6, carbs: 0, fat: 5, fibre: null },
      confidence: 0.9,
      assumptions: [],
    },
  ],
  model: AI_MODEL.id,
  promptVersion: 'food-v1',
  costMicros: 10,
  inputTokens: 1,
  outputTokens: 1,
};

/** Every order of a list. */
const orders = (list) =>
  list.length < 2
    ? [list]
    : list.flatMap((first, i) =>
        orders([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [first, ...rest]),
      );

async function suite(context) {
  const { check, h, ids, target, options } = context;
  withFoodCleanup(h, ids, [], []);
  const ai = aiJobs(context);
  const { service, sql, ok, rpc, refused, member, describe, request, submit, get, work } = ai;
  await ai.cap(1_000_000_000_000);

  const store = standInStore();
  const env = (name) =>
    ({ SUPABASE_URL: target.apiUrl, SUPABASE_ANON_KEY: target.publishableKey })[name];
  const ports = {
    adapter: store.adapter,
    rpc: (name, args) => service(name, args),
    memberId: memberFromAuth(env),
  };
  const answerOf = async (response) => ({ status: response.status, body: await response.json() });
  const webhook = async (token, eventId) =>
    answerOf(
      await handleStore(
        new Request('http://local/store-v1/webhook', {
          method: 'POST',
          ...store.notification(token, eventId),
        }),
        ports,
      ),
    );
  const verify = async (m, token) =>
    answerOf(
      await handleStore(
        new Request('http://local/store-v1/verify', {
          method: 'POST',
          headers: { authorization: `Bearer ${m.token}`, 'content-type': 'application/json' },
          body: JSON.stringify({ provider: 'standin', token }),
        }),
        ports,
      ),
    );

  const status = async (m) => proStatusSchema.parse(await ok(m, 'pro_status_v1'));
  const state = async (m) => (await status(m)).entitlement.state;
  const free = () => member({ entitled: false });
  const ledger = (id) =>
    sql(
      `select coalesce(string_agg(event||':'||usage_day, ',' order by id),'') from private.ai_allowance_events where analysis_id='${id}'`,
    );
  const events = async (id) =>
    (await ledger(id))
      .split(',')
      .map((e) => e.split(':')[0])
      .join(',');
  const claim = async () => {
    const [job] = await service('ai_job_claim_v1', {
      p_worker: 'verify-pro',
      p_limit: 1,
      p_lease_seconds: 120,
    });
    assert.ok(job, 'a queued job to claim');
    return job;
  };
  const queued = async (m, text) => {
    const body = describe(m, text);
    await submit(m, body);
    return body;
  };
  const stopped = async (m) => {
    for (const row of await ok(m, 'ai_analyses_v1'))
      if (row.status === 'queued') await ok(m, 'ai_cancel_v1', { p_id: row.id });
  };
  const upload = (m) =>
    rpc(m, 'upload_intent_v1', {
      p_operation_id: randomUUID(),
      p_bytes: 100,
      p_content_type: 'image/jpeg',
      p_purpose: 'food_photo',
      p_variant: 'original',
    });

  // ------------------------------------------------------------------ AC12
  await check(
    'AC12: a free member is refused PRO_REQUIRED on every AI route and the provider is called zero times',
    async () => {
      const m = await free();
      assert.equal(await state(m), 'free');
      assert.equal((await ok(m, 'ai_food_status_v1')).entitled, false);
      const calls = ai.calls.length;
      const spent = await ai.spent();
      await refused(m, 'ai_submit_v1', { p_request: describe(m) }, 403, 'PRO_REQUIRED');
      const photo = request(m, { kind: 'photo', assetId: randomUUID() });
      await refused(m, 'ai_submit_v1', { p_request: photo }, 403, 'PRO_REQUIRED');
      const intent = await upload(m);
      assert.deepEqual([intent.status, intent.data?.hint], [403, 'PRO_REQUIRED']);
      await work();
      assert.equal(ai.calls.length, calls, 'zero provider calls');
      assert.equal(await ai.spent(), spent, 'nothing held');
      assert.equal(await sql(`select count(*) from private.jobs where user_id='${m.id}'`), '0');
      assert.equal(
        await sql(`select count(*) from private.ai_allowance_events where owner_id='${m.id}'`),
        '0',
      );
    },
  );

  await check(
    'AC12: after Pro ends, a retry is refused and a queued analysis ends without a call, its allowance given back',
    async () => {
      const m = await member();
      const failed = await queued(m, 'test:malformed');
      await work();
      assert.equal((await get(m, failed.id)).status, 'failed');
      const waiting = await queued(m, 'still waiting');
      const calls = ai.calls.length;
      await ai.revokePro(m);
      const ended = await get(m, waiting.id);
      assert.deepEqual([ended.status, ended.failureCode], ['permission_blocked', 'PRO_REQUIRED']);
      assert.equal(await events(waiting.id), 'reserve,release');
      await refused(
        m,
        'ai_retry_v1',
        { p_id: failed.id, p_new_id: randomUUID(), p_operation_id: randomUUID() },
        403,
        'PRO_REQUIRED',
      );
      await work();
      assert.equal(ai.calls.length, calls, 'zero provider calls');
    },
  );

  // ------------------------------------------------------------------ AC27
  await check(
    'AC27: pending, success, renewal cancel, grace, expiry and a cancelled purchase follow the verified store state',
    async () => {
      const m = await free();
      const token = randomUUID();
      const seen = async (fields) => {
        store.set(token, fields);
        const out = await verify(m, token);
        assert.equal(out.status, 200, JSON.stringify(out.body));
        const answer = storeVerifyResponseSchema.parse(out.body);
        assert.deepEqual(answer.status, await status(m));
        return answer.status.entitlement;
      };
      const pending = await seen({ state: 'pending', expiresAt: null });
      assert.deepEqual([pending.state, pending.entitled, pending.pending], ['free', false, true]);
      await refused(m, 'ai_submit_v1', { p_request: describe(m) }, 403, 'PRO_REQUIRED');
      const cancelled = await seen({ state: 'cancelled', expiresAt: null });
      assert.deepEqual([cancelled.state, cancelled.pending], ['free', false]);

      const paid = await seen({ state: 'active', expiresAt: inDays(30) });
      assert.deepEqual(
        [paid.state, paid.source, paid.willRenew, paid.pending],
        ['pro_active', 'store', true, false],
      );
      assert.equal(Date.parse(paid.expiresAt), Date.parse(store.get(token).expiresAt));
      const trial = await seen({ trial: true, expiresAt: inDays(7) });
      assert.equal(trial.state, 'trial_active');
      const renewalOff = await seen({ trial: false, willRenew: false, expiresAt: inDays(5) });
      assert.deepEqual(
        [renewalOff.state, renewalOff.entitled, renewalOff.willRenew],
        ['pro_active', true, false],
      );
      const grace = await seen({ state: 'grace', expiresAt: inDays(-1), graceUntil: inDays(2) });
      assert.deepEqual([grace.state, grace.entitled], ['grace', true]);
      assert.equal(Date.parse(grace.graceUntil), Date.parse(store.get(token).graceUntil));
      const over = await seen({ state: 'grace', expiresAt: inDays(-9), graceUntil: inDays(-1) });
      assert.deepEqual([over.state, over.entitled], ['expired', false]);
      const expired = await seen({ state: 'expired', expiresAt: inDays(-1), graceUntil: null });
      assert.deepEqual([expired.state, expired.entitled], ['expired', false]);
      // The end of a paid period needs no notification: the clock ends it.
      await seen({ state: 'active', expiresAt: inDays(30) });
      await sql(
        `update private.store_purchases set expires_at=now()-interval '1 second' where owner_id='${m.id}'`,
      );
      assert.equal(await state(m), 'expired');
      await refused(m, 'ai_submit_v1', { p_request: describe(m) }, 403, 'PRO_REQUIRED');
    },
  );

  await check(
    'AC27: a refund revokes at once; a restore is idempotent and can never attach a purchase to a second account',
    async () => {
      const m = await free();
      const other = await free();
      const token = randomUUID();
      store.set(token, {});
      assert.equal((await verify(m, token)).body.outcome, 'applied');
      assert.equal((await verify(m, token)).body.outcome, 'unchanged', 'restore');
      const taken = await verify(other, token);
      assert.deepEqual([taken.status, taken.body.code], [409, 'PURCHASE_IN_USE']);
      assert.ok(!JSON.stringify(taken.body).includes(m.id), 'the other account is not named');
      assert.deepEqual([await state(m), await state(other)], ['pro_active', 'free']);

      store.set(token, { state: 'revoked' });
      assert.equal((await webhook(token)).status, 200);
      assert.equal(await state(m), 'revoked');
      await refused(m, 'ai_submit_v1', { p_request: describe(m) }, 403, 'PRO_REQUIRED');
      assert.equal((await verify(m, token)).body.status.entitlement.state, 'revoked');
      // A refund the store reverses is verified state too.
      store.set(token, { state: 'active' });
      await webhook(token);
      assert.equal(await state(m), 'pro_active');
    },
  );

  await check(
    'AC27: replayed and out-of-order webhooks in every order end at the verified store state',
    async () => {
      for (const order of orders([0, 1, 2])) {
        const m = await free();
        const token = randomUUID();
        store.set(token, { accountId: m.id });
        const sent = ['one', 'two', 'three'].map((n) => `${token}-${n}`);
        store.set(token, { willRenew: false });
        store.set(token, { state: 'revoked' });
        for (const i of order) assert.equal((await webhook(token, sent[i])).status, 200);
        for (const i of order) {
          const replay = await webhook(token, sent[i]);
          assert.equal(replay.body.outcome, 'duplicate', 'a replayed event');
        }
        assert.equal(await state(m), 'revoked', `order ${order}`);
      }
    },
  );

  await check(
    'AC27: store answers read at different moments and applied in any order leave the newest one',
    async () => {
      for (const order of orders([0, 1, 2])) {
        const m = await free();
        const token = randomUUID();
        const answers = [
          store.set(token, { accountId: m.id }),
          store.set(token, { willRenew: false }),
          store.set(token, { state: 'revoked' }),
        ];
        for (const i of order) {
          verifiedPurchaseSchema.parse(answers[i]);
          await service('store_apply_v1', { p_purchase: answers[i] });
        }
        assert.equal(await state(m), 'revoked', `order ${order}`);
      }
      const m = await free();
      const token = randomUUID();
      const old = store.set(token, { accountId: m.id });
      const now = store.set(token, { state: 'revoked' });
      await Promise.all(
        [now, old, old, now].map((p) => service('store_apply_v1', { p_purchase: p })),
      );
      assert.equal(await state(m), 'revoked', 'applied at once');
      // Two answers stamped alike: the refund wins.
      await service('store_apply_v1', { p_purchase: { ...now, state: 'active' } });
      assert.equal(await state(m), 'revoked', 'a tie');
      const stale = await service('store_apply_v1', { p_purchase: old });
      assert.equal(stale.outcome, 'unchanged');
    },
  );

  await check(
    'AC27: a webhook binds by the account the store names, or waits for that member to verify',
    async () => {
      const early = await free();
      const token = randomUUID();
      store.set(token, {});
      assert.equal((await webhook(token)).status, 200);
      assert.equal(await state(early), 'free', 'nobody yet');
      assert.equal((await verify(early, token)).body.status.entitlement.state, 'pro_active');

      const named = await free();
      const thief = await free();
      const bought = randomUUID();
      store.set(bought, { accountId: named.id });
      const claimed = await verify(thief, bought);
      assert.deepEqual([claimed.status, claimed.body.code], [409, 'PURCHASE_IN_USE']);
      assert.deepEqual([await state(named), await state(thief)], ['pro_active', 'free']);
    },
  );

  await check(
    'AC27: a bad signature, an unknown purchase and an unreachable store write nothing, and redelivery works',
    async () => {
      const m = await free();
      const token = randomUUID();
      store.set(token, { accountId: m.id });
      const count = () =>
        sql(
          `select (select count(*) from private.store_events)||'/'||(select count(*) from private.store_purchases)`,
        );
      const before = await count();
      const signed = store.notification(token);
      const forged = await handleStore(
        new Request('http://local/store-v1/webhook', {
          method: 'POST',
          headers: { ...signed.headers, 'x-standin-signature': 'ab'.repeat(32) },
          body: signed.body,
        }),
        ports,
      );
      assert.equal(forged.status, 401);
      const unknown = await webhook(randomUUID());
      assert.deepEqual([unknown.status, unknown.body.outcome], [200, 'unknown_purchase']);
      assert.equal((await verify(m, randomUUID())).status, 404);
      store.outage(true);
      // The record is append-only, so an ID must be this run's own.
      const kept = `kept-${token}`;
      assert.equal((await webhook(token, kept)).status, 503);
      assert.equal((await verify(m, token)).status, 503);
      assert.equal(await count(), before, 'nothing written');
      store.outage(false);
      assert.equal((await webhook(token, kept)).body.outcome, 'applied');
      assert.equal(await state(m), 'pro_active');
      const anonymous = await handleStore(
        new Request('http://local/store-v1/verify', {
          method: 'POST',
          body: JSON.stringify({ provider: 'standin', token }),
        }),
        ports,
      );
      assert.equal(anonymous.status, 401);
    },
  );

  await check(
    'AC27: one refunded purchase does not end another, or an operator grant',
    async () => {
      const m = await free();
      const [first, second] = [randomUUID(), randomUUID()];
      store.set(first, { accountId: m.id });
      store.set(second, { accountId: m.id });
      await webhook(first);
      await webhook(second);
      store.set(first, { state: 'revoked' });
      await webhook(first);
      assert.equal(await state(m), 'pro_active');
      await ai.grantPro(m);
      store.set(second, { state: 'revoked' });
      await webhook(second);
      assert.deepEqual(
        [(await status(m)).entitlement.state, (await status(m)).entitlement.source],
        ['pro_active', 'grant'],
      );
    },
  );

  await check(
    'the deployed store function says no store is configured and records nothing',
    async () => {
      const m = await free();
      const ask = (path, extra) =>
        h.call(`/functions/v1/store-v1/${path}`, {
          method: 'POST',
          body: { provider: 'standin', token: 'anything' },
          ...extra,
        });
      const count = () => sql(`select count(*) from private.store_events`);
      const before = await count();
      for (const path of ['webhook', 'verify']) {
        const out = await ask(path, { token: m.token });
        assert.deepEqual([out.status, out.data?.code], [503, 'STORE_NOT_CONFIGURED'], path);
      }
      // A store's notification carries no token. It reaches the function only where supabase/config.toml says so (S1's file;
      // the replay adds the block); anywhere else the gateway turns it away.
      const config = readFileSync(
        join(options.projectDir ?? REPO_ROOT, 'supabase/config.toml'),
        'utf8',
      );
      const open = /\[functions\.store-v1\]\nverify_jwt = false/.test(config);
      assert.equal((await ask('webhook', {})).status, open ? 503 : 401);
      assert.equal(await count(), before);
    },
  );

  // ------------------------------------------------------------------ the operator path
  await check(
    'an operator grant expires, states a reason, is audited and is closed to members',
    async () => {
      const m = await free();
      const give = (args) =>
        serviceRpc(h, 'pro_grant_v1', {
          p_user: m.id,
          p_expires_at: inDays(1),
          p_reason: 'staging tester',
          p_operator: 'verify',
          ...args,
        });
      for (const bad of [
        { p_expires_at: inDays(-1) },
        { p_expires_at: inDays(367) },
        { p_expires_at: null },
        { p_reason: '  ' },
        { p_reason: null },
        { p_operator: '' },
        { p_user: randomUUID() },
      ])
        assert.equal((await give(bad)).ok, false, JSON.stringify(bad));
      okData(await give({}), 'grant');
      assert.deepEqual(
        [(await status(m)).entitlement.state, (await status(m)).entitlement.source],
        ['pro_active', 'grant'],
      );
      await ai.revokePro(m);
      assert.equal(await state(m), 'revoked');
      assert.equal(
        await sql(
          `select string_agg(action||':'||(reason<>'')::text||':'||(operator_label<>'')::text, ',' order by id) from private.pro_grants where user_id='${m.id}'`,
        ),
        'grant:true:true,revoke:true:true',
      );
      for (const [name, args] of [
        [
          'pro_grant_v1',
          { p_user: m.id, p_expires_at: inDays(1), p_reason: 'me', p_operator: 'me' },
        ],
        ['pro_revoke_v1', { p_user: m.id, p_reason: 'me too', p_operator: 'me' }],
        ['store_apply_v1', { p_purchase: store.set(randomUUID(), { accountId: m.id }) }],
      ]) {
        assert.equal((await rpc(m, name, args)).status, 403, `${name} is refused to a member`);
        assert.equal((await h.rpc(name, args)).status, 401, `${name} is refused signed out`);
      }
      assert.equal((await h.rpc('pro_status_v1', {})).status, 401);
      for (const change of [
        `update private.pro_grants set action='grant' where user_id='${m.id}'`,
        `truncate private.pro_grants`,
        `update private.store_events set outcome='applied'`,
        `delete from private.store_events`,
        `truncate private.ai_allowance_events`,
        `update private.ai_allowance_events set event='release'`,
      ]) {
        const out = await ai.db.psql(['-c', change]);
        assert.notEqual(out.status, 0, `append-only: ${change}`);
      }
      assert.equal(
        await sql(`select count(*) from unnest(array['pro_grants','store_purchases','store_events','ai_allowance_events']) t,
          unnest(array['anon','authenticated']) r
          where has_table_privilege(r,'private.'||t,'select,insert,update,delete')`),
        '0',
      );
      assert.deepEqual(okData(await serviceRpc(h, 'personal_entity_gaps_v1', {}), 'gaps'), []);
      assert.equal(await sql(`select to_regclass('private.ai_testers')`), '', 'no test list left');
    },
  );

  // ------------------------------------------------------------------ purchase_verified
  await check(
    'purchase_verified is emitted once for each verified purchase, never for pending, restore, renewal or a grant',
    async () => {
      const emitted = (m) =>
        sql(
          `select count(*) from private.analytics_events e join private.analytics_subjects s on s.subject_id=e.subject_id
           where s.user_id='${m.id}' and e.event='purchase_verified'`,
        );
      const m = await free();
      await ai.grantPro(m);
      const token = randomUUID();
      store.set(token, { state: 'pending', expiresAt: null });
      await verify(m, token);
      assert.equal(await emitted(m), '0', 'a grant and a pending purchase');
      store.set(token, { state: 'active', trial: true, expiresAt: inDays(7) });
      await verify(m, token);
      assert.equal(await emitted(m), '1');
      await verify(m, token);
      store.set(token, { trial: false, expiresAt: inDays(37) });
      await webhook(token);
      await webhook(token);
      store.set(token, { state: 'revoked' });
      await webhook(token);
      store.set(token, { state: 'active' });
      await webhook(token);
      assert.equal(await emitted(m), '1', 'once for the whole life of the purchase');
      const second = randomUUID();
      store.set(second, { accountId: m.id });
      await webhook(second);
      assert.equal(await emitted(m), '2', 'another purchase is another event');
    },
  );

  // ------------------------------------------------------------------ the allowance
  const seedReservations = (m, kind, count, day = `(now() at time zone 'utc')::date`) =>
    sql(`insert into private.ai_allowance_events(owner_id,analysis_id,kind,usage_day,event)
      select '${m.id}',gen_random_uuid(),'${kind}',${day},'reserve' from generate_series(1,${count})`);

  await check(
    '20 text and 10 photo analyses a UTC day, counted apart; the next one is refused and costs nothing',
    async () => {
      const m = await member();
      const before = (await status(m)).allowance;
      assert.deepEqual(before.text, { limit: 20, used: 0, remaining: 20 });
      assert.deepEqual(before.photo, { limit: 10, used: 0, remaining: 10 });
      assert.equal(before.day, new Date().toISOString().slice(0, 10));
      assert.equal(Date.parse(before.resetsAt), Date.parse(`${before.day}T00:00:00Z`) + 86_400_000);
      for (let i = 0; i < 20; i += 1) {
        await queued(m, `meal ${i}`);
        await work();
      }
      assert.deepEqual((await status(m)).allowance.text, { limit: 20, used: 20, remaining: 0 });
      const spent = await ai.spent();
      await refused(m, 'ai_submit_v1', { p_request: describe(m, 'one more') }, 429, 'AI_QUOTA');
      assert.equal(await ai.spent(), spent);
      // Photos have their own ten.
      const photo = await ai.photo(m, jpegBytes(6_000, 1024, 768));
      await submit(m, request(m, { kind: 'photo', assetId: photo.assetId }));
      await work();
      await seedReservations(m, 'photo', 9);
      assert.equal((await status(m)).allowance.photo.remaining, 0);
      await refused(
        m,
        'ai_submit_v1',
        { p_request: request(m, { kind: 'photo', assetId: photo.assetId }) },
        429,
        'AI_QUOTA',
      );
    },
  );

  await check('two requests sent at once for the last place: exactly one is accepted', async () => {
    for (let i = 0; i < 4; i += 1) {
      const m = await member();
      await seedReservations(m, 'text', 19);
      const sent = await Promise.all(
        ['a', 'b'].map((t) => rpc(m, 'ai_submit_v1', { p_request: describe(m, t) })),
      );
      assert.deepEqual(sent.map((r) => r.status).sort(), [200, 429]);
      assert.equal((await status(m)).allowance.text.used, 20);
      await stopped(m);
    }
  });

  await check(
    'AC40: a reservation stays in the day it was made, and releasing it gives nothing back today',
    async () => {
      const m = await member();
      const body = await queued(m, 'before midnight');
      // The job was accepted yesterday: move it and its reservation there, as if midnight had passed.
      await sql(`set session_replication_role=replica;
        update private.ai_allowance_events set usage_day=usage_day-1 where analysis_id='${body.id}';
        update private.ai_analyses set usage_day=usage_day-1 where id='${body.id}'`);
      await seedReservations(m, 'text', 20);
      await ok(m, 'ai_cancel_v1', { p_id: body.id });
      const [first, last] = (await ledger(body.id)).split(',').map((e) => e.split(':')[1]);
      assert.equal(first, last, 'released in its own bucket');
      assert.notEqual(first, new Date().toISOString().slice(0, 10));
      assert.equal((await status(m)).allowance.text.remaining, 0);
      await refused(m, 'ai_submit_v1', { p_request: describe(m) }, 429, 'AI_QUOTA');
    },
  );

  // ------------------------------------------------------------------ AC40 races, with the order chosen
  /** Holds the analysis row, queues `first` then `second` behind it, and lets them run in that order. */
  async function inOrder(analysisId, first, second) {
    const held = await holdSql(
      ai.db.container,
      `select id from private.ai_analyses where id='${analysisId}' for update`,
    );
    const waiting = () =>
      sql(
        `select count(*) from pg_stat_activity where wait_event_type='Lock' and pid<>pg_backend_pid()`,
      ).then(Number);
    const queuedBehind = async (count) => {
      for (let i = 0; i < 100; i += 1) {
        if ((await waiting()) >= count) return;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      throw new Error(`only ${await waiting()} of ${count} calls are waiting on the lock`);
    };
    let results;
    try {
      const one = first();
      await queuedBehind(1);
      const two = second();
      await queuedBehind(2);
      results = [one, two];
    } finally {
      await held.release();
    }
    return Promise.all(results);
  }

  const losers = {
    cancel: {
      act: (m, id) => ok(m, 'ai_cancel_v1', { p_id: id }),
      ended: 'cancelled',
    },
    'permission withdrawal': {
      act: (m) => ok(m, 'ai_consent_set_v1', { p_decision: 'withdrawn' }),
      ended: 'permission_blocked',
    },
    'Pro revocation': { act: (m) => ai.revokePro(m), ended: 'permission_blocked' },
  };
  for (const [name, { act, ended }] of Object.entries(losers)) {
    await check(`AC40: ${name} against dispatch ends once, whichever wins`, async () => {
      for (const actorFirst of [true, false]) {
        const m = await member();
        const body = await queued(m, `${name} race`);
        const job = await claim();
        const actor = () => act(m, body.id);
        const dispatch = () => service('ai_dispatch_v1', DISPATCH(job));
        const [one, two] = await inOrder(
          body.id,
          actorFirst ? actor : dispatch,
          actorFirst ? dispatch : actor,
        );
        const answer = actorFirst ? two : one;
        if (actorFirst) {
          assert.notEqual(answer.status, 'reserved', 'no call is authorized');
          assert.equal((await get(m, body.id)).status, ended);
          assert.equal(await events(body.id), 'reserve,release');
        } else {
          assert.equal(answer.status, 'reserved');
          // The authorized call finishes; its allowance stays used.
          assert.equal(await events(body.id), 'reserve,consume');
          await service('ai_finish_v1', { p_dispatch: job.dispatchId, p_report: ANSWER });
          assert.equal(await events(body.id), 'reserve,consume');
        }
      }
    });
  }

  await check('AC40: expiry against dispatch ends once, whichever wins', async () => {
    for (const expiryFirst of [true, false]) {
      const m = await free();
      const token = randomUUID();
      store.set(token, { accountId: m.id });
      await webhook(token);
      await ok(m, 'ai_consent_set_v1', { p_decision: 'accepted' });
      const body = await queued(m, 'expiry race');
      const job = await claim();
      const expire = () =>
        sql(
          `update private.store_purchases set expires_at=now()-interval '1 second' where owner_id='${m.id}'`,
        );
      if (expiryFirst) await expire();
      const answer = await service('ai_dispatch_v1', DISPATCH(job));
      if (!expiryFirst) await expire();
      assert.equal(answer.status, expiryFirst ? 'blocked' : 'reserved');
      assert.equal(
        await events(body.id),
        expiryFirst ? 'reserve,release' : 'reserve,consume',
        'expiry before dispatch gives the place back; after it, the call keeps it',
      );
      await stopped(m);
    }
  });

  await check(
    'AC40: repeated cancels, withdrawals, revocations and the deadline at once release exactly once',
    async () => {
      for (let i = 0; i < 3; i += 1) {
        const m = await member();
        const body = await queued(m, 'all at once');
        await sql(`update private.ai_analyses set deadline=now() where id='${body.id}'`);
        await Promise.all([
          rpc(m, 'ai_cancel_v1', { p_id: body.id }),
          rpc(m, 'ai_cancel_v1', { p_id: body.id }),
          rpc(m, 'ai_consent_set_v1', { p_decision: 'withdrawn' }),
          rpc(m, 'ai_analysis_v1', { p_id: body.id }),
          serviceRpc(h, 'pro_revoke_v1', {
            p_user: m.id,
            p_reason: 'race',
            p_operator: 'verify',
          }),
          service('ai_job_claim_v1', { p_worker: 'racer', p_limit: 1, p_lease_seconds: 60 }),
        ]);
        assert.equal(await events(body.id), 'reserve,release');
      }
    },
  );

  await check(
    'AC40: a call cancelled after dispatch is given back only when nothing was billed',
    async () => {
      const release = (job) => service('ai_spend_release_v1', { p_dispatch: job.dispatchId });
      const fail = (job, retryable = false) =>
        service('ai_finish_v1', {
          p_dispatch: job.dispatchId,
          p_report: {
            outcome: 'failed',
            code: 'PROVIDER_UNAVAILABLE',
            retryable,
            costMicros: 0,
            worker: 'verify-pro',
          },
        });
      const started = async (m, text) => {
        const body = await queued(m, text);
        const job = await claim();
        assert.equal((await service('ai_dispatch_v1', DISPATCH(job))).status, 'reserved');
        return { body, job };
      };
      const due = (body) =>
        sql(
          `update private.jobs set run_after=now() where id=(select job_id from private.ai_analyses where id='${body.id}')`,
        );

      // The provider confirms it did no billable work: given back, once.
      const m = await member();
      const unbilled = await started(m, 'unbilled');
      await ok(m, 'ai_cancel_v1', { p_id: unbilled.body.id });
      await release(unbilled.job);
      await fail(unbilled.job);
      await fail(unbilled.job);
      assert.equal((await get(m, unbilled.body.id)).status, 'cancelled');
      assert.equal(await events(unbilled.body.id), 'reserve,consume,release');

      // Nothing is known (the money stays held): the place stays used.
      const unknown = await started(m, 'unknown');
      await ok(m, 'ai_cancel_v1', { p_id: unknown.body.id });
      await fail(unknown.job);
      assert.equal(await events(unknown.body.id), 'reserve,consume');

      // Cancelled between tries, every try unbilled: given back.
      const between = await started(m, 'between tries');
      await release(between.job);
      assert.equal((await fail(between.job, true)).status, 'retry');
      await ok(m, 'ai_cancel_v1', { p_id: between.body.id });
      assert.equal(await events(between.body.id), 'reserve,consume,release');

      // An earlier try may have been billed, so a later unbilled one gives nothing back.
      const mixed = await started(m, 'mixed');
      assert.equal((await fail(mixed.job, true)).status, 'retry');
      await due(mixed.body);
      const again = await claim();
      assert.equal((await service('ai_dispatch_v1', DISPATCH(again))).status, 'reserved');
      await ok(m, 'ai_cancel_v1', { p_id: mixed.body.id });
      await release(again);
      await fail(again);
      assert.equal(await events(mixed.body.id), 'reserve,consume');

      // Pro ends between tries: the retry needs a fresh check, and an unbilled job is given back.
      const lapsed = await started(m, 'lapsed');
      await release(lapsed.job);
      assert.equal((await fail(lapsed.job, true)).status, 'retry');
      await ai.revokePro(m);
      assert.equal((await get(m, lapsed.body.id)).status, 'permission_blocked');
      assert.equal(await events(lapsed.body.id), 'reserve,consume,release');
    },
  );
}

export const verifyPro = (options) => runPlanSuite('verify-pro', suite, options);

if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await verifyPro(projectDir ? { projectDir, expectedApiUrl } : {});
}
