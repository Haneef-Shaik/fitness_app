import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { AI_MODEL, maxCostMicros } from '../../supabase/functions/_shared/ai/models.ts';
import {
  handleVerify,
  handleWebhook,
  memberFromAuth,
} from '../../supabase/functions/_shared/store/handler.ts';
import { proStatusSchema } from '../../packages/domain/src/pro.ts';
import { aiJobs } from './ai-jobs-harness.mjs';
import { withFoodCleanup } from './food-harness.mjs';
import { standInStore } from './store-stand-in.mjs';

// Shared plumbing for G15.api's two suites: the store handler with the stand-in verifier over the stack's real database and
// Auth, and reads of a member's status and allowance ledger.

export const HELD = maxCostMicros(AI_MODEL);
export const DISPATCH = (job) => ({
  p_dispatch: job.dispatchId,
  p_model: AI_MODEL.id,
  p_micros: HELD,
});

export async function proSetup(context) {
  const { h, ids, target } = context;
  withFoodCleanup(h, ids, [], []);
  const ai = aiJobs(context);
  const { service, sql, ok, rpc, member, describe, submit } = ai;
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
      await handleWebhook(
        new Request('http://local/billing-webhook-v1', {
          method: 'POST',
          ...store.notification(token, eventId),
        }),
        ports,
      ),
    );
  const verify = async (m, token) =>
    answerOf(
      await handleVerify(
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

  return {
    ai,
    store,
    ports,
    webhook,
    verify,
    status,
    state,
    free,
    ledger,
    events,
    claim,
    queued,
    stopped,
    upload,
  };
}
