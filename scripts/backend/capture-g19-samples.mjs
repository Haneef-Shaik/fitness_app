import { writeFileSync } from 'node:fs';
import { runSuite } from './identity-harness.mjs';
import { invokedDirectly } from './local-stack.mjs';
import { suite as visitsSuite } from './verify-gym-visits.mjs';
import { suite as historySuite } from './verify-gym-visit-history.mjs';
import { suite as eligibilitySuite } from './verify-gym-visit-eligibility.mjs';

// Captures real answers of the G19.api RPCs while the three visit suites run on a disposable replay, so the published contract
// (packages/domain/src/gymVisits.ts) is parsed against what the server really returns (packages/domain/src/gymVisits.test.ts reads the file).
//   node scripts/backend/capture-g19-samples.mjs <replay directory> <replay API URL>
// Every account, gym and member is synthetic. The signing part (the 32 hex characters) of any poster text is replaced with a fixed
// string before it is written, so no signature of the replay's per-gym secret is kept in the repository.
const OUT = new URL('../../packages/domain/fixtures/gym-visit-samples.v1.json', import.meta.url);
const WANTED = new Set([
  'gym_poster_command_v1',
  'gym_poster_v1',
  'gym_checkin_v1',
  'gym_my_visits_v1',
  'gym_visits_v1',
  'gym_visit_import_preview_v1',
]);
const VISIT_KINDS = new Set([
  'visit.record',
  'visit.review',
  'visit.rebuild',
  'visit.reconcile',
  'visit.import',
]);
const MAC = /(FLP1\.[0-9a-f-]{36}\.[0-9]+\.)[0-9a-f]{32}/g;
const redact = (data) => JSON.parse(JSON.stringify(data).replace(MAC, `$1${'a'.repeat(32)}`));

/** One sample per distinct shape: the route, the command kind, the decision and what tells the answers apart. */
const shapeKey = (rpc, kind, data) => {
  const first = Array.isArray(data?.visits) ? data.visits[0] : undefined;
  const detail = [
    Object.keys(data).sort().join('+'),
    data.verification,
    data.eligible,
    data.decision,
    data.counted,
    data.duplicate,
    data.current === null ? 'no-poster' : data.current ? 'poster' : '',
    data.visits && (data.visits.length ? 'rows' : 'empty'),
    first &&
      `${first.source}:${first.verification}:${first.review}:${first.reconciledFrom ? 'rec' : ''}:${first.versions?.length > 1 ? 'versions' : ''}`,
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
        const wanted = WANTED.has(name) || (name === 'gym_command_v1' && VISIT_KINDS.has(kind));
        if (out.ok && wanted && out.data !== null && typeof out.data === 'object') {
          const key = shapeKey(name, kind, out.data);
          if (!seen.has(key))
            seen.set(key, { rpc: name, ...(kind ? { kind } : {}), data: redact(out.data) });
        }
        return out;
      };
      await visitsSuite(context);
      await historySuite(context);
      await eligibilitySuite(context);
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
