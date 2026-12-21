import { writeFileSync } from 'node:fs';
import { runSuite } from './identity-harness.mjs';
import { invokedDirectly } from './local-stack.mjs';
import { suite as renewalsSuite } from './verify-gym-renewals.mjs';
import { suite as retentionSuite } from './verify-gym-retention.mjs';
import { suite as privacySuite } from './verify-gym-retention-privacy.mjs';

// Captures real answers of the G20.api RPCs while the three retention suites run on a disposable replay, so the published contract
// (packages/domain/src/gymRetention.ts) is parsed against what the server really returns (packages/domain/src/gymRetention.test.ts reads the file).
//   node scripts/backend/capture-g20-samples.mjs <replay directory> <replay API URL>
// Every account, gym and member is synthetic. The answers carry only ids, dates, counts and fixed codes; no name, number or message text.
const OUT = new URL(
  '../../packages/domain/fixtures/gym-retention-samples.v1.json',
  import.meta.url,
);
const WANTED = new Set([
  'gym_calls_v1',
  'gym_coverage_v1',
  'gym_alert_precision_v1',
  'gym_renewal_reminders_v1',
  'gym_alert_command_v1',
]);

/** One sample per distinct shape: the route, the command kind and what tells the answers apart. */
const shapeKey = (rpc, kind, data) => {
  const alerts = [...(data.absenceHigh ?? []), ...(data.absenceLow ?? []), ...(data.praise ?? [])];
  const detail = [
    Object.keys(data).sort().join('+'),
    data.mode,
    data.days && (data.days.length ? 'days' : 'no-days'),
    data.reminders && (data.reminders.length ? `reminders:${data.reminders[0].status}` : 'none'),
    data.high &&
      `precision:${data.high.precision === null ? 'none' : 'figure'}:${data.low.precision === null ? 'none' : 'figure'}`,
    data.asOf &&
      [
        data.overdueRenewals.length ? 'overdue' : '',
        alerts
          .map((a) => `${a.rule}:${a.confidence}:${a.status}:${a.latestOutcome ? 'outcome' : ''}`)
          .sort()
          .join(','),
      ].join('|'),
    data.disposition,
    data.verification,
    data.status,
  ].join('|');
  return `${rpc}|${kind ?? ''}|${detail}`;
};

export async function capture(options) {
  const seen = new Map();
  const code = await runSuite(
    'capture',
    async (context) => {
      const original = context.h.rpc.bind(context.h);
      context.h.rpc = async (name, args, token) => {
        const out = await original(name, args, token);
        const kind = args?.p_command?.kind;
        if (out.ok && WANTED.has(name) && out.data !== null && typeof out.data === 'object') {
          const key = shapeKey(name, kind, out.data);
          if (!seen.has(key))
            seen.set(key, { rpc: name, ...(kind ? { kind } : {}), data: out.data });
        }
        return out;
      };
      await renewalsSuite(context);
      await retentionSuite(context);
      await privacySuite(context);
    },
    options,
  );
  const samples = [...seen.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([, value]) => value);
  return { code, samples };
}

if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  const { code, samples } = await capture(projectDir ? { projectDir, expectedApiUrl } : {});
  if (code === 0) {
    writeFileSync(OUT, `${JSON.stringify({ version: 1, samples }, null, 2)}\n`);
    process.stdout.write(`wrote ${samples.length} samples to ${OUT.pathname}\n`);
  }
  process.exitCode = code;
}
