import assert from 'node:assert/strict';
import { AI_MODEL } from '../../supabase/functions/_shared/ai/models.ts';
import { invokedDirectly, REPO_ROOT, spawnRunner } from './local-stack.mjs';
import { activeMember, runPlanSuite } from './plans-harness.mjs';
import { okData, serviceRpc } from './account-harness.mjs';

// AI-1: the deployed ai-check-v1 in the real Edge runtime of the AI-1 replay, which sets AI_PROVIDER=test for its functions.
// It runs on that replay only: a stack without the setting cannot start the function at all, which is the point of it. A call
// that answers 200 shows the runtime's own SUPABASE_URL is one the guard counts as local.

async function suite({ h, check, ids, options }) {
  const service = async (name, args) => okData(await serviceRpc(h, name, args), name);
  const stack = JSON.parse(
    spawnRunner(
      'pnpm',
      ['exec', 'supabase', 'status', '-o', 'json', '--workdir', options.projectDir ?? REPO_ROOT],
      { cwd: REPO_ROOT },
    ).stdout,
  );
  const call = (body, extra = { admin: true, token: stack.SERVICE_ROLE_KEY }) =>
    h.call('/functions/v1/ai-check-v1', { method: 'POST', body, ...extra });
  const cap = (micros) =>
    service('ai_spend_cap_set_v1', { p_daily_micros: micros, p_monthly_micros: micros });
  const spent = async () => (await service('ai_spend_summary_v1', {})).dayMicros;

  try {
    await check(
      'the check function refuses a member, the public key and a forged token',
      async () => {
        const member = await activeMember(h, 'ai-check', ids);
        await cap(100_000_000);
        const before = await spent();
        const forged = `x.${Buffer.from('{"role":"service_role"}').toString('base64url')}.y`;
        for (const extra of [{ token: member.token }, {}, { token: forged }])
          assert.equal((await call({ sample: 'text' }, extra)).status, 401);
        assert.equal(await spent(), before);
      },
    );

    await check('the deployed check runs both samples and spends their cost', async () => {
      for (const [sample, costMicros] of [
        ['text', 8000],
        ['photo', 22000],
      ]) {
        const before = await spent();
        const out = await call({ sample });
        assert.equal(out.status, 200, `${sample}: ${out.status} ${JSON.stringify(out.data)}`);
        assert.deepEqual(
          [out.data.provider, out.data.model, out.data.costMicros],
          ['test', AI_MODEL.id, costMicros],
        );
        assert.equal(await spent(), before + costMicros);
      }
    });

    await check(
      'a tiny cap makes the deployed check answer CAP_EXCEEDED and spend nothing',
      async () => {
        const before = await spent();
        await cap(before + 1);
        const out = await call({ sample: 'text' });
        assert.deepEqual([out.status, out.data], [429, { sample: 'text', code: 'CAP_EXCEEDED' }]);
        assert.equal(await spent(), before);
      },
    );
  } finally {
    await cap(0);
  }
}

export const main = (options) => runPlanSuite('ai-function', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
