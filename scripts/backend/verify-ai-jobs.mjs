import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { AI_MODEL, maxCostMicros } from '../../supabase/functions/_shared/ai/models.ts';
import { aiAnalysisSchema, aiFoodStatusSchema } from '../../packages/domain/src/foodAi.ts';
import { okData, serviceRpc } from './account-harness.mjs';
import { aiJobs, jpegBytes } from './ai-jobs-harness.mjs';
import { invokedDirectly } from './local-stack.mjs';
import { saveFood, withFoodCleanup } from './food-harness.mjs';
import { runPlanSuite } from './plans-harness.mjs';

// AI-3 (PRD 10.1-10.3; FD06-FD09; AC04 AI part, AC28, NF-09): food AI uploads, jobs, proposals and confirmation on a real
// database and storage, through the member RPCs and the worker-v1 handler with the test provider. Every account is synthetic
// and removed afterwards. It runs on the replay and in `pnpm backend:test`; the deployed function, the database's own wake-up
// and the allowance seam are verify-ai-jobs-replay.mjs.

const HELD = maxCostMicros(AI_MODEL);
/** NF-09: the server accepts a request in under a second. The round trip on loopback holds the server's time and more. */
const ACCEPT_LIMIT_MS = 1_000;
const ACCEPT_SAMPLES = 40;

