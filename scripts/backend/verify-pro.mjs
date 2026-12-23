import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { handleVerify, handleWebhook } from '../../supabase/functions/_shared/store/handler.ts';
import {
  storeVerifyResponseSchema,
  verifiedPurchaseSchema,
} from '../../packages/domain/src/pro.ts';
import { okData, serviceRpc } from './account-harness.mjs';
import { invokedDirectly } from './local-stack.mjs';
import { runPlanSuite } from './plans-harness.mjs';
import { proSetup } from './pro-harness.mjs';
import { inDays } from './store-stand-in.mjs';

// G15.api (PRD 18, 18.1; AC12, AC27): the Pro entitlement on a real database, through the member RPCs, the operator RPCs, the
// store handler with the stand-in verifier and the AI worker with the test provider. The allowance and its races are
// verify-pro-allowance.mjs. Every account is synthetic and removed afterwards. The real store is OW-23's.

/** Every order of a list. */
const orders = (list) =>
  list.length < 2
    ? [list]
    : list.flatMap((first, i) =>
        orders([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [first, ...rest]),
      );

async function suite(context) {
  const { check, h, target } = context;
  const pro = await proSetup(context);
  const { ai, store, ports, webhook, verify, status, state, free, queued, events, upload } = pro;
  const { service, sql, ok, rpc, refused, member, describe, request, get, work } = ai;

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

  // ------------------------------------------------------------------ AC44, the Pro part (G15.app)
  await check(
    'AC44: after Pro ends, a ready proposal is confirmed with no new AI call, and nothing is evicted',
    async () => {
      const m = await member();
      const picture = await ai.photo(m);
      const pictured = request(m, { kind: 'photo', assetId: picture.assetId });
      await ai.submit(m, pictured);
      const written = await queued(m, '2 eggs and 1 roti');
      await work();
      const proposals = [await get(m, pictured.id), await get(m, written.id)];
      assert.deepEqual(
        proposals.map((p) => p.status),
        ['ready', 'ready'],
      );
      const kept = () =>
        sql(
          `select (select count(*) from private.ai_analyses where owner_id='${m.id}' and deleted_at is null)||'/'||
            (select count(*) from private.ai_proposals p join private.ai_analyses a on a.id=p.analysis_id where a.owner_id='${m.id}')||'/'||
            (select string_agg(status,',') from public.assets where owner_id='${m.id}')`,
        );
      const before = await kept();
      const calls = ai.calls.length;
      await ai.revokePro(m);
      assert.equal(await state(m), 'revoked');
      for (const p of proposals) {
        const done = await ai.confirm(m, p.id, [ai.confirmRow(p.candidates[0])]);
        assert.equal(done.confirmed.length, 1);
      }
      assert.equal(
        await sql(
          `select count(*) from public.meal_items where owner_id='${m.id}' and deleted_at is null`,
        ),
        '2',
        'each confirmed row counts once',
      );
      await work();
      assert.equal(ai.calls.length, calls, 'zero provider calls');
      assert.equal(await kept(), before, 'analyses, proposals and the photo are still there');
      const url = await h.call('/functions/v1/personal-image-url-v1', {
        method: 'POST',
        token: m.token,
        body: { action: 'download', assetId: picture.assetId },
      });
      assert.equal(url.status, 200, 'the member can still view the photo');
      await ok(m, 'account_export_request_v1', { p_operation_id: randomUUID() });
      await ok(m, 'ai_delete_v1', { p_id: pictured.id });
      await refused(m, 'ai_submit_v1', { p_request: describe(m) }, 403, 'PRO_REQUIRED');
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
      const paid = store.set(randomUUID(), { accountId: m.id });
      await service('store_apply_v1', { p_purchase: paid });
      assert.equal(await state(m), 'pro_active');
      await service('store_apply_v1', { p_purchase: { ...paid, state: 'revoked' } });
      assert.equal(await state(m), 'revoked', 'a tie, the refund second');
      await assert.rejects(
        service('store_apply_v1', {
          p_purchase: { ...paid, asOf: new Date(Date.now() + 3_600_000).toISOString() },
        }),
        'an answer from the future would freeze the purchase',
      );
      await assert.rejects(
        service('store_apply_v1', {
          p_purchase: { ...paid, asOf: new Date(Date.now() + 3_600_000).toISOString() },
        }),
        /Invalid store time/,
      );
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
      const forged = await handleWebhook(
        new Request('http://local/billing-webhook-v1', {
          method: 'POST',
          headers: { ...signed.headers, 'x-standin-signature': 'ab'.repeat(32) },
          body: signed.body,
        }),
        ports,
      );
      assert.equal(forged.status, 401);
      const unknown = await webhook(randomUUID());
      assert.deepEqual([unknown.status, unknown.body.code], [503, 'PURCHASE_UNKNOWN']);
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
      const anonymous = await handleVerify(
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

  await check('AC27: a refund notification ends a queued analysis and releases it', async () => {
    const m = await free();
    const token = randomUUID();
    store.set(token, { accountId: m.id });
    await webhook(token);
    const body = await queued(m, 'refunded while waiting');
    store.set(token, { state: 'revoked' });
    await webhook(token);
    const after = await get(m, body.id);
    assert.deepEqual([after.status, after.failureCode], ['permission_blocked', 'PRO_REQUIRED']);
    assert.equal(await events(body.id), 'reserve,release');
  });

  await check(
    'AC27: a paid answer stamped like the pending one wins, and asking again adds no record',
    async () => {
      const m = await free();
      const token = randomUUID();
      const pending = store.set(token, { accountId: m.id, state: 'pending', expiresAt: null });
      const apply = (p, extra) => service('store_apply_v1', { p_purchase: p, ...extra });
      const paid = { ...pending, state: 'active', expiresAt: inDays(30) };
      await apply(pending);
      await apply(paid);
      assert.equal(await state(m), 'pro_active');
      await apply(pending);
      assert.equal(await state(m), 'pro_active', 'the pending answer does not come back');

      const records = () => sql(`select count(*) from private.store_events`).then(Number);
      const before = await records();
      // A store that stamps each read: the same purchase read later is not a change.
      const later = new Date(Date.parse(paid.asOf) + 1).toISOString();
      assert.equal((await apply({ ...paid, asOf: later }, { p_user: m.id })).outcome, 'unchanged');
      assert.equal(await records(), before);
      const other = await free();
      for (let i = 0; i < 3; i += 1) {
        store.set(token, { state: 'active', expiresAt: paid.expiresAt });
        assert.equal((await verify(other, token)).status, 409);
      }
      assert.equal(await records(), before + 1, 'a repeated conflict is recorded once');
    },
  );

  await check(
    'a notification is deduplicated with the other provider callbacks, once',
    async () => {
      const token = randomUUID();
      store.set(token, {});
      const event = `callback-${token}`;
      await webhook(token, event);
      assert.equal((await webhook(token, event)).body.outcome, 'duplicate');
      assert.equal(
        await sql(
          `select count(*) from private.webhook_events where provider='standin' and event_id='${event}'`,
        ),
        '1',
      );
    },
  );

  await check(
    'an inactive or banned account takes no purchase; one the store names stays with it',
    async () => {
      const away = await free();
      const other = await free();
      const token = randomUUID();
      await sql(`update public.profiles set status='disabled' where id='${away.id}'`);
      store.set(token, { accountId: away.id });
      assert.equal((await webhook(token)).status, 200);
      const claimed = await verify(other, token);
      assert.deepEqual([claimed.status, claimed.body.code], [409, 'PURCHASE_IN_USE']);
      assert.equal(await state(other), 'free');
      assert.equal(
        await sql(`select private.pro_entitlement('${away.id}')->>'state'`),
        'free',
        'nothing while the account is not active',
      );
      assert.equal((await verify(away, token)).status, 401);
      await sql(`update public.profiles set status='active' where id='${away.id}'`);
      assert.equal(
        await sql(`select private.pro_entitlement('${away.id}')->>'state'`),
        'pro_active',
      );

      const banned = await free();
      const unclaimed = randomUUID();
      store.set(unclaimed, {});
      await sql(
        `update auth.users set banned_until=now()+interval '1 day' where id='${banned.id}'`,
      );
      assert.equal((await verify(banned, unclaimed)).status, 401);
      assert.equal(
        await sql(`select count(*) from private.store_purchases where owner_id='${banned.id}'`),
        '0',
      );
    },
  );

  await check(
    'the deployed store function says no store is configured and records nothing',
    async () => {
      const m = await free();
      const ask = (path, extra) =>
        h.call(`/functions/v1/${path}`, {
          method: 'POST',
          body: { provider: 'standin', token: 'anything' },
          ...extra,
        });
      const count = () => sql(`select count(*) from private.store_events`);
      const before = await count();
      for (const path of ['billing-webhook-v1', 'store-v1/verify']) {
        const out = await ask(path, { token: m.token });
        assert.deepEqual([out.status, out.data?.code], [503, 'STORE_NOT_CONFIGURED'], path);
      }
      // With no header at all, as a store sends it (the harness's own calls add the API key).
      const bare = async (path) =>
        (
          await fetch(`${target.apiUrl}/functions/v1/${path}`, {
            method: 'POST',
            body: '{}',
          })
        ).status;
      assert.equal(await bare('billing-webhook-v1'), 503, 'a store carries no token');
      assert.equal(await bare('store-v1/verify'), 401, 'purchases need a token');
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
      const lapsed = await free();
      await sql(
        `insert into private.pro_grants(user_id,action,expires_at,reason,operator_label) values('${lapsed.id}','grant',now()-interval '1 second','lapsed','verify')`,
      );
      assert.equal(await state(lapsed), 'expired');
      await refused(lapsed, 'ai_submit_v1', { p_request: describe(lapsed) }, 403, 'PRO_REQUIRED');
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
}

export const verifyPro = (options) => runPlanSuite('verify-pro', suite, options);

if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await verifyPro(projectDir ? { projectDir, expectedApiUrl } : {});
}
