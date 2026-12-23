import { writeFileSync } from 'node:fs';
import { runSuite } from './identity-harness.mjs';
import { invokedDirectly } from './local-stack.mjs';
import { suite as joinSuite } from './verify-gym-join.mjs';

// Captures real answers of the G18.join RPCs while the join suite runs on a disposable replay, so the published contract
// (packages/domain/src/gymJoin.ts) is parsed against what the server returns (gymJoin.test.ts reads the file).
//   node scripts/backend/capture-g18join-samples.mjs <replay directory> <replay API URL>
// Every account, gym and number is synthetic. Match codes and email addresses are replaced before writing.
const OUT = new URL('../../packages/domain/fixtures/gym-join-samples.v1.json', import.meta.url);
const WANTED = new Set([
  'gym_join_request_v1',
  'gym_join_status_v1',
  'gym_join_withdraw_v1',
  'gym_join_requests_v1',
  'gym_join_command_v1',
]);

const shapeKey = (rpc, data) => {
  const kind = Array.isArray(data)
    ? `list:${data.map((r) => `${r.status ?? ''}${r.email ? 'email' : ''}`).slice(0, 1)}:${data.length ? 'rows' : 'empty'}`
    : [data.status, data.reason].join(':');
  return `${rpc}|${kind}`;
};
const redact = (value) =>
  JSON.parse(
    JSON.stringify(value, (key, v) => {
      if (key === 'matchCode' && typeof v === 'string') return '000000';
      if (key === 'email' && typeof v === 'string') return 'member@example.invalid';
      return v;
    }),
  );

export async function capture(options) {
  const seen = new Map();
  const code = await runSuite(
    'capture',
    async (context) => {
      const original = context.h.rpc.bind(context.h);
      context.h.rpc = async (name, args, token) => {
        const out = await original(name, args, token);
        if (out.ok && WANTED.has(name) && out.data !== null && typeof out.data === 'object') {
          const key = shapeKey(name, out.data);
          if (!seen.has(key))
            seen.set(key, {
              rpc: name,
              data: redact(Array.isArray(out.data) ? out.data.slice(0, 2) : out.data),
            });
        }
        return out;
      };
      await joinSuite(context);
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
