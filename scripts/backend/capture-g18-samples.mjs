import { writeFileSync } from 'node:fs';
import { runSuite } from './identity-harness.mjs';
import { invokedDirectly } from './local-stack.mjs';
import { suite as linkSuite } from './verify-gym-link.mjs';

// Captures real answers of the G18.api read and command RPCs while the link suite runs on a disposable replay, so the published contract
// (packages/domain/src/gymLink.ts) is parsed against what the server really returns (packages/domain/src/gymLink.test.ts reads the file).
//   node scripts/backend/capture-g18-samples.mjs <replay directory> <replay API URL>
// Every account, gym and number is synthetic. No token, full number or claimant appears in any answer (the suite checks that too).
const OUT = new URL('../../packages/domain/fixtures/gym-link-samples.v1.json', import.meta.url);
const WANTED = new Set([
  'gym_invite_claim_v1',
  'gym_invite_lookup_v1',
  'gym_invite_preview_staff_v1',
  'gym_invite_command_v1',
  'gym_invites_v1',
  'gym_messages_v1',
  'my_gym_card_v1',
  'gym_unlink_v1',
  'gym_utility_set_v1',
]);

/** One sample per distinct shape: the RPC name plus the status, reason, eligibility or emptiness that tells the answers apart. */
const shapeKey = (rpc, data) => {
  const kind = Array.isArray(data)
    ? `list:${data.length ? 'rows' : 'empty'}`
    : [
        data.status,
        data.reason,
        data.eligible,
        data.messages && (data.messages.length ? 'rows' : 'empty'),
        data.payments && (data.payments.length ? 'ledger' : 'bare'),
      ].join(':');
  return `${rpc}|${kind}`;
};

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
          if (!seen.has(key)) seen.set(key, { rpc: name, data: out.data });
        }
        return out;
      };
      await linkSuite(context);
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