async function suite(context) {
  const { check, h, ids } = context;
  const catalogue = [];
  withFoodCleanup(h, ids, catalogue, []);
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
    totals,
  } = ai;
  const found = await service('ai_spend_summary_v1');
  await ai.cap(1_000_000_000_000);

  await check(
    'food AI needs Pro and AI permission, and a refusal writes and spends nothing',
    async () => {
      const stranger = await member({ entitled: false });
      const silent = await member({ consented: false });
      const before = await ai.spent();
      await refused(
        stranger,
        'ai_submit_v1',
        { p_request: describe(stranger) },
        403,
        'PRO_REQUIRED',
      );
      await refused(
        silent,
        'ai_submit_v1',
        { p_request: describe(silent) },
        403,
        'CONSENT_REQUIRED',
      );
      for (const who of [stranger, silent]) assert.deepEqual(await ok(who, 'ai_analyses_v1'), []);
      assert.equal(await ai.spent(), before);
      const status = aiFoodStatusSchema.parse(await ok(silent, 'ai_food_status_v1'));
      assert.deepEqual([status.entitled, status.consented], [true, false]);
      for (const [who, hint] of [
        [stranger, 'PRO_REQUIRED'],
        [silent, 'CONSENT_REQUIRED'],
      ])
        await refused(
          who,
          'upload_intent_v1',
          {
            p_operation_id: randomUUID(),
            p_bytes: 100,
            p_content_type: 'image/jpeg',
            p_purpose: 'food_photo',
            p_variant: 'original',
          },
          403,
          hint,
        );
      assert.equal(
        (await ok(silent, 'image_usage_v1')).assets,
        0,
        'a refused photo takes no space',
      );
    },
  );

  await check(
    'AC04: a described meal becomes a proposal that changes no total, then counts once with the corrections',
    async () => {
      const m = await member();
      const empty = await totals(m);
      const sent = describe(m, '2 eggs and 1 roti, sabzi');
      const held = await ai.spent();
      const accepted = aiAnalysisSchema.parse(await submit(m, sent));
      assert.equal(accepted.status, 'queued');
      assert.equal(await ai.spent(), held + HELD, 'accept holds the most the call can cost');
      assert.deepEqual(await totals(m), empty);
      await work();
      const ready = aiAnalysisSchema.parse(await get(m, sent.id));
      assert.equal(ready.status, 'ready', ready.failureCode);
      assert.equal(ready.text, '2 eggs and 1 roti, sabzi');
      assert.equal(ready.model, AI_MODEL.id);
      assert.equal(ready.candidates.length, 3);
      assert.ok((await ai.spent()) < held + HELD, 'the real cost replaces the held amount');
      assert.deepEqual(await totals(m), empty, 'proposals never count');
      const raw = await sql(`select raw from private.ai_outputs where analysis_id='${sent.id}'`);
      assert.equal(JSON.parse(raw).items.length, 3);
      const proposed = await sql(
        `select candidates::text from private.ai_proposals where analysis_id='${sent.id}' and version=1`,
      );

      const [egg, roti] = ready.candidates;
      const rows = [
        confirmRow(egg, { quantity: 3, nutrients: { ...egg.nutrients, kcal: 234 } }),
        confirmRow(roti),
        {
          candidateId: randomUUID(),
          mealItemId: randomUUID(),
          name: 'Chai',
          quantity: 1,
          unit: 'cup',
          foodId: null,
          foodVersion: null,
          nutrients: { kcal: 60, protein: 2, carbs: 8, fat: 2, fibre: null },
        },
      ];
      const operationId = randomUUID();
      const done = aiAnalysisSchema.parse(await confirm(m, sent.id, rows, operationId));
      assert.equal(done.confirmed.length, 3);
      const after = await totals(m);
      assert.equal(after.days[0].nutrients.kcal.known, 234 + 110 + 60);
      assert.equal(
        await sql(`select raw from private.ai_outputs where analysis_id='${sent.id}'`),
        raw,
        'raw output stays unchanged',
      );
      assert.equal(
        await sql(
          `select candidates::text from private.ai_proposals where analysis_id='${sent.id}' and version=1`,
        ),
        proposed,
      );
      assert.equal(done.proposalVersion, 2);
      assert.deepEqual(
        done.candidates.map((c) => c.userCorrected),
        [true, false, false, true],
      );
      const items = await sql(
        `select label||'|'||quantity||'|'||unit||'|'||source||'|'||estimate from public.meal_items where owner_id='${m.id}' order by label`,
      );
      assert.deepEqual(items.split('\n'), [
        'Chai|1|cup|member-ai-review:v1|true',
        `Egg, boiled|3|piece|ai-estimate:${AI_MODEL.id}|true`,
        `Roti|1|piece|ai-estimate:${AI_MODEL.id}|true`,
      ]);

      // AC28: the same confirmation again, and the same rows under another operation and new meal ids, add nothing.
      await confirm(m, sent.id, rows, operationId);
      await confirm(
        m,
        sent.id,
        rows.map((row) => ({ ...row, mealItemId: randomUUID() })),
      );
      assert.equal((await totals(m)).days[0].nutrients.kcal.known, 404);
      assert.equal(
        await sql(`select count(*) from public.meal_items where owner_id='${m.id}'`),
        '3',
      );
      const edit = await ai.db.psql([
        '-c',
        `update private.ai_outputs set raw='{}' where analysis_id='${sent.id}'`,
      ]);
      assert.notEqual(edit.status, 0, 'raw output cannot be edited');
      assert.match(edit.stderr, /never changed/);
    },
  );

  await check(
    'AC28: confirmations sent at once create each item exactly once, and a part can be confirmed later',
    async () => {
      const m = await member();
      const sent = describe(m);
      await submit(m, sent);
      await work();
      const [egg, roti, sabzi] = (await get(m, sent.id)).candidates;
      const first = [confirmRow(egg)];
      const results = await Promise.all(
        Array.from({ length: 5 }, () =>
          confirm(
            m,
            sent.id,
            first.map((r) => ({ ...r, mealItemId: randomUUID() })),
          ),
        ),
      );
      assert.equal(
        new Set(results.map((r) => r.confirmed[0].mealItemId)).size,
        1,
        'one result for all',
      );
      assert.equal((await totals(m)).days[0].nutrients.kcal.known, 156);
      await refused(
        m,
        'ai_confirm_v1',
        {
          p_command: { operationId: randomUUID(), analysisId: sent.id, items: [confirmRow(sabzi)] },
        },
        400,
      );
      const later = await confirm(m, sent.id, [confirmRow(roti)]);
      assert.equal(later.confirmed.length, 2);
      assert.equal((await totals(m)).days[0].nutrients.kcal.known, 266);
      await ok(m, 'ai_dismiss_v1', { p_id: sent.id });
      await refused(
        m,
        'ai_confirm_v1',
        {
          p_command: {
            operationId: randomUUID(),
            analysisId: sent.id,
            items: [
              confirmRow(sabzi, {
                quantity: 1,
                unit: 'katori',
                nutrients: { kcal: 90, protein: null, carbs: null, fat: null, fibre: null },
              }),
            ],
          },
        },
        409,
        'AI_CLOSED',
      );
    },
  );

  await check(
    'a proposal that names a food of the member is computed from that food, and a changed quantity is recomputed',
    async () => {
      const m = await member();
      const foodId = await saveFood(h, m, {
        name: 'Roti',
        aliases: [],
        referenceQuantity: 40,
        referenceUnit: 'g',
        nutrients: { kcal: 100, protein: 3, carbs: 20, fat: 1, fibre: 2 },
        servings: [{ name: 'piece', quantity: 40, unit: 'g' }],
      });
      const sent = describe(m);
      await submit(m, sent);
      await work();
      const roti = (await get(m, sent.id)).candidates[1];
      assert.deepEqual(
        [roti.resolution, roti.foodId, roti.nutrients.kcal],
        ['catalog', foodId, 100],
      );
      // Another member's food is not found, whatever the client sends, and nothing is added.
      const theirs = await saveFood(h, await member(), {
        name: 'Their food',
        aliases: [],
        referenceQuantity: 40,
        referenceUnit: 'g',
        nutrients: { kcal: 500, protein: 3, carbs: 20, fat: 1, fibre: 2 },
        servings: [{ name: 'piece', quantity: 40, unit: 'g' }],
      });
      await refused(
        m,
        'ai_confirm_v1',
        {
          p_command: {
            operationId: randomUUID(),
            analysisId: sent.id,
            items: [confirmRow(roti, { foodId: theirs, foodVersion: null })],
          },
        },
        403,
      );
      assert.equal(
        await sql(`select count(*) from public.meal_items where owner_id='${m.id}'`),
        '0',
      );
      // The client's numbers are ignored for a catalogue food: the server computes them from the food.
      await confirm(m, sent.id, [
        confirmRow(roti, { quantity: 2, nutrients: { ...roti.nutrients, kcal: 9999 } }),
      ]);
      assert.equal((await totals(m)).days[0].nutrients.kcal.known, 200);
    },
  );

  await check(
    'AC28: a malformed, truncated, refused or non-food answer ends failed with the input kept and nothing proposed',
    async () => {
      for (const [marker, code] of [
        ['test:malformed', 'OUTPUT_INVALID'],
        ['test:truncated', 'OUTPUT_TRUNCATED'],
        ['test:refusal', 'PROVIDER_REFUSED'],
        ['test:not-food', 'NOT_FOOD'],
      ]) {
        const m = await member();
        const sent = describe(m, `lunch ${marker}`);
        await submit(m, sent);
        await work();
        const out = await get(m, sent.id);
        assert.deepEqual(
          [out.status, out.failureCode, out.text],
          ['failed', code, `lunch ${marker}`],
          marker,
        );
        assert.deepEqual(out.candidates, []);
        assert.equal(
          await sql(`select count(*) from private.ai_outputs where analysis_id='${sent.id}'`),
          '0',
        );
        assert.equal(
          await sql(`select allowance from private.ai_analyses where id='${sent.id}'`),
          // A delivered "not food" answer keeps the allowance; a failed provider restores it (PRD 10.3).
          code === 'NOT_FOOD' ? 'consumed' : 'released',
        );
        await refused(
          m,
          'ai_confirm_v1',
          {
            p_command: {
              operationId: randomUUID(),
              analysisId: sent.id,
              items: [
                confirmRow({
                  id: randomUUID(),
                  name: 'x',
                  quantity: 1,
                  unit: 'g',
                  foodId: null,
                  foodVersion: null,
                  nutrients: { kcal: 1, protein: null, carbs: null, fat: null, fibre: null },
                }),
              ],
            },
          },
          409,
          'AI_CLOSED',
        );
        // A manual retry is a new linked job with its own reservation.
        const retryId = randomUUID();
        const retried = await ok(m, 'ai_retry_v1', {
          p_id: sent.id,
          p_new_id: retryId,
          p_operation_id: randomUUID(),
        });
        assert.deepEqual(
          [retried.id, retried.retryOf, retried.status, retried.text],
          [retryId, sent.id, 'queued', `lunch ${marker}`],
        );
        await ok(m, 'ai_cancel_v1', { p_id: retryId });
      }
    },
  );

  await check(
    'a timeout or a 429 is retried after 5, 30 and 120 seconds, three times, each try under its own reservation',
    async () => {
      const m = await member();
      const sent = describe(m, 'test:timeout');
      await submit(m, sent);
      const before = ai.calls.length;
      const delays = [];
      const dispatches = [];
      for (let attempt = 0; attempt < 4; attempt += 1) {
        dispatches.push(
          await sql(`select dispatch_id from private.ai_analyses where id='${sent.id}'`),
        );
        await work();
        const wait = await sql(
          `select coalesce(round(extract(epoch from j.run_after-j.updated_at))::text,'') from private.jobs j join private.ai_analyses a on a.job_id=j.id where a.id='${sent.id}' and j.status='queued'`,
        );
        if (wait) delays.push(Number(wait));
        // Move the clock: the retry is due now, and the five minutes have not passed.
        await sql(
          `update private.jobs set run_after=now() where id=(select job_id from private.ai_analyses where id='${sent.id}')`,
        );
        await sql(
          `update private.ai_analyses set deadline=now()+interval '5 minutes' where id='${sent.id}'`,
        );
      }
      assert.deepEqual(delays, [5, 30, 120]);
      assert.equal(new Set(dispatches).size, 4);
      assert.equal(ai.calls.length - before, 4, 'one provider call a try, and no fifth');
      const out = await get(m, sent.id);
      assert.deepEqual([out.status, out.failureCode], ['failed', 'PROVIDER_UNAVAILABLE']);
      // A timeout may have been billed: every try stays charged.
      assert.equal(
        await sql(
          `select sum(private_charge) from (select coalesce((select f.micros from private.ai_spend_events f where f.dispatch_id=r.dispatch_id and f.kind<>'reserve'),r.micros) as private_charge from private.ai_spend_events r where r.kind='reserve' and r.dispatch_id in (${dispatches.map((d) => `'${d}'`).join(',')})) x`,
        ),
        String(4 * HELD),
      );
    },
  );

  await check(
    'AC28: a hit cap, or a cap of zero, refuses the request with nothing written',
    async () => {
      const m = await member();
      const before = await ai.spent();
      await ai.cap(before + HELD - 1);
      try {
        await refused(m, 'ai_submit_v1', { p_request: describe(m) }, 429, 'AI_CAP');
        await ai.cap(0);
        await refused(m, 'ai_submit_v1', { p_request: describe(m) }, 429, 'AI_CAP');
        assert.deepEqual(await ok(m, 'ai_analyses_v1'), []);
        assert.equal(await sql(`select count(*) from private.jobs where user_id='${m.id}'`), '0');
        assert.equal(await ai.spent(), before);
      } finally {
        await ai.cap(1_000_000_000_000);
      }
    },
  );

  await check(
    'AC28: a retry under a hit cap is refused and keeps the failed analysis',
    async () => {
      const m = await member();
      const sent = describe(m, 'lunch test:malformed');
      await submit(m, sent);
      await work();
      await ai.cap(await ai.spent());
      try {
        await refused(
          m,
          'ai_retry_v1',
          { p_id: sent.id, p_new_id: randomUUID(), p_operation_id: randomUUID() },
          429,
          'AI_CAP',
        );
        assert.equal(await sql(`select count(*) from private.jobs where user_id='${m.id}'`), '1');
        const kept = await get(m, sent.id);
        assert.deepEqual([kept.status, kept.text], ['failed', 'lunch test:malformed']);
      } finally {
        await ai.cap(1_000_000_000_000);
      }
    },
  );

  await check('a status read still open does not stop a wake from claiming the job', async () => {
    const m = await member();
    const sent = describe(m);
    await submit(m, sent);
    let poll;
    try {
      poll = await ai.openReads(m, sent.id);
      assert.equal(poll.status, 'queued');
      const run = await work();
      const left = await sql(`select status from private.ai_analyses where id='${sent.id}'`);
      assert.equal(left, 'ready', `the wake claimed ${run.claimed} and left the job ${left}`);
    } finally {
      await poll?.release();
      // A job this check left queued must not be taken by a later check's worker.
      await ok(m, 'ai_cancel_v1', { p_id: sent.id });
    }
  });

  await check(
    'at most two analyses run at once, and a replayed submit answers with the first',
    async () => {
      const m = await member();
      const one = describe(m, 'first');
      await submit(m, one);
      await submit(m, describe(m, 'second'));
      await refused(m, 'ai_submit_v1', { p_request: describe(m, 'third') }, 429, 'AI_BUSY');
      const held = await ai.spent();
      assert.equal((await submit(m, one)).id, one.id);
      assert.equal(await ai.spent(), held, 'a replay reserves nothing');
      await refused(m, 'ai_submit_v1', { p_request: { ...one, text: 'changed' } }, 400, '22023');
      for (const row of await ok(m, 'ai_analyses_v1'))
        await ok(m, 'ai_cancel_v1', { p_id: row.id });
      assert.equal(await ai.spent(), held - 2 * HELD, 'cancelling a queued job releases its money');

      const crowd = await member();
      const sentAtOnce = await Promise.all(
        ['a', 'b', 'c'].map((t) =>
          ai.rpc(crowd, 'ai_submit_v1', { p_request: describe(crowd, t) }),
        ),
      );
      assert.equal(sentAtOnce.filter((r) => r.ok).length, 2);
      for (const row of await ok(crowd, 'ai_analyses_v1'))
        await ok(crowd, 'ai_cancel_v1', { p_id: row.id });
      const twin = await member();
      const same = describe(twin, 'twice at once');
      const both = await Promise.all([submit(twin, same), submit(twin, same)]);
      assert.deepEqual(
        both.map((r) => r.id),
        [same.id, same.id],
      );
      assert.equal(await sql(`select count(*) from private.jobs where user_id='${twin.id}'`), '1');
      await ok(twin, 'ai_cancel_v1', { p_id: same.id });
      // Cancelling frees a slot, never the hour: the 61st in one hour is refused.
      for (let i = 1; i < 60; i += 1) {
        const body = describe(twin, `n${i}`);
        await submit(twin, body);
        await ok(twin, 'ai_cancel_v1', { p_id: body.id });
      }
      await refused(twin, 'ai_submit_v1', { p_request: describe(twin) }, 429, 'AI_QUOTA');
    },
  );

  await check(
    'cancel and withdrawal before dispatch forbid the call; after dispatch the result stays private',
    async () => {
      const m = await member();
      const queued = describe(m, 'cancel me');
      await submit(m, queued);
      assert.equal((await ok(m, 'ai_cancel_v1', { p_id: queued.id })).status, 'cancelled');
      const calls = ai.calls.length;
      await work();
      assert.equal(ai.calls.length, calls);

      const withdrawn = describe(m, 'withdraw me');
      await submit(m, withdrawn);
      await ok(m, 'ai_consent_set_v1', { p_decision: 'withdrawn' });
      assert.equal((await get(m, withdrawn.id)).status, 'permission_blocked');
      await work();
      assert.equal(ai.calls.length, calls);
      await ok(m, 'ai_consent_set_v1', { p_decision: 'accepted' });

      // Entitlement lost between claim and dispatch: the database refuses the dispatch.
      const lapsed = describe(m, 'lapse');
      await submit(m, lapsed);
      const [job] = await service('ai_job_claim_v1', {
        p_worker: 'verify',
        p_limit: 1,
        p_lease_seconds: 60,
      });
      assert.equal(job.analysisId, lapsed.id);
      // Access ends by the clock, so only the dispatch itself can notice.
      await sql(
        `insert into private.pro_grants(user_id,action,expires_at,reason,operator_label) values('${m.id}','grant',now(),'lapsed','verify')`,
      );
      assert.deepEqual(
        await service('ai_dispatch_v1', {
          p_dispatch: job.dispatchId,
          p_model: AI_MODEL.id,
          p_micros: HELD,
        }),
        { status: 'blocked' },
      );
      assert.deepEqual(
        [(await get(m, lapsed.id)).status, (await get(m, lapsed.id)).failureCode],
        ['permission_blocked', 'PRO_REQUIRED'],
      );
      await ai.grantPro(m);

      // Permission gone between claim and dispatch, without the close that the RPC does itself.
      const unwilling = describe(m, 'no longer willing');
      await submit(m, unwilling);
      const [held] = await service('ai_job_claim_v1', {
        p_worker: 'verify',
        p_limit: 1,
        p_lease_seconds: 60,
      });
      await sql(`insert into public.consent_events(owner_id,purpose,version,decision,source,recorded_at)
        values('${m.id}','ai_processing','verify','withdrawn','settings',clock_timestamp())`);
      const late = { p_dispatch: held.dispatchId, p_model: AI_MODEL.id, p_micros: HELD };
      assert.deepEqual(await service('ai_dispatch_v1', late), { status: 'blocked' });
      assert.equal((await get(m, unwilling.id)).failureCode, 'CONSENT_REQUIRED');
      assert.deepEqual(await service('ai_dispatch_v1', late), { status: 'closed' });
      assert.deepEqual(await service('ai_dispatch_v1', { ...late, p_dispatch: randomUUID() }), {
        status: 'unknown',
      });
      await ok(m, 'ai_consent_set_v1', { p_decision: 'accepted' });

      const unclaimed = describe(m, 'nobody has it');
      await submit(m, unclaimed);
      const id = await sql(
        `select dispatch_id from private.ai_analyses where id='${unclaimed.id}'`,
      );
      assert.deepEqual(await service('ai_dispatch_v1', { ...late, p_dispatch: id }), {
        status: 'not_claimed',
      });
      await ok(m, 'ai_cancel_v1', { p_id: unclaimed.id });

      const flying = describe(m, 'in flight');
      await submit(m, flying);
      const [claimed] = await service('ai_job_claim_v1', {
        p_worker: 'verify',
        p_limit: 1,
        p_lease_seconds: 60,
      });
      const dispatch = { p_dispatch: claimed.dispatchId, p_model: AI_MODEL.id, p_micros: HELD };
      assert.deepEqual(await service('ai_dispatch_v1', { ...dispatch, p_micros: HELD - 1 }), {
        status: 'mismatch',
      });
      assert.deepEqual(await service('ai_dispatch_v1', dispatch), { status: 'reserved' });
      assert.deepEqual(
        await service('ai_dispatch_v1', dispatch),
        { status: 'duplicate' },
        'one dispatch per ID',
      );
      const answer = {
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
      const asked = await ok(m, 'ai_cancel_v1', { p_id: flying.id });
      assert.deepEqual([asked.status, asked.cancelRequested], ['processing', true]);
      await service('ai_finish_v1', { p_dispatch: claimed.dispatchId, p_report: answer });
      const out = await get(m, flying.id);
      assert.deepEqual([out.status, out.candidates], ['cancelled', []]);

      const recalled = describe(m, 'withdrawn in flight');
      await submit(m, recalled);
      const [sent] = await service('ai_job_claim_v1', {
        p_worker: 'verify',
        p_limit: 1,
        p_lease_seconds: 60,
      });
      await service('ai_dispatch_v1', { ...dispatch, p_dispatch: sent.dispatchId });
      await ok(m, 'ai_consent_set_v1', { p_decision: 'withdrawn' });
      assert.equal((await get(m, recalled.id)).cancelRequested, true);
      await service('ai_finish_v1', { p_dispatch: sent.dispatchId, p_report: answer });
      const hidden = await get(m, recalled.id);
      assert.deepEqual([hidden.status, hidden.candidates], ['cancelled', []]);
    },
  );

  await check(
    'a ready proposal can still be read and confirmed after Pro ends and permission is withdrawn, with no model call',
    async () => {
      const m = await member();
      const sent = describe(m);
      await submit(m, sent);
      await work();
      await ai.revokePro(m);
      await ok(m, 'ai_consent_set_v1', { p_decision: 'withdrawn' });
      const calls = ai.calls.length;
      const [egg] = (await get(m, sent.id)).candidates;
      assert.equal((await confirm(m, sent.id, [confirmRow(egg)])).confirmed.length, 1);
      assert.equal(ai.calls.length, calls);
    },
  );

  await check(
    'a job ends within five minutes without a worker, and a lost call is never sent again',
    async () => {
      const m = await member();
      const waiting = describe(m, 'no worker');
      const held = await ai.spent();
      const accepted = await submit(m, waiting);
      assert.equal(
        Math.round((Date.parse(accepted.deadline) - Date.parse(accepted.acceptedAt)) / 1000),
        300,
      );
      await sql(`update private.ai_analyses set deadline=now() where id='${waiting.id}'`);
      const late = await get(m, waiting.id);
      assert.deepEqual(
        [late.status, late.failureCode, late.text],
        ['failed', 'TIMEOUT', 'no worker'],
      );
      assert.equal(await ai.spent(), held, 'nothing was sent, so the money is released');

      const lost = describe(m, 'lost worker');
      await submit(m, lost);
      const [job] = await service('ai_job_claim_v1', {
        p_worker: 'gone',
        p_limit: 1,
        p_lease_seconds: 60,
      });
      await service('ai_dispatch_v1', {
        p_dispatch: job.dispatchId,
        p_model: AI_MODEL.id,
        p_micros: HELD,
      });
      await sql(
        `update private.jobs set lease_expires_at=now() where id=(select job_id from private.ai_analyses where id='${lost.id}')`,
      );
      const calls = ai.calls.length;
      await work();
      const ended = await get(m, lost.id);
      assert.deepEqual([ended.status, ended.failureCode], ['failed', 'PROVIDER_UNCERTAIN']);
      assert.equal(ai.calls.length, calls);
      assert.equal(await ai.spent(), held + HELD, 'it may have been billed');
      // A late answer from the lost worker is not accepted.
      assert.deepEqual(
        await service('ai_finish_v1', {
          p_dispatch: job.dispatchId,
          p_report: {
            outcome: 'failed',
            code: 'PROVIDER_UNAVAILABLE',
            retryable: true,
            worker: 'gone',
          },
        }),
        { status: 'stale' },
      );
    },
  );

  await check(
    'a claimed job that was never dispatched is handed out again after its lease',
    async () => {
      const m = await member();
      const sent = describe(m, 'reclaim');
      await submit(m, sent);
      const [first] = await service('ai_job_claim_v1', {
        p_worker: 'gone',
        p_limit: 1,
        p_lease_seconds: 60,
      });
      await sql(
        `update private.jobs set lease_expires_at=now() where id=(select job_id from private.ai_analyses where id='${sent.id}')`,
      );
      const [again] = await service('ai_job_claim_v1', {
        p_worker: 'next',
        p_limit: 1,
        p_lease_seconds: 60,
      });
      assert.deepEqual([again.analysisId, again.dispatchId], [sent.id, first.dispatchId]);
      await service('ai_dispatch_v1', {
        p_dispatch: again.dispatchId,
        p_model: AI_MODEL.id,
        p_micros: HELD,
      });
      const report = { outcome: 'failed', code: 'IMAGE_UNAVAILABLE', retryable: true };
      assert.deepEqual(
        await service('ai_finish_v1', {
          p_dispatch: first.dispatchId,
          p_report: { ...report, worker: 'gone' },
        }),
        { status: 'stale' },
      );
      assert.equal((await get(m, sent.id)).status, 'processing');
      assert.equal(
        (
          await service('ai_finish_v1', {
            p_dispatch: again.dispatchId,
            p_report: { ...report, worker: 'next', retryable: false },
          })
        ).status,
        'failed',
      );
    },
  );

  await check(
    'a photo is private, size-checked and analysed from its stored bytes; HEIC and oversize pictures never reach the model',
    async () => {
      const m = await member();
      const good = await ai.photo(m, jpegBytes(5_000, 2048, 1536));
      assert.equal(good.finalized.status, 'active');
      const sent = request(m, { kind: 'photo', assetId: good.assetId });
      assert.equal((await submit(m, sent)).assetId, good.assetId);
      const before = ai.calls.length;
      await work();
      const ready = await get(m, sent.id);
      assert.equal(ready.status, 'ready', ready.failureCode);
      assert.equal(ready.text, null);
      assert.equal(ai.calls.length, before + 1);
      assert.equal(Buffer.from(ai.calls.at(-1).image.data, 'base64').length, 5_000);

      const big = await ai.photo(m, jpegBytes(5_000, 3000, 2000));
      const large = request(m, { kind: 'photo', assetId: big.assetId });
      await submit(m, large);
      await work();
      assert.equal((await get(m, large.id)).failureCode, 'IMAGE_TOO_LARGE');
      assert.equal(ai.calls.length, before + 1);

      // Over 5 MiB is refused before anything is reserved.
      await refused(
        m,
        'upload_intent_v1',
        {
          p_operation_id: randomUUID(),
          p_bytes: 5_242_881,
          p_content_type: 'image/jpeg',
          p_purpose: 'food_photo',
          p_variant: 'original',
        },
        413,
        'PAYLOAD_TOO_LARGE',
      );
      const heic = randomUUID();
      await sql(`insert into public.assets(id,owner_id,object_path,purpose,variant,content_type,reserved_bytes,bytes,status,operation_id,request_hash,expires_at)
      values('${heic}','${m.id}','${m.id}/${heic}','food_photo','original','image/heic',100,100,'active',gen_random_uuid(),'seed',now())`);
      await refused(
        m,
        'ai_submit_v1',
        { p_request: request(m, { kind: 'photo', assetId: heic }) },
        400,
        '22023',
      );
      const other = await member();
      await refused(
        other,
        'ai_submit_v1',
        { p_request: request(other, { kind: 'photo', assetId: good.assetId }) },
        400,
        '22023',
      );
      const out = await h.call('/functions/v1/personal-image-url-v1', {
        method: 'POST',
        token: other.token,
        body: { action: 'download', assetId: good.assetId },
      });
      assert.equal(out.status, 404, 'another member has no URL for the photo');
      const open = await h.call(`/storage/v1/object/public/personal-images/${good.objectPath}`);
      assert.equal(open.ok, false, 'the bucket is private');
      await sql(`delete from public.assets where id='${heic}'`);
    },
  );

  await check(
    'temporary photos are removed: unsaved ones after 30 days, and a deleted analysis at once',
    async () => {
      const m = await member();
      const photo = await ai.photo(m);
      const sent = request(m, { kind: 'photo', assetId: photo.assetId });
      await submit(m, sent);
      await work();
      const fresh = await ai.photo(m);
      await sql(
        `update public.assets set created_at=now()-interval '31 days' where id='${photo.assetId}'`,
      );
      const swept = await work();
      assert.equal(swept.purged, 1);
      assert.equal(
        await sql(`select status from public.assets where id='${photo.assetId}'`),
        'deleted',
      );
      assert.equal(
        await sql(`select count(*) from storage.objects where name='${photo.objectPath}'`),
        '0',
      );
      assert.equal(
        await sql(`select status from public.assets where id='${fresh.assetId}'`),
        'active',
      );
      assert.equal((await get(m, sent.id)).assetId, null);
      assert.equal((await get(m, sent.id)).status, 'ready', 'the proposal outlives its photo');

      const [egg] = (await get(m, sent.id)).candidates;
      await confirm(m, sent.id, [confirmRow(egg)]);
      const gone = await ok(m, 'ai_delete_v1', { p_id: sent.id });
      assert.deepEqual([gone.deleted, gone.text, gone.candidates], [true, null, []]);
      assert.equal(
        await sql(`select count(*) from private.ai_outputs where analysis_id='${sent.id}'`),
        '0',
      );
      assert.equal((await totals(m)).days[0].nutrients.kcal.known, 156, 'confirmed food stays');
      assert.deepEqual(await ok(m, 'ai_analyses_v1'), []);

      const assetStatus = (id) => sql(`select status from public.assets where id='${id}'`);
      const shared = await ai.photo(m);
      const first = request(m, { kind: 'photo', assetId: shared.assetId });
      await submit(m, first);
      await ok(m, 'ai_cancel_v1', { p_id: first.id });
      const second = await ok(m, 'ai_retry_v1', {
        p_id: first.id,
        p_new_id: randomUUID(),
        p_operation_id: randomUUID(),
      });
      await work();
      await ok(m, 'ai_delete_v1', { p_id: first.id });
      assert.equal(await assetStatus(shared.assetId), 'active', 'the retry still uses it');
      await ok(m, 'ai_delete_v1', { p_id: second.id });
      assert.equal(await assetStatus(shared.assetId), 'deleting');
      await work();
      assert.equal(await assetStatus(shared.assetId), 'deleted');

      const abandoned = randomUUID();
      await sql(`insert into public.assets(id,owner_id,object_path,purpose,variant,content_type,reserved_bytes,status,operation_id,request_hash,expires_at)
        values('${abandoned}','${m.id}','${m.id}/${abandoned}','food_photo','original','image/jpeg',100,'reserved',gen_random_uuid(),'seed',now())`);
      await work();
      assert.equal(await assetStatus(abandoned), 'reserved', 'not yet a day old');
      await sql(
        `update public.assets set created_at=now()-interval '25 hours' where id='${abandoned}'`,
      );
      await work();
      assert.equal(await assetStatus(abandoned), 'deleted');
    },
  );

  await check(
    'another member and a signed-out caller reach nothing, and the worker RPCs are the service role alone',
    async () => {
      const owner = await member();
      const other = await member();
      const sent = describe(owner, 'private lunch');
      await submit(owner, sent);
      await work();
      const [egg] = (await get(owner, sent.id)).candidates;
      for (const [name, args] of [
        ['ai_analysis_v1', { p_id: sent.id }],
        ['ai_cancel_v1', { p_id: sent.id }],
        ['ai_dismiss_v1', { p_id: sent.id }],
        ['ai_delete_v1', { p_id: sent.id }],
        ['ai_retry_v1', { p_id: sent.id, p_new_id: randomUUID(), p_operation_id: randomUUID() }],
        [
          'ai_confirm_v1',
          {
            p_command: { operationId: randomUUID(), analysisId: sent.id, items: [confirmRow(egg)] },
          },
        ],
      ])
        await refused(other, name, args, 404, 'NOT_FOUND');
      await refused(other, 'ai_submit_v1', { p_request: sent }, 400, '22023');
      assert.deepEqual(await ok(other, 'ai_analyses_v1'), []);
      const anonymous = await h.rpc('ai_analyses_v1', {});
      assert.equal(anonymous.status, 401, 'signed out');
      for (const [name, args] of [
        ['ai_job_claim_v1', { p_worker: 'member', p_limit: 1, p_lease_seconds: 60 }],
        ['ai_dispatch_v1', { p_dispatch: randomUUID(), p_model: AI_MODEL.id, p_micros: HELD }],
        ['ai_finish_v1', { p_dispatch: randomUUID(), p_report: { outcome: 'failed' } }],
        [
          'pro_grant_v1',
          {
            p_user: other.id,
            p_expires_at: new Date(Date.now() + 3_600_000).toISOString(),
            p_reason: 'self service',
            p_operator: 'member',
          },
        ],
        ['ai_images_expired_v1', { p_limit: 1 }],
        ['ai_image_purged_v1', { p_asset_id: randomUUID() }],
      ])
        assert.equal(
          (await ai.rpc(owner, name, args)).status,
          403,
          `${name} is refused to a member`,
        );
      assert.equal(
        await sql(`select count(*) from unnest(array['ai_analyses','ai_outputs','ai_proposals','ai_confirmations','pro_grants']) t,
          unnest(array['anon','authenticated']) r
          where has_table_privilege(r,'private.'||t,'select,insert,update,delete')`),
        '0',
        'no member or visitor privilege on an AI table',
      );
    },
  );

  await check('every AI table is in the personal-entity registry', async () => {
    const gaps = okData(await serviceRpc(h, 'personal_entity_gaps_v1', {}), 'gaps');
    assert.deepEqual(gaps, []);
  });

  await check('a finished analysis leaves an inbox notice that opens it', async () => {
    const m = await member();
    const sent = describe(m);
    await submit(m, sent);
    await work();
    const inbox = await ok(m, 'notifications_v1');
    assert.deepEqual(
      inbox.items.map((n) => [n.kind, n.destination]),
      [['ai_ready', `food/analysis/${sent.id}`]],
    );
  });

  await check(
    `NF-09: ${ACCEPT_SAMPLES} requests are each accepted in under ${ACCEPT_LIMIT_MS} ms`,
    async () => {
      const m = await member();
      const times = [];
      for (let i = 0; i < ACCEPT_SAMPLES; i += 1) {
        const body = describe(m, `sample meal ${i}`);
        const started = performance.now();
        await submit(m, body);
        times.push(performance.now() - started);
        await ok(m, 'ai_cancel_v1', { p_id: body.id });
      }
      const sorted = [...times].sort((a, b) => a - b);
      const at = (q) =>
        Math.round(sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] * 10) / 10;
      const measured = {
        samples: times.length,
        p50Ms: at(0.5),
        p95Ms: at(0.95),
        maxMs: Math.round(sorted.at(-1) * 10) / 10,
        limitMs: ACCEPT_LIMIT_MS,
      };
      process.stdout.write(`NF-09 accept: ${JSON.stringify(measured)}\n`);
      if (process.env.AI3_NF09_OUT)
        writeFileSync(process.env.AI3_NF09_OUT, `${JSON.stringify(measured, null, 2)}\n`);
      assert.ok(measured.maxMs < ACCEPT_LIMIT_MS, JSON.stringify(measured));
    },
  );

  // The cap that was in force comes back; a stack that had none is left refusing everything.
  await service('ai_spend_cap_set_v1', {
    p_daily_micros: found.dayCapMicros ?? 0,
    p_monthly_micros: found.monthCapMicros ?? 0,
  });
}

export const verifyAiJobs = (options) => runPlanSuite('verify-ai-jobs', suite, options);

if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await verifyAiJobs(projectDir ? { projectDir, expectedApiUrl } : {});
}
