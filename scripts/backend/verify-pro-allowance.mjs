import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { AI_MODEL } from '../../supabase/functions/_shared/ai/models.ts';
import { serviceRpc } from './account-harness.mjs';
import { holdSql, jpegBytes } from './ai-jobs-harness.mjs';
import { invokedDirectly } from './local-stack.mjs';
import { runPlanSuite } from './plans-harness.mjs';
import { DISPATCH, proSetup } from './pro-harness.mjs';

// G15.api (PRD 10.3; AC40): the daily AI allowance on a real database, its limits and its races. Races are run with the order
// chosen: a held transaction queues the two calls on the analysis row, one way round and then the other.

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

async function suite(context) {
  const { check, h } = context;
  const pro = await proSetup(context);
  const { ai, store, webhook, status, free, ledger, events, claim, queued, stopped } = pro;
  const { service, sql, ok, rpc, refused, member, describe, request, submit, get, work } = ai;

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

  await check("yesterday's used allowance does not count today", async () => {
    const m = await member();
    const yesterday = `(now() at time zone 'utc')::date-1`;
    await seedReservations(m, 'text', 20, yesterday);
    await seedReservations(m, 'photo', 10, yesterday);
    const { text, photo } = (await status(m)).allowance;
    assert.deepEqual([text.used, photo.used, text.remaining, photo.remaining], [0, 0, 20, 10]);
    await queued(m, 'a new day');
    assert.equal((await status(m)).allowance.text.used, 1);
    await stopped(m);
  });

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
      after: 'cancelled',
    },
    'permission withdrawal': {
      act: (m) => ok(m, 'ai_consent_set_v1', { p_decision: 'withdrawn' }),
      ended: 'permission_blocked',
      after: 'cancelled',
    },
    // A call already authorized when Pro ends still gives the member its result (PRD 18).
    'Pro revocation': {
      act: (m) => ai.revokePro(m),
      ended: 'permission_blocked',
      after: 'ready',
    },
  };
  for (const [name, { act, ended, after }] of Object.entries(losers)) {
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
          assert.equal((await get(m, body.id)).status, after);
          assert.equal(await events(body.id), 'reserve,consume');
        }
      }
    });
  }

  for (const storeState of ['revoked', 'expired']) {
    await check(
      `AC40: a store notification (${storeState}) against dispatch ends once, whichever wins`,
      async () => {
        for (const storeFirst of [true, false]) {
          const m = await free();
          const token = randomUUID();
          store.set(token, { accountId: m.id });
          await webhook(token);
          const body = await queued(m, `${storeState} race`);
          const job = await claim();
          const tell = () => {
            store.set(token, { state: storeState });
            return webhook(token);
          };
          const dispatch = () => service('ai_dispatch_v1', DISPATCH(job));
          const [one, two] = await inOrder(
            body.id,
            storeFirst ? tell : dispatch,
            storeFirst ? dispatch : tell,
          );
          const [told, answer] = storeFirst ? [one, two] : [two, one];
          assert.equal(told.status, 200);
          if (storeFirst) {
            assert.notEqual(answer.status, 'reserved', 'no call is authorized');
            assert.equal((await get(m, body.id)).status, 'permission_blocked');
            assert.equal(await events(body.id), 'reserve,release');
          } else {
            assert.equal(answer.status, 'reserved');
            await service('ai_finish_v1', { p_dispatch: job.dispatchId, p_report: ANSWER });
            assert.equal((await get(m, body.id)).status, 'ready');
            assert.equal(await events(body.id), 'reserve,consume');
          }
        }
      },
    );
  }

  await check('AC40: expiry by the clock against dispatch ends once, whichever wins', async () => {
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
        const answers = await Promise.all([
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
        for (const [n, answer] of answers.entries())
          assert.ok(answer.status === undefined || answer.status < 500, `call ${n} failed`);
        assert.equal(await events(body.id), 'reserve,release');
        assert.equal(
          await sql(
            `select count(*) from private.ai_spend_events e join private.ai_analyses a on a.dispatch_id=e.dispatch_id
               where a.id='${body.id}' and e.kind='release'`,
          ),
          '1',
          'the money is released once',
        );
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

export const verifyProAllowance = (options) => runPlanSuite('verify-pro-allowance', suite, options);

if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await verifyProAllowance(projectDir ? { projectDir, expectedApiUrl } : {});
}
