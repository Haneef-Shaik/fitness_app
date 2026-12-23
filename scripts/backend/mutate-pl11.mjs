import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { mutate } from './mutate-gym.mjs';
import { invokedDirectly, localDatabase, psqlFailure, REPO_ROOT } from './local-stack.mjs';
import { PL11_API_URL, PL11_PROJECT_ID } from './replay-pl11.mjs';

// Guard mutation checks for PL-11. Each breaks one guard of the sessionless route, runs the suite that must notice, and puts
// it back. A mutation is CAUGHT only if a failing check names its `expect`, so an unrelated failure never passes for the
// guard. It runs on the disposable PL-11 replay only, never the shared stack, and a fingerprint of the route, the grants it
// touches and its counter table must match afterwards.
//   node scripts/backend/mutate-pl11.mjs <replay directory> [mutation name ...]

const SUITES = {
  status: 'scripts/backend/verify-erasure-status.mjs',
  plans: 'scripts/backend/verify-plans-guards.mjs',
  food: 'scripts/backend/verify-food-guards.mjs',
};
const ROUTE = 'public.account_erasure_status_v1(uuid)';
const OTHER = 'public.account_deletion_status_v1(uuid)';
const EXPOSED = 'is executable by anon or PUBLIC';

const fn = (name, expect, from, to) => ({
  name,
  expect,
  suite: 'status',
  kind: 'function',
  signature: ROUTE,
  from,
  to,
  why: `${from} -> ${to}`,
});
const ddl = (name, expect, apply, restore, suite = 'status') => ({
  name,
  expect,
  suite,
  kind: 'ddl',
  apply,
  restore,
  why: apply,
});

export const MUTATIONS = [
  fn(
    'every-id-is-erased',
    'a live account is unknown',
    'a.id=p_user and a.erased_at is not null',
    'a.id=p_user',
  ),
  fn(
    'a-request-counts-as-erased',
    'the register has not confirmed',
    'and a.erased_at is not null)',
    'and (a.erased_at is not null or exists(select 1 from private.account_erasures e where e.actor_id=a.id)))',
  ),
  fn('erased-is-never-said', 'once the register confirmed', "then 'erased'", "then 'unknown'"),
  fn('no-address-limit', 'one address is limited', 'if n>per_source then', 'if false then'),
  fn(
    'erased-ids-are-not-limited',
    'whatever id it asks about',
    'if n>per_source then',
    'if n>per_source and not exists(select 1 from private.actors a where a.id=p_user and a.erased_at is not null) then',
  ),
  // `$$` because the text is applied with String.replace, where `$'` alone would mean "the rest of the string".
  fn('first-forwarded-entry', 'X-Forwarded-For does not reset', "'^.*,'", "',.*$$'"),
  fn(
    'ipv6-keyed-on-the-full-address',
    'one IPv6 /64 shares one limit',
    'set_masklen(address,64)',
    'set_masklen(address,128)',
  ),
  fn(
    'mapped-ipv4-left-as-ipv6',
    'an IPv4-mapped address counts as its IPv4 address',
    "if address<<=inet '::ffff:0:0/96' then",
    'if false then',
  ),
  fn(
    'unreadable-value-keyed-on-itself',
    'an unreadable address header joins one shared limit',
    "if pg_input_is_valid(raw,'inet') then",
    "source:=coalesce(raw,source);\n if pg_input_is_valid(raw,'inet') then",
  ),
  fn('no-ceiling', 'a ceiling over all addresses', 'if n>ceiling then', 'if false then'),
  fn(
    'no-pruning',
    'old windows are pruned',
    'where window_start<',
    'where false and window_start<',
  ),
  ddl(
    'counters-readable',
    'no role may touch its counters',
    'grant select on private.erasure_status_windows to authenticated',
    'revoke select on private.erasure_status_windows from authenticated',
  ),
  ddl(
    'anon-enters-private',
    'no role may touch its counters',
    'grant usage on schema private to anon',
    'revoke usage on schema private from anon',
  ),
  ddl(
    'second-anonymous-function',
    'the only function a signed-out caller may run',
    `grant execute on function ${OTHER} to anon`,
    `revoke execute on function ${OTHER} from anon`,
  ),
  ...['plans', 'food'].flatMap((suite) => [
    ddl(
      `${suite}-guard-second-anonymous-function`,
      `public.account_deletion_status_v1 ${EXPOSED}`,
      `grant execute on function ${OTHER} to anon`,
      `revoke execute on function ${OTHER} from anon`,
      suite,
    ),
    ddl(
      `${suite}-guard-route-open-to-public`,
      `public.account_erasure_status_v1 ${EXPOSED}`,
      `grant execute on function ${ROUTE} to public`,
      `revoke execute on function ${ROUTE} from public`,
      suite,
    ),
  ]),
];

