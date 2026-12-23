import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { AI_MODEL } from '../../supabase/functions/_shared/ai/models.ts';
import { invokedDirectly } from './local-stack.mjs';
import { runPlanSuite } from './plans-harness.mjs';
import { database, exec, okData, rows, scalar, serviceRpc } from './account-harness.mjs';
import { AI1_PROJECT_ID } from './replay-ai1.mjs';

// AI-1: the spend checks that have to switch a guard off (a ledger row moved to another day, the caps removed). They run on the
// disposable AI-1 replay only and refuse any other database, so the shared stack is never weakened.

async function suite({ h, check, options, target }) {
  const db = database(options, target);
  if (db.container !== `supabase_db_${AI1_PROJECT_ID}`)
    throw new Error('Not the AI-1 replay; refusing to switch a guard off');
  const service = async (name, args) => okData(await serviceRpc(h, name, args), name);
  const summary = () => service('ai_spend_summary_v1', {});
  const room = async (day, month = day) => {
    const spent = await summary();
    await service('ai_spend_cap_set_v1', {
      p_daily_micros: spent.dayMicros + day,
      p_monthly_micros: spent.monthMicros + month,
    });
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
    service('ai_spend_settle_v1', {
      p_dispatch: dispatch,
      p_micros: micros,
      p_input_tokens: 1,
      p_output_tokens: 1,
      p_request: null,
    });
  const chargedDays = (dispatch) =>
    rows(
      db,
      `select charged_day::text from private.ai_spend_events where dispatch_id = '${dispatch}' order by id`,
    ).map((row) => row.charged_day);
  /** A 70 micro-USD reservation moved to another day, with what was spent before the move. */
  const moved = async (day) => {
    const id = randomUUID();
    assert.equal(await reserve(70, id), 'reserved');
    const before = await summary();
    exec(
      db,
      `begin;
       alter table private.ai_spend_events disable trigger user;
       update private.ai_spend_events set charged_day = ${day} where dispatch_id = '${id}';
       alter table private.ai_spend_events enable trigger user;
       commit;`,
    );
    return { id, before };
  };
  const UTC_TODAY = `(now() at time zone 'utc')::date`;
  const MONTH_START = `date_trunc('month', now() at time zone 'utc')::date`;
  const onTheFirst = () => scalar(db, `extract(day from ${UTC_TODAY})::int`) === 1;

  await check('with no cap configured every reservation is refused', async () => {
    // Inside a rolled-back transaction, so the history is left as it was.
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

  await check('a charge from earlier this month still counts against the monthly cap', async () => {
    await room(1_000_000);
    await moved(MONTH_START);
    await room(1_000_000, 10);
    assert.equal(await reserve(11), 'cap_exceeded');
    assert.equal(await reserve(10), 'reserved');
  });

  await check(
    'a settlement is charged to the day of its reservation, and an earlier day or month does not count today',
    async () => {
      await room(1_000_000);
      const lastMonth = await moved(`${MONTH_START} - 1`);
      let now = await summary();
      assert.equal(now.dayMicros, lastMonth.before.dayMicros - 70);
      assert.equal(now.monthMicros, lastMonth.before.monthMicros - 70);
      await settle(lastMonth.id, 50);
      assert.deepEqual(await summary(), now, 'a settlement of last month');
      const earlier = await moved(`${UTC_TODAY} - 1`);
      now = await summary();
      assert.equal(now.dayMicros, earlier.before.dayMicros - 70);
      // Yesterday is in this month except on the 1st.
      assert.equal(now.monthMicros, earlier.before.monthMicros - (onTheFirst() ? 70 : 0));
      await settle(earlier.id, 50);
      const [reserved, closed] = chargedDays(earlier.id);
      assert.equal(closed, reserved);
      assert.equal((await summary()).dayMicros, now.dayMicros);
    },
  );
}

export const main = (options) => runPlanSuite('ai-replay', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
