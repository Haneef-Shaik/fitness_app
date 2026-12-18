import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { G17OWNER_API_URL, G17OWNER_PROJECT_ID } from './replay-g17owner.mjs';
import { mutate } from './mutate-gym.mjs';
import { invokedDirectly, localDatabase, REPO_ROOT } from './local-stack.mjs';

// Guard mutation checks for G17.owner. Each check breaks one guard of private.gym_command on the disposable G17.owner replay (never
// the shared stack), runs the owner suite, expects at least one named `not ok` line, and puts the guard back; the function
// definition is compared byte for byte before and after.
//   node scripts/backend/mutate-g17owner.mjs <replay directory> [mutation name ...]

const fn = (name, from, to, why) => ({
  name,
  why,
  suite: 'owner',
  kind: 'function',
  signature: 'private.gym_command(jsonb)',
  from,
  to,
});

export const MUTATIONS = [
  fn(
    'owner-mismatch-accepted',
    'if uid is null or owner_text::uuid<>uid then',
    'if false then',
    'a command queued by another account must be refused, not applied',
  ),
  fn(
    'owner-missing-accepted',
    "if jsonb_typeof(p_command) is distinct from 'object' or not (p_command ? 'ownerId') then",
    'if false then',
    'a command with no owner id must be refused',
  ),
  fn(
    'owner-malformed-not-refused',
    "if owner_text is null or owner_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then",
    'if false then',
    'null, a number, text and an object are refused with their own answer, never a cast error',
  ),
  fn(
    'owner-key-kept-in-fingerprint',
    "cmd:=p_command-'ownerId';",
    'cmd:=p_command;',
    'a command sent before this field existed must replay as the same command once the owner id is added',
  ),
  fn(
    'owner-checked-only-for-gym-staff',
    'if uid is null or owner_text::uuid<>uid then',
    "if (uid is null or owner_text::uuid<>uid) and exists(select 1 from public.gym_roles r where r.gym_id=(p_command->>'gymId')::uuid and r.user_id=uid) then",
    'the owner id is looked at first, whatever the gym, the role or the kind: a stranger or a foreign gym never reaches another answer',
  ),
  fn(
    'owner-null-account-passes',
    'if uid is null or owner_text::uuid<>uid then',
    'if owner_text::uuid<>uid then',
    'a request with no signed-in account at all is a mismatch, never a pass',
  ),
  fn(
    'owner-non-object-check-removed',
    "if jsonb_typeof(p_command) is distinct from 'object' or not (p_command ? 'ownerId') then",
    "if not (p_command ? 'ownerId') then",
    'a command that is not an object is refused as missing',
  ),
  fn(
    'owner-text-format-not-checked',
    "if owner_text is null or owner_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then",
    'if owner_text is null then',
    'only the canonical form of an id counts (no braces, no missing dashes, no stray space or newline)',
  ),
  fn(
    'owner-text-anchor-dropped',
    "owner_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'",
    "owner_text !~* '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'",
    'the pattern is anchored at both ends',
  ),
  fn(
    'owner-mismatch-answers-as-conflict',
    "using errcode='PT412',hint='owner_mismatch'",
    "using errcode='PT409',hint='owner_mismatch'",
    'the mismatch has its own code, so the app can tell it from a stale revision',
  ),
  fn(
    'owner-refusal-names-the-account',
    "'This command was queued by another account and was not applied' using errcode='PT412'",
    "'This command was queued by %',owner_text using errcode='PT412'",
    'the refusal names no account',
  ),
  fn(
    'owner-compared-case-sensitively',
    'owner_text::uuid<>uid',
    'owner_text<>uid::text',
    'the same account is the same account whatever the letter case of its id',
  ),
];

const SUITES = { owner: 'scripts/backend/verify-gym-owner.mjs' };

function runSuite(mutation, dir) {
  const run = spawnSync(process.execPath, [SUITES[mutation.suite], dir, G17OWNER_API_URL], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const lines = `${run.stdout}\n${run.stderr}`.split('\n');
  return {
    status: run.status,
    failed: lines
      .filter((line) => /^not ok - /.test(line))
      .map((line) => line.replace(/^not ok - /, '')),
  };
}

if (invokedDirectly(import.meta.url)) {
  const [dir, ...names] = process.argv.slice(2);
  if (!dir) {
    process.stderr.write(
      'usage: node scripts/backend/mutate-g17owner.mjs <replay directory> [mutation name ...]\n',
    );
    process.exit(1);
  }
  const db = localDatabase({ projectDir: resolve(dir), expectedApiUrl: G17OWNER_API_URL });
  if (db.container !== `supabase_db_${G17OWNER_PROJECT_ID}`)
    throw new Error('Not the G17.owner replay; refusing to mutate');
  const chosen = names.length ? MUTATIONS.filter((m) => names.includes(m.name)) : MUTATIONS;
  let missed = 0;
  for (const mutation of chosen) {
    const out = mutate(db, resolve(dir), mutation, {
      suite: (_script, d) => runSuite(mutation, d),
    });
    const caught = out.status !== 0 && out.failed.length > 0;
    if (!caught) missed += 1;
    process.stdout.write(
      `${caught ? 'CAUGHT' : 'MISSED'} ${out.name} (${mutation.suite}): ${out.why}\n`,
    );
    for (const name of out.failed.slice(0, 4)) process.stdout.write(`    not ok - ${name}\n`);
    if (out.failed.length > 4)
      process.stdout.write(`    ... and ${out.failed.length - 4} more failing checks\n`);
  }
  process.stdout.write(
    `\n${chosen.length - missed} of ${chosen.length} mutations caught; every guard was restored\n`,
  );
  process.exitCode = missed ? 1 : 0;
}
