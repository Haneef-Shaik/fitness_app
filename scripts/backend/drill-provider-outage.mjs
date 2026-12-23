import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { createAiGateway } from '../../supabase/functions/_shared/ai/gateway.ts';
import { ProviderError } from '../../supabase/functions/_shared/ai/provider.ts';
import { testProvider } from '../../supabase/functions/_shared/ai/test-provider.ts';
import { handleAiWorker, workerLedger } from '../../supabase/functions/_shared/ai/worker.ts';
import { withRequestLog } from '../../supabase/functions/_shared/log.ts';
import { okData, serviceRpc } from './account-harness.mjs';
import { aiJobs } from './ai-jobs-harness.mjs';
import { foodMeal, grams, logMeal, saveFood, withFoodCleanup } from './food-harness.mjs';
import { startedWorkout, setOp } from './logging-harness.mjs';
import { invokedDirectly } from './local-stack.mjs';
import { evaluate, loadRules, notify, signalsFromLogs } from './ops-alerts.mjs';
import { startSink } from './ops-sink.mjs';
import { applyOk, localDate, operation, runPlanSuite } from './plans-harness.mjs';
import { flagsMayBeSwitched } from './replay-pl9.mjs';

// PL-9 boxes 1 to 3: the "provider outage" section of docs/operations/RUNBOOK.md, exercised end to end on a disposable
// replay. A fake AI provider goes down; members' analyses fail through the real worker and database; the checked-in rules are
// evaluated on the real signals and the alert is posted to a local sink; the operator switches AI off as the runbook says; a
// workout is logged while it is off; the provider recovers and AI is switched on again. The transcript is printed, and written
// to PL9_DRILL_OUT when that is set.

