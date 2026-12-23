import { writeFileSync } from 'node:fs';
import { runSuite } from './identity-harness.mjs';
import { invokedDirectly } from './local-stack.mjs';
import { suite as challengesSuite } from './verify-gym-challenges.mjs';
import { suite as streaksSuite } from './verify-gym-streaks.mjs';
import { suite as referralsSuite } from './verify-gym-referrals.mjs';
import { suite as privacySuite } from './verify-gym-challenge-privacy.mjs';

// Captures real answers of the G22.api RPCs while the four suites run on a disposable replay, so the published contract
// (packages/domain/src/gymChallenges.ts) is parsed against what the server really returns (packages/domain/src/gymChallenges.test.ts reads
// the file).
//   node scripts/backend/capture-g22-samples.mjs <replay directory> <replay API URL>
// Every account, gym and member is synthetic. A display name, alias or referral code in an answer is replaced by a fixed stand-in.
const OUT = new URL(
  '../../packages/domain/fixtures/gym-challenge-samples.v1.json',
  import.meta.url,
);
const WANTED = new Set([
  'gym_challenge_command_v1',
  'gym_challenge_member_v1',
  'gym_referral_command_v1',
  'gym_challenges_v1',
  'gym_challenge_standings_v1',
  'gym_my_streak_v1',
  'gym_my_referrals_v1',
  'gym_referrals_v1',
]);
const STAND_INS = { displayName: 'Sample M.', alias: 'Night Owl', code: 'ABCDEFGHJK' };

/** A copy of an answer with every typed or random text replaced by its stand-in. */
export const scrub = (value) => {
  if (Array.isArray(value)) return value.map(scrub);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [
      key,
      typeof inner === 'string' && key in STAND_INS ? STAND_INS[key] : scrub(inner),
    ]),
  );
};

/** What tells two answers of one route apart: the keys, the empty lists, the nulls and the fixed codes. */
export const shapeOf = (value, key = '') => {
  if (Array.isArray(value)) return `[${[...new Set(value.map((v) => shapeOf(v, key)))].sort()}]`;
  if (value === null) return 'null';
  if (typeof value === 'object')
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${k}:${shapeOf(value[k], k)}`)}}`;
  return ['status', 'viewer', 'stage', 'action', 'cause', 'hidden', 'enrolled', 'created'].includes(
    key,
  )
    ? String(value)
    : typeof value;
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
          const data = scrub(out.data);
          const key = `${name}|${kind ?? ''}|${shapeOf(data)}`;
          if (!seen.has(key)) seen.set(key, { rpc: name, ...(kind ? { kind } : {}), data });
        }
        return out;
      };
      await challengesSuite(context);
      await streaksSuite(context);
      await referralsSuite(context);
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
  if (!projectDir || !expectedApiUrl) {
    process.stderr.write(
      'usage: node scripts/backend/capture-g22-samples.mjs <replay directory> <replay API URL>\n',
    );
    process.exit(1);
  }
  const { code, samples } = await capture({ projectDir, expectedApiUrl });
  if (code === 0) {
    writeFileSync(OUT, `${JSON.stringify({ version: 1, samples }, null, 2)}\n`);
    process.stdout.write(`wrote ${samples.length} samples to ${OUT.pathname}\n`);
  }
  process.exitCode = code;
}
