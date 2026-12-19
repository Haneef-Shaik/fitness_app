// AP-2.relink box 5, before any phone time: the journey's seed and server check run against the journey replay with the move made by
// a script (the same session.relink command the app sends) instead of by the phone. It proves two things: the seed leaves exactly the
// data the flow expects (one eligible Missed day, the held day, a finished workout), and checkAc38 passes on a correct move and fails
// on the untouched seed (the phone's move did not happen). Usage (replay already running): node journey-preflight.mjs <replay dir>
import { randomUUID } from 'node:crypto';
import { seeder } from '../../../../scripts/journeys/seed.mjs';
import { seedRelink } from '../../../../scripts/journeys/seed-relink.mjs';
import * as stack from '../../../../scripts/journeys/stack.mjs';
import { checkAc38, readServer } from '../../../../scripts/journeys/verify-server.mjs';

const keys = stack.keys(process.argv[2]);
const account = await seeder(keys).adult(randomUUID().slice(0, 8), 'preflight');
const seeded = await seedRelink(keys, account);
console.log('seeded', JSON.stringify(seeded));

const before = await readServer(keys, account.id);
console.log('check on the untouched seed (must name problems):');
const untouched = checkAc38({ ...before, proxyLog: [] });
for (const p of untouched) console.log('  -', p);
if (untouched.length === 0) throw new Error('the check passed on an untouched seed');

const { call } = seeder(keys);
const login = await call('/auth/v1/token?grant_type=password', {
  method: 'POST',
  body: { email: account.email, password: account.password },
});
const [session] = before.sessions;
const target = before.occurrences.find((o) => o.id === seeded.target);
const op = {
  id: randomUUID(),
  ownerId: account.id,
  entityId: session.id,
  kind: 'session.relink',
  baseRevision: session.revision,
  payload: { occurrenceId: target.id, occurrenceRevision: target.revision },
  dependencies: [],
};
const outcome = await call('/rest/v1/rpc/apply_operation_v1', {
  method: 'POST',
  token: login.access_token,
  body: { p_operation: op },
});
console.log('relink outcome', JSON.stringify(outcome));
const after = await readServer(keys, account.id);
const proxyLog = [
  {
    operation: { kind: op.kind, id: op.id, entityId: op.entityId },
    outcome: 'passed',
    status: 200,
  },
];
const problems = checkAc38({ ...after, proxyLog });
console.log(
  problems.length ? `check FAILED: ${problems.join('; ')}` : 'check passed on the moved copy',
);
console.log('occurrences after', JSON.stringify(after.occurrences));
process.exitCode = problems.length ? 1 : 0;
