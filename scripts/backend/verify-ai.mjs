import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createAiGateway } from '../../supabase/functions/_shared/ai/gateway.ts';
import { rpcSpendLedger } from '../../supabase/functions/_shared/ai/ledger.ts';
import { AI_MODEL, maxCostMicros } from '../../supabase/functions/_shared/ai/models.ts';
import { testProvider } from '../../supabase/functions/_shared/ai/test-provider.ts';
import { invokedDirectly } from './local-stack.mjs';
import { activeMember, runPlanSuite } from './plans-harness.mjs';
import { database, exec, execError, okData, rows, scalar, serviceRpc } from './account-harness.mjs';

// AI-1, the AI spend cap (PRD 10.3; DEC-08) over the real ledger: the gateway with the test provider, and the service RPCs of
// 20261230090000_ai1_spend_ledger.sql. The ledger is append-only, so a run never deletes: every cap is set relative to what the
// stack has already spent, and the run ends by setting both caps to zero, which refuses every call.

const RESERVE = maxCostMicros(AI_MODEL);
const request = (dispatchId = randomUUID()) => ({
  dispatchId,
  kind: 'text',
  text: '2 eggs',
  instructions: 'List the food.',
  schema: { type: 'object' },
  parse: (value) => value,
});

async function suite({ h, check, ids, options, target }) {
  const db = database(options, target);
  const service = async (name, args) => okData(await serviceRpc(h, name, args), name);
  const summary = () => service('ai_spend_summary_v1', {});
  /** Leaves exactly `day` and `month` micro-USD of room above what is already spent. */
  const room = async (day, month = day) => {
    const spent = await summary();
    await service('ai_spend_cap_set_v1', {
      p_daily_micros: spent.dayMicros + day,
      p_monthly_micros: spent.monthMicros + month,
    });
    return spent;
  };
  const reserve = async (micros, dispatch = randomUUID()) =>
    (
      await service('ai_spend_reserve_v1', {
        p_dispatch: dispatch,
        p_model: AI_MODEL.id,
        p_kind: 'text',
        p_micros: micros,
      })
    ).status;
  const settle = async (dispatch, micros) =>
    (
      await service('ai_spend_settle_v1', {
        p_dispatch: dispatch,
        p_micros: micros,
        p_input_tokens: 1,
        p_output_tokens: 1,
        p_request: null,
      })
    ).status;
  const release = async (dispatch) =>
    (await service('ai_spend_release_v1', { p_dispatch: dispatch })).status;
  /** The gateway over the real ledger, with a provider that counts its calls. */
  const gateway = () => {
    const provider = testProvider();
    const counted = { calls: 0 };
    const ai = createAiGateway({
      provider: {
        ...provider,
        complete: (r) => ((counted.calls += 1), provider.complete(r)),
      },
      ledger: rpcSpendLedger(service),
    });
    return { ai, counted };
  };
  const events = (dispatch) =>
    rows(
      db,
      `select kind, micros, charged_day::text, model, request_kind, input_tokens, output_tokens
         from private.ai_spend_events where dispatch_id = '${dispatch}' order by id`,
    );

  try {
    await check('with no cap configured every reservation is refused', async () => {
      // Inside a rolled-back transaction, so the append-only history is left as it was.
      const out = db.psql(
        ['-qAt'],
        `begin;
         alter table private.ai_spend_caps disable trigger user;
         delete from private.ai_spend_caps;
         select private.ai_spend_reserve('${randomUUID()}', '${AI_MODEL.id}', 'text', 1)->>'status';
         rollback;`,
      );
      assert.equal(out.status, 0, out.stderr);
      assert.equal(out.stdout.trim(), 'not_configured');
    });

    await check('a tiny cap stops the gateway before the provider is called', async () => {
      await room(1);
      const before = await summary();
      const { ai, counted } = gateway();
      const dispatch = randomUUID();
      assert.deepEqual(await ai.analyse(request(dispatch)), { ok: false, code: 'CAP_EXCEEDED' });
      assert.equal(counted.calls, 0);
      assert.deepEqual(events(dispatch), []);
      assert.deepEqual(await summary(), before);
    });

    await check(
      'with room for one call the first runs and is settled at its cost and the second is refused',
      async () => {
        const spent = await room(RESERVE);
        const { ai, counted } = gateway();
        const dispatch = randomUUID();
        const first = await ai.analyse(request(dispatch));
        assert.equal(first.ok, true, JSON.stringify(first));
        assert.equal(first.costMicros, 8000);
        assert.deepEqual(await ai.analyse(request()), { ok: false, code: 'CAP_EXCEEDED' });
        assert.equal(counted.calls, 1);
        const day = scalar(db, `(now() at time zone 'utc')::date::text`);
        assert.deepEqual(events(dispatch), [
          {
            kind: 'reserve',
            micros: RESERVE,
            charged_day: day,
            model: AI_MODEL.id,
            request_kind: 'text',
            input_tokens: null,
            output_tokens: null,
          },
          {
            kind: 'settle',
            micros: 8000,
            charged_day: day,
            model: null,
            request_kind: null,
            input_tokens: 1000,
            output_tokens: 200,
          },
        ]);
        const after = await summary();
        assert.equal(after.dayMicros, spent.dayMicros + 8000);
        assert.equal(after.monthMicros, spent.monthMicros + 8000);
      },
    );

    await check('the daily cap and the monthly cap each bind on their own', async () => {
      await room(10, 1_000_000);
      assert.equal(await reserve(11), 'cap_exceeded', 'daily');
      await room(1_000_000, 10);
      assert.equal(await reserve(11), 'cap_exceeded', 'monthly');
      await room(10);
      assert.equal(await reserve(10), 'reserved', 'exactly at the cap');
      assert.equal(await reserve(1), 'cap_exceeded', 'one over');
    });

    await check(
      'a second reservation made while the first is uncommitted waits for it and is refused',
      async () => {
        await room(100);
        const held = spawn(
          'docker',
          ['exec', '-i', db.container, 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-qAt'],
          { stdio: ['pipe', 'pipe', 'pipe'] },
        );
        let printed = '';
        let announce;
        const reserved = new Promise((done) => (announce = done));
        const closed = new Promise((done) => held.on('close', done));
        held.stdout.on('data', (data) => {
          printed += data;
          if (printed.includes('reserved')) announce();
        });
        held.stdin.end(
          `begin;
           select private.ai_spend_reserve('${randomUUID()}', '${AI_MODEL.id}', 'text', 100)->>'status';
           select pg_sleep(3);
           commit;`,
        );
        await Promise.race([reserved, closed]);
        assert.match(printed, /reserved/);
        const started = Date.now();
        const second = await reserve(100);
        assert.equal(second, 'cap_exceeded');
        assert.ok(Date.now() - started > 1000, 'the second reservation did not wait');
        assert.equal(await closed, 0);
      },
    );

    await check('many reservations at once never pass the cap', async () => {
      const spent = await room(250);
      const out = await Promise.all(Array.from({ length: 8 }, () => reserve(100)));
      assert.equal(out.filter((status) => status === 'reserved').length, 2, out.join());
      assert.equal((await summary()).dayMicros, spent.dayMicros + 200);
    });

    await check('a dispatch ID permits one call only, whatever became of it', async () => {
      await room(1_000_000);
      const open = randomUUID();
      const settled = randomUUID();
      const released = randomUUID();
      for (const id of [open, settled, released]) assert.equal(await reserve(5, id), 'reserved');
      await settle(settled, 2);
      await release(released);
      for (const id of [open, settled, released]) assert.equal(await reserve(5, id), 'duplicate');
      const { ai, counted } = gateway();
      assert.deepEqual(await ai.analyse(request(open)), { ok: false, code: 'DUPLICATE_DISPATCH' });
      assert.equal(counted.calls, 0);
    });

    await check(
      'settling replaces the reservation with the cost, a release frees it, and the first of either is final',
      async () => {
        const spent = await room(1_000_000);
        const a = randomUUID();
        const b = randomUUID();
        const c = randomUUID();
        for (const id of [a, b, c]) await reserve(100, id);
        assert.equal((await summary()).dayMicros, spent.dayMicros + 300, 'open reservations count');
        assert.equal(await settle(a, 40), 'settled');
        assert.equal(await release(b), 'released');
        // A provider that costs more than was reserved is recorded as it was.
        assert.equal(await settle(c, 170), 'settled');
        assert.equal((await summary()).dayMicros, spent.dayMicros + 210);
        assert.equal(await settle(a, 1), 'already_final');
        assert.equal(await release(a), 'already_final');
        assert.equal(await settle(b, 90), 'already_final');
        assert.equal((await summary()).dayMicros, spent.dayMicros + 210);
        assert.equal(await settle(randomUUID(), 1), 'unknown');
        assert.equal(await release(randomUUID()), 'unknown');
      },
    );

    await check(
      'a settlement is charged to the day of its reservation, and an earlier day or month does not count today',
      async () => {
        await room(1_000_000);
        const backdate = async (days) => {
          const id = randomUUID();
          await reserve(70, id);
          const before = await summary();
          exec(
            db,
            `begin;
             alter table private.ai_spend_events disable trigger user;
             update private.ai_spend_events set charged_day = ${days} where dispatch_id = '${id}';
             alter table private.ai_spend_events enable trigger user;
             commit;`,
          );
          return { id, before };
        };
        const month = `date_trunc('month', now() at time zone 'utc')::date`;
        const lastMonth = await backdate(`${month} - 1`);
        let now = await summary();
        assert.equal(now.dayMicros, lastMonth.before.dayMicros - 70);
        assert.equal(now.monthMicros, lastMonth.before.monthMicros - 70);
        await settle(lastMonth.id, 50);
        assert.deepEqual(await summary(), now, 'a settlement of last month');
        const earlier = await backdate(`(now() at time zone 'utc')::date - 1`);
        now = await summary();
        assert.equal(now.dayMicros, earlier.before.dayMicros - 70);
        // Yesterday is in this month except on the 1st.
        const first = scalar(db, `extract(day from now() at time zone 'utc')::int`) === 1;
        assert.equal(now.monthMicros, earlier.before.monthMicros - (first ? 70 : 0));
        await settle(earlier.id, 50);
        const [reserved, closed] = events(earlier.id);
        assert.equal(closed.charged_day, reserved.charged_day);
        assert.equal((await summary()).dayMicros, now.dayMicros);
      },
    );

    await check('the ledger and the caps are append-only', async () => {
      await room(100);
      await reserve(1);
      for (const table of ['private.ai_spend_events', 'private.ai_spend_caps'])
        for (const sql of [
          `update ${table} set created_at = now()`,
          `delete from ${table}`,
          `truncate ${table}`,
        ])
          assert.match(execError(db, sql) ?? '', /append-only/, sql);
    });

    await check('amounts that are not positive whole numbers are refused', async () => {
      await room(1_000_000);
      for (const [name, args] of [
        ['ai_spend_reserve_v1', { p_micros: 0 }],
        ['ai_spend_reserve_v1', { p_micros: -5 }],
        ['ai_spend_reserve_v1', { p_micros: null }],
        ['ai_spend_reserve_v1', { p_dispatch: null }],
        ['ai_spend_reserve_v1', { p_model: 'Bad Model' }],
        ['ai_spend_reserve_v1', { p_kind: 'audio' }],
        ['ai_spend_cap_set_v1', { p_daily_micros: -1, p_monthly_micros: 1 }],
        ['ai_spend_cap_set_v1', { p_daily_micros: 1, p_monthly_micros: null }],
      ]) {
        const body =
          name === 'ai_spend_reserve_v1'
            ? {
                p_dispatch: randomUUID(),
                p_model: AI_MODEL.id,
                p_kind: 'text',
                p_micros: 1,
                ...args,
              }
            : args;
        assert.equal(
          (await serviceRpc(h, name, body)).ok,
          false,
          `${name} ${JSON.stringify(args)}`,
        );
      }
      const open = randomUUID();
      await reserve(5, open);
      const negative = await serviceRpc(h, 'ai_spend_settle_v1', {
        p_dispatch: open,
        p_micros: -5,
        p_input_tokens: 1,
        p_output_tokens: 1,
        p_request: null,
      });
      assert.equal(negative.ok, false);
    });

    await check('no member or visitor can reach the ledger or change a cap', async () => {
      const member = await activeMember(h, 'ai-spend', ids);
      const dispatch = randomUUID();
      const calls = {
        ai_spend_reserve_v1: {
          p_dispatch: dispatch,
          p_model: AI_MODEL.id,
          p_kind: 'text',
          p_micros: 1,
        },
        ai_spend_settle_v1: {
          p_dispatch: dispatch,
          p_micros: 0,
          p_input_tokens: 0,
          p_output_tokens: 0,
          p_request: null,
        },
        ai_spend_release_v1: { p_dispatch: dispatch },
        ai_spend_summary_v1: {},
        ai_spend_cap_set_v1: { p_daily_micros: 1, p_monthly_micros: 1 },
      };
      for (const [name, body] of Object.entries(calls))
        for (const token of [member.token, undefined]) {
          const out = await h.rpc(name, body, token);
          assert.ok([401, 403].includes(out.status), `${name}: ${out.status}`);
        }
      for (const sql of [
        'select * from private.ai_spend_events',
        `insert into private.ai_spend_caps(daily_micros, monthly_micros) values (1, 1)`,
        `select private.ai_spend_reserve('${dispatch}', '${AI_MODEL.id}', 'text', 1)`,
      ])
        for (const role of ['anon', 'authenticated'])
          assert.match(
            execError(db, `begin; set local role ${role}; ${sql}; rollback;`) ?? '',
            /permission denied/,
            `${role}: ${sql}`,
          );
      assert.deepEqual(events(dispatch), []);
    });

    await check(
      'the ledger holds no account column, so erasure and export have nothing to miss',
      async () => {
        assert.deepEqual(await service('personal_entity_gaps_v1', {}), []);
      },
    );
  } finally {
    await serviceRpc(h, 'ai_spend_cap_set_v1', { p_daily_micros: 0, p_monthly_micros: 0 });
  }
}

export const main = (options) => runPlanSuite('ai', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
