// G21.app evidence: a disposable gym with two templates and offers in every state, on this goal's own replay (644xx) only.
//   REPLAY_DIR=<replay directory> node docs/evidence/G21.app/seed.mjs <credentials file outside the repository>
// With EMPTY=1: only the owner and a gym with no template and no offer.
// Everything is synthetic (example.invalid accounts, made-up names). Passwords are written to the credentials file only.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chmodSync, writeFileSync } from 'node:fs';
import { harness } from '../../../scripts/backend/identity-harness.mjs';
import {
  activeAccount,
  addMember,
  gymCmd,
  linkMember,
  noticeVersions,
  ok,
} from '../../../scripts/backend/gym-fixtures.mjs';
import {
  dayDraft,
  GLOBAL_BENCH,
  GLOBAL_SQUAT,
  progCmd,
  rxDraft,
} from '../../../scripts/backend/g21-fixtures.mjs';

const out = process.argv[2];
assert.ok(
  out && process.env.REPLAY_DIR,
  'usage: REPLAY_DIR=<dir> node seed.mjs <credentials file>',
);
const config = JSON.parse(
  execFileSync(
    'pnpm',
    ['exec', 'supabase', 'status', '-o', 'json', '--workdir', process.env.REPLAY_DIR],
    {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    },
  ),
);
assert.equal(config.API_URL, 'http://127.0.0.1:64421', 'the G21.app replay only');
const h = harness({
  apiUrl: config.API_URL,
  publishableKey: config.PUBLISHABLE_KEY,
  secretKey: config.SECRET_KEY,
});
const notices = await noticeVersions(h);

const owner = await activeAccount(h, 'owner', notices);
const people = {};
for (const key of ['priya', 'arjun', 'meera', 'kabir'])
  people[key] = await activeAccount(h, key, notices);

const gymId = randomUUID();
ok(
  await gymCmd(h, owner, gymId, 'gym.create', {
    code: `IT${randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()}`,
    name: 'Iron Temple',
    timezone: 'Asia/Kolkata',
  }),
  'gym.create',
);
if (process.env.EMPTY) {
  // The empty states: a gym with no template and no offer.
  const login = (account) => ({ id: account.id, email: account.email, password: account.password });
  writeFileSync(out, JSON.stringify({ gymId, owner: login(owner) }), { mode: 0o600 });
  chmodSync(out, 0o600);
  console.log('seeded empty', gymId);
  process.exit(0);
}
const member = {};
for (const [key, name] of [
  ['priya', 'Priya Sharma'],
  ['arjun', 'Arjun Kumar'],
  ['meera', 'Meera Nair'],
  ['kabir', 'Kabir Shah'],
]) {
  member[key] = await addMember(h, gymId, owner, name);
  await linkMember(h, member[key], people[key]);
}
await addMember(h, gymId, owner, 'Sunil Rao');

const strength = randomUUID();
const beginner = randomUUID();
const days = [
  dayDraft('Push', [rxDraft(GLOBAL_BENCH, { sets: 4, repsMin: 6, repsMax: 8 })], {
    notes: 'Warm up the shoulders first.',
  }),
  dayDraft('Legs', [rxDraft(GLOBAL_SQUAT, { sets: 4, repsMin: 6, repsMax: 8, restSeconds: 120 })]),
];
const save = async (templateId, baseVersion, name, description) =>
  ok(
    await progCmd(h, owner, gymId, 'template.save', {
      templateId,
      baseVersion,
      name,
      description,
      staffNote: 'For the morning batch.',
      days,
    }),
    `save ${name}`,
  );
await save(strength, 0, 'Strength block', 'Two heavy days a week.');
await save(beginner, 0, 'Beginner full body', 'A first programme.');

const send = async (who, templateId) => {
  const offerId = randomUUID();
  ok(
    await progCmd(h, owner, gymId, 'offer.send', {
      offerId,
      memberId: member[who],
      templateId,
      version: 1,
    }),
    `offer ${who}`,
  );
  return offerId;
};
const offers = {
  priyaPending: await send('priya', strength),
  priyaWithdrawn: await send('priya', beginner),
  arjunAccepted: await send('arjun', strength),
  meeraDeclined: await send('meera', strength),
  kabirPending: await send('kabir', strength),
};
ok(
  await progCmd(h, owner, gymId, 'offer.withdraw', { offerId: offers.priyaWithdrawn }),
  'withdraw',
);
ok(
  await h.rpc('gym_offer_accept_v1', { p_offer: offers.arjunAccepted }, people.arjun.token),
  'accept',
);
ok(
  await h.rpc('gym_offer_decline_v1', { p_offer: offers.meeraDeclined }, people.meera.token),
  'decline',
);
await save(strength, 1, 'Strength block', 'Three heavy days a week.');

const login = (account) => ({ id: account.id, email: account.email, password: account.password });
writeFileSync(
  out,
  JSON.stringify({
    gymId,
    strength,
    beginner,
    offers,
    owner: login(owner),
    priya: login(people.priya),
    kabir: login(people.kabir),
  }),
  { mode: 0o600 },
);
chmodSync(out, 0o600);
console.log('seeded', gymId);