const FINGERPRINT = `select string_agg(x, E'\\n' order by x) from (
 select 'function '||p.oid::regprocedure::text||md5(pg_get_functiondef(p.oid))||coalesce(p.proacl::text,'') as x from pg_proc p
   where p.oid in ('${ROUTE}'::regprocedure,'${OTHER}'::regprocedure)
 union all select 'relation '||c.relrowsecurity::text||coalesce(c.relacl::text,'') from pg_class c where c.oid='private.erasure_status_windows'::regclass
 union all select 'schema '||coalesce(nspacl::text,'') from pg_namespace where nspname='private'
) s`;

function fingerprint(db) {
  const out = db.psql(['-q', '-t', '-A', '-c', FINGERPRINT]);
  if (out.status !== 0) throw new Error(psqlFailure(out));
  return out.stdout.trim();
}

/** One suite run and its failing lines: the named checks of the status suite, or the SQL guard's list of failures. */
function runSuite(suite, dir) {
  const run = spawnSync(process.execPath, [SUITES[suite], dir, PL11_API_URL], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const lines = `${run.stdout}\n${run.stderr}`.split('\n');
  const failed =
    suite === 'status'
      ? lines
          .filter((line) => /^not ok - /.test(line))
          .map((line) => line.slice('not ok - '.length))
      : lines.filter((line) => line.includes(EXPOSED) || /failed/i.test(line));
  return { status: run.status, failed };
}

/** Every status `expect` must be part of a check name, so a renamed check cannot silently turn a mutation into MISSED. */
export function assertExpectsExist() {
  const names = readFileSync(join(REPO_ROOT, SUITES.status), 'utf8');
  for (const { name, suite, expect } of MUTATIONS)
    if (suite === 'status' && !names.includes(expect))
      throw new Error(`${name}: no check is named "${expect}"`);
}

if (invokedDirectly(import.meta.url)) {
  assertExpectsExist();
  const [dir, ...names] = process.argv.slice(2);
  if (!dir) {
    process.stderr.write(
      'usage: node scripts/backend/mutate-pl11.mjs <replay directory> [mutation name ...]\n',
    );
    process.exit(1);
  }
  const db = localDatabase({ projectDir: resolve(dir), expectedApiUrl: PL11_API_URL });
  if (db.container !== `supabase_db_${PL11_PROJECT_ID}`)
    throw new Error('Not the PL-11 replay; refusing to mutate');
  const chosen = names.length ? MUTATIONS.filter((m) => names.includes(m.name)) : MUTATIONS;
  if (names.length && chosen.length !== names.length)
    throw new Error('Unknown mutation name in the arguments');
  // A suite that already fails would let every mutation of it look caught.
  for (const suite of new Set(chosen.map((m) => m.suite))) {
    const green = runSuite(suite, resolve(dir));
    if (green.status !== 0)
      throw new Error(
        `the ${suite} suite is not green before any mutation: ${green.failed.join('; ')}`,
      );
    process.stdout.write(`BASELINE ${suite}: green before any mutation\n`);
  }
  const baseline = fingerprint(db);
  let missed = 0;
  for (const mutation of chosen) {
    const out = mutate(db, resolve(dir), mutation, {
      suite: (_script, d) => runSuite(mutation.suite, d),
    });
    const intended = out.failed.filter((line) => line.includes(mutation.expect));
    const caught = out.status !== 0 && intended.length > 0;
    if (!caught) missed += 1;
    process.stdout.write(`${caught ? 'CAUGHT' : 'MISSED'} ${mutation.name}: ${mutation.why}\n`);
    for (const line of (intended.length ? intended : out.failed).slice(0, 2))
      process.stdout.write(`    ${line.trim().slice(0, 240)}\n`);
    if (fingerprint(db) !== baseline) {
      process.stdout.write(`RESTORE DRIFT after ${mutation.name}; stopping\n`);
      process.exitCode = 2;
      break;
    }
  }
  if (process.exitCode !== 2) {
    process.stdout.write(
      `\n${chosen.length - missed} of ${chosen.length} mutations caught; every guard was restored\n`,
    );
    process.exitCode = missed ? 1 : 0;
  }
}
