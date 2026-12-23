#!/usr/bin/env node
// G18.join: mutation checks for the app-side guards. Each removes one guard in the source, runs the test file that should notice, and puts the
// file back. CAUGHT means that test file failed with a test whose name matches `expect`. Usage: node mutate-app.mjs [name...]
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const APP = join(import.meta.dirname, '../../../../apps/mobile');
const FLOW = 'src/features/gym/join/__tests__/join-request-flow.test.tsx';
const STAFF = 'src/features/gym/screens/__tests__/join-requests-screen.test.tsx';
const UNLINK = 'src/features/gym/screens/__tests__/member-unlink.test.tsx';
const API = 'src/data/__tests__/gym-join-api.test.ts';

const MUTATIONS = [
  [
    'share-email-default-on',
    'src/features/gym/join/AskGym.tsx',
    'useState(false)',
    'useState(true)',
    FLOW,
  ],
  [
    'no-phone-goes-to-claim',
    'src/features/gym/join/JoinGymFlow.tsx',
    'if (await needsStaffConfirmation()) return setStage({ name: \x27ask\x27, gymName });',
    '',
    FLOW,
  ],
  [
    'phone-unverified-not-routed',
    'src/features/gym/join/JoinGymFlow.tsx',
    'result.reason === \x27phone_unverified\x27\n',
    '(result.reason as string) === \x27never\x27\n',
    FLOW,
  ],
  [
    'code-length-unchecked',
    'src/features/gym/screens/JoinRequestsScreen.tsx',
    'if (typed.length !== JOIN_MATCH_CODE_LENGTH) return',
    'if (typed.length === 99) return',
    STAFF,
  ],
  [
    'retry-is-a-new-command',
    'src/features/gym/screens/JoinRequestsScreen.tsx',
    'if (attempt.current?.code !== typed) attempt.current',
    'attempt.current',
    STAFF,
  ],
  [
    'decline-without-asking',
    'src/features/gym/screens/JoinRequestsScreen.tsx',
    'onPress={() => setAsking(true)}',
    'onPress={decline}',
    STAFF,
  ],
  [
    'unlink-without-asking',
    'src/features/gym/UnlinkAccount.tsx',
    'onPress={() => setAsking(true)}',
    'onPress={() => void unlink()}',
    UNLINK,
  ],
  [
    'unlink-offered-to-front-desk',
    'src/features/gym/GymMembersScreen.tsx',
    '{staff && can(\x27membership.approve\x27) && (\n        <UnlinkSection',
    '{staff && (\n        <UnlinkSection',
    UNLINK,
  ],
  [
    'route-open-to-front-desk',
    'src/shell/routes.ts',
    'staff(\x27/gym/[gymId]/join-requests\x27, \x27membership.approve\x27)',
    'staff(\x27/gym/[gymId]/join-requests\x27, \x27visit.mark\x27)',
    'src/shell/__tests__/route-permissions.test.ts',
  ],
  [
    'more-entry-for-front-desk',
    'src/features/gym/more-entries.ts',
    'pathname: \x27/gym/[gymId]/join-requests\x27,\n    action: \x27membership.approve\x27',
    'pathname: \x27/gym/[gymId]/join-requests\x27,\n    action: \x27visit.mark\x27',
    'src/features/gym/__tests__/more-entries.test.ts',
  ],
  [
    'unknown-session-needs-staff',
    'src/data/gym-join-api.ts',
    'return user ? !(user.phone && user.phone_confirmed_at) : false;',
    'return user ? !(user.phone && user.phone_confirmed_at) : true;',
    API,
  ],
  [
    'unconfirmed-phone-counts',
    'src/data/gym-join-api.ts',
    '!(user.phone && user.phone_confirmed_at)',
    '!user.phone',
    API,
  ],
  [
    'request-code-shape-unchecked',
    'src/data/gym-join-api.ts',
    'if (!inviteCodeShapeOk(code)) return { status: \x27rejected\x27, reason: \x27invalid\x27 };',
    '',
    API,
  ],
];

MUTATIONS.push(
  [
    'linked-invite-hidden-by-restore',
    'src/features/gym/join/JoinGymFlow.tsx',
    'if (initialCode) return;\n    let current',
    'let current',
    FLOW,
  ],
  [
    'only-newest-request-restored',
    'src/features/gym/join/JoinGymFlow.tsx',
    'requests.flatMap((request) => waitingFrom(request) ?? [])',
    '[waitingFrom(latest)]',
    FLOW,
  ],
  [
    'refused-withdraw-not-reread',
    'src/features/gym/join/JoinGymFlow.tsx',
    'if (refused) await recheck(waiting);',
    '',
    FLOW,
  ],
  [
    'stale-wait-note',
    'src/features/gym/join/JoinGymFlow.tsx',
    'setWaitNote(null);\n    try {\n      const result = await requestJoin',
    'try {\n      const result = await requestJoin',
    FLOW,
  ],
  [
    'refresh-failure-undoes-unlink',
    'src/features/gym/UnlinkAccount.tsx',
    '.catch(() => undefined)',
    '.catch(() => setMessage(t("ownErrGeneral")))',
    UNLINK,
  ],
);

const only = process.argv.slice(2);
let missed = 0;
for (const [name, file, find, replace, test] of MUTATIONS) {
  if (only.length && !only.includes(name)) continue;
  const path = join(APP, file);
  const before = readFileSync(path, 'utf8');
  if (before.split(find).length !== 2) {
    process.stdout.write(`MISSED ${name}: the text to mutate is not found exactly once\n`);
    missed += 1;
    continue;
  }
  writeFileSync(
    path,
    before.replace(find, () => replace),
  );
  let out;
  try {
    out = spawnSync('npx', ['jest', test, '--coverage=false'], { cwd: APP, encoding: 'utf8' });
  } finally {
    writeFileSync(path, before);
  }
  const failed = `${out.stderr}\n${out.stdout}`.split('\n').filter((line) => line.includes('●'));
  if (out.status !== 0 && failed.length)
    process.stdout.write(`CAUGHT ${name}: ${failed[0].trim()}\n`);
  else {
    process.stdout.write(`MISSED ${name} (exit ${out.status})\n`);
    missed += 1;
  }
}
process.stdout.write(`${missed} missed\n`);
process.exit(missed ? 1 : 0);
