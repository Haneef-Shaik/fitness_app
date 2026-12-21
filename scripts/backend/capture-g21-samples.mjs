import { writeFileSync } from 'node:fs';
import { runSuite } from './identity-harness.mjs';
import { invokedDirectly } from './local-stack.mjs';
import { suite as offersSuite } from './verify-gym-offers.mjs';
import { suite as privacySuite } from './verify-gym-offer-privacy.mjs';

// Captures real answers of the G21.api RPCs while the two offer suites run on a disposable replay, so the published contract
// (packages/domain/src/gymOffers.ts) is parsed against what the server really returns (packages/domain/src/gymOffers.test.ts reads the file).
//   node scripts/backend/capture-g21-samples.mjs <replay directory> <replay API URL>
// Every account, gym, template and offer is synthetic. One sample is kept per distinct shape.
const OUT = new URL('../../packages/domain/fixtures/gym-offer-samples.v1.json', import.meta.url);
const WANTED = new Set([
  'gym_programme_command_v1',
  'gym_programme_templates_v1',
  'gym_programme_template_v1',
  'gym_offers_v1',
  'gym_offer_preview_staff_v1',
  'my_gym_offers_v1',
  'my_gym_offer_v1',
  'gym_offer_accept_v1',
  'gym_offer_decline_v1',
  'my_programme_sources_v1',
]);
const shapeKey = (rpc, kind, data) => {
  const first = Array.isArray(data) ? data[0] : undefined;
  const detail = [
    Array.isArray(data) ? (data.length ? 'rows' : 'empty') : Object.keys(data).sort().join('+'),
    data.status,
    data.duplicate,
    data.eligible,
    data.blockers?.[0],
    data.archived,
    data.available,
    data.days === null ? 'no-content' : data.days ? 'content' : '',
    first?.status,
    first?.available,
    first?.archived,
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
      await offersSuite(context);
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
