import { randomUUID } from 'node:crypto';
import { exec, rows, scalar } from './account-harness.mjs';
import { nutrients } from './food-harness.mjs';
import { ok } from './gym-fixtures.mjs';
import { localDate } from './plans-harness.mjs';

// PL-10: one analysis driven through AI-3's own member RPCs, so the event catalog is checked against the real
// confirmations table and not only a stand-in. Runs only where AI-3's migration is applied, on a disposable replay: it
// adds a spend cap when there is none, and gives the account a day's Pro grant.

/** Submits a text meal as a Pro member and marks its call dispatched, as the worker would before asking the model. */
async function submitThroughAi(h, db, who) {
  const call = async (name, body) => ok(await h.rpc(name, body, who.token));
  if (scalar(db, 'select count(*) from private.ai_spend_caps') === 0)
    exec(
      db,
      'insert into private.ai_spend_caps(daily_micros,monthly_micros) values (100000000,1000000000)',
    );
  exec(
    db,
    `insert into private.pro_grants(user_id,action,expires_at,reason,operator_label)
     values ('${who.id}','grant',now()+interval '1 day','analytics fixture','verify')`,
  );
  await call('ai_consent_set_v1', { p_decision: 'accepted' });
  const analysisId = randomUUID();
  const submitOp = randomUUID();
  await call('ai_submit_v1', {
    p_request: {
      id: analysisId,
      operationId: submitOp,
      kind: 'text',
      text: 'Sentinel paneer curry and two rotis',
      date: localDate(who.timezone),
      category: 'lunch',
      timezone: who.timezone,
    },
  });
  const dispatch = scalar(
    db,
    `select dispatch_id from private.ai_analyses where id = '${analysisId}'`,
  );
  exec(
    db,
    `update private.ai_analyses set status = 'processing', dispatched_at = now() where id = '${analysisId}'`,
  );
  return { call, analysisId, submitOp, dispatch };
}

/** The worker's report for a dispatched call, through AI-3's own finishing routine. */
const finish = (db, dispatch, report) =>
  exec(db, `select private.ai_finish('${dispatch}', '${JSON.stringify(report)}'::jsonb)`);

/** A call the provider refuses for good: AI-3 closes the analysis as failed. Returns the submit's operation id. */
export async function failThroughAi(h, db, who) {
  const { submitOp, dispatch } = await submitThroughAi(h, db, who);
  finish(db, dispatch, {
    outcome: 'failed',
    code: 'PROVIDER_UNAVAILABLE',
    retryable: false,
    costMicros: 0,
  });
  return { submitOp };
}

/** Submits, lets the model side answer with two items, and confirms both twice. Returns the operation ids. */
export async function confirmThroughAi(h, db, who) {
  const { call, analysisId, submitOp, dispatch } = await submitThroughAi(h, db, who);
  const item = (name) => ({
    name,
    quantity: 1,
    unit: 'serving',
    nutrients: nutrients(200),
    confidence: 'medium',
    assumptions: [],
  });
  finish(db, dispatch, {
    outcome: 'ready',
    raw: '{}',
    model: 'test-model',
    promptVersion: 'p1',
    inputTokens: 1,
    outputTokens: 1,
    costMicros: 1,
    items: [item('Sentinel curry'), item('Sentinel roti')],
  });
  const [{ candidates }] = rows(
    db,
    `select candidates from private.ai_proposals where analysis_id = '${analysisId}'`,
  );
  const confirmOp = randomUUID();
  const items = candidates.map((candidate) => ({
    candidateId: candidate.id,
    mealItemId: randomUUID(),
    name: candidate.name,
    quantity: 1,
    unit: 'serving',
    nutrients: candidate.nutrients,
  }));
  const command = { p_command: { operationId: confirmOp, analysisId, items } };
  await call('ai_confirm_v1', command);
  await call('ai_confirm_v1', command);
  return { submitOp, confirmOp, mealItemIds: items.map((entry) => entry.mealItemId) };
}