async function suite(context) {
  const { check, h, ids, target, io } = context;
  if (!flagsMayBeSwitched(target.apiUrl)) {
    io.stdout.write('skipped: the drill switches AI off, so it runs on a replay or in CI\n');
    await check('the flags of this stack read as on, and the drill leaves them alone', async () => {
      const flags = okData(await serviceRpc(h, 'feature_flags_v1', {}), 'feature_flags_v1');
      assert.ok(flags.every((row) => row.enabled));
    });
    return;
  }
  withFoodCleanup(h, ids, [], []);
  const ai = aiJobs(context);
  const service = async (name, args = {}) => okData(await serviceRpc(h, name, args), name);
  const transcript = [];
  const say = (step, detail = '') => {
    const line = `${new Date().toISOString()}  ${step}${detail ? `  ${detail}` : ''}`;
    transcript.push(line);
    io.stdout.write(`${line}\n`);
  };
  const logLines = [];
  let down = true;
  const healthy = testProvider();
  const provider = {
    ...healthy,
    complete: async (request) => {
      if (down) throw new ProviderError('PROVIDER_UNAVAILABLE', 'no');
      return healthy.complete(request);
    },
  };
  const workerRpc = (name, args) => service(name, args);
  const gateway = createAiGateway({ provider, ledger: workerLedger(workerRpc) });
  const worker = withRequestLog(
    'worker-v1',
    (request, log) =>
      handleAiWorker(request, {
        env: () => 'test',
        rpc: workerRpc,
        gateway,
        store: { read: async () => null, remove: async () => true },
        sleep: async () => undefined,
        log,
      }),
    { write: (line) => logLines.push(line) },
  );
  const work = () =>
    worker(
      new Request('http://local/worker-v1', {
        method: 'POST',
        headers: { authorization: `Bearer ${ai.serviceKey}` },
      }),
    );
  /** Runs the worker until nothing is queued, bringing each retry forward instead of waiting for it. */
  const drain = async () => {
    for (let pass = 0; pass < 6; pass += 1) {
      await work();
      await ai.sql(
        `update private.jobs set run_after=now() where status='queued' and kind='ai.food_analysis'`,
      );
    }
  };
  const signals = async () => ({
    ...(await service('ops_signals_v1')),
    ...signalsFromLogs(logLines),
  });
  const sink = await startSink();
  const sinks = { page: `${sink.url}/page`, ticket: `${sink.url}/ticket` };
  const flag = (enabled, reason) =>
    service('feature_flag_set_v1', {
      p_flag: 'ai',
      p_enabled: enabled,
      p_reason: reason,
      p_by: 'drill',
    });

  try {
    await ai.cap(1_000_000_000_000);
    const members = [await ai.member(), await ai.member(), await ai.member()];
    const rules = loadRules();

    await check('before: the AI failure rule is quiet', async () => {
      const found = await signals();
      assert.equal(found['ai.failed_1h'], 0, 'a fresh replay');
      say('baseline', `ai.failed_1h=${found['ai.failed_1h']}`);
    });

    await check('the provider goes down and every analysis fails after its retries', async () => {
      say('fault injected', 'the AI provider refuses every call (PROVIDER_UNAVAILABLE)');
      const bodies = members.map((m) => [m, ai.describe(m)]);
      for (const [m, body] of bodies) await ai.submit(m, body);
      await drain();
      for (const [m, body] of bodies) assert.equal((await ai.get(m, body.id)).status, 'failed');
      say('members see', '3 analyses failed; their allowance is given back');
      for (const line of logLines.filter((l) => l.includes('"ai.job"')).slice(0, 2))
        say('log', line);
    });

    await check('the rule fires on the real signals and reaches the sink', async () => {
      const results = evaluate(rules, await signals());
      const sent = await notify(results, { sinks });
      const alert = sink.received.find((r) => r.body.id === 'ai-failures');
      assert.ok(alert, `not delivered: ${sent.map((s) => s.id)}`);
      assert.equal(alert.path, '/page');
      assert.equal(alert.body.state, 'firing');
      say('sink received', `${alert.path} ${JSON.stringify(alert.body)}`);
      say(
        'also sent',
        sent
          .filter((s) => s.id !== 'ai-failures')
          .map((s) => `${s.id}(${s.state})`)
          .join(' '),
      );
    });

    await check(
      'the operator switches AI off; new requests are refused and workouts keep working',
      async () => {
        say('runbook: provider-outage step 2', "feature_flag_set_v1('ai', false)");
        await flag(false, 'drill: provider outage');
        const [m] = members;
        const calls = logLines.length;
        await ai.refused(m, 'ai_submit_v1', { p_request: ai.describe(m) }, 503, 'AI_UNAVAILABLE');
        assert.equal(logLines.length, calls, 'no job for the worker');
        say('a new analysis', '503 AI_UNAVAILABLE');
        const s = await startedWorkout(h, m);
        await applyOk(h, m, setOp(m, s.id, s.instanceId, 1));
        await applyOk(
          h,
          m,
          operation(m, 'session.finish', s.id, 2, {
            status: 'completed',
            endedAt: new Date().toISOString(),
            notes: '',
          }),
        );
        const food = await saveFood(h, m);
        await logMeal(h, m, foodMeal(localDate(m.timezone), food, grams(100)));
        say('while off', 'workout started, set logged, finished; manual meal logged');
      },
    );

    await check('the provider recovers, AI is switched on and an analysis is ready', async () => {
      down = false;
      say('provider recovered');
      await flag(true, 'drill: provider recovered');
      const [, m] = members;
      const body = ai.describe(m);
      await ai.submit(m, body);
      await drain();
      assert.equal((await ai.get(m, body.id)).status, 'ready');
      say('runbook: provider-outage step 5', 'AI on; a new analysis is ready');
      const flags = await service('feature_flags_v1');
      assert.ok(flags.every((row) => row.enabled));
    });
  } finally {
    await flag(true, 'drill: cleanup');
    await sink.close();
    if (process.env.PL9_DRILL_OUT)
      writeFileSync(
        process.env.PL9_DRILL_OUT,
        `PL-9 provider outage drill (scripts/backend/drill-provider-outage.mjs)\nStack: disposable local replay ${target.apiUrl}; synthetic accounts; fake AI provider; local test sink.\n\n${transcript.join('\n')}\n`,
      );
  }
}

if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await runPlanSuite(
    'PL-9 drill',
    suite,
    projectDir ? { projectDir, expectedApiUrl } : {},
  );
}
