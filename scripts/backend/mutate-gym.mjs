import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { GYM_REPLAY_API_URL, GYM_REPLAY_PROJECT_ID } from './replay-gym.mjs';
import { invokedDirectly, localDatabase, psqlFailure, REPO_ROOT } from './local-stack.mjs';

// Guard mutation checks for G16.api. Each check breaks one guard on the disposable gym replay, runs the suite that must
// notice, expects at least one named `not ok` line, and puts the guard back. It runs only against the replay: the target is
// the checked `localDatabase` for the replay's project directory and API URL, and the project id must be the replay's.
//   node scripts/backend/mutate-gym.mjs <replay directory> [mutation name ...]
// A guard that is restored byte for byte is verified by comparing the function definition before and after.

const fn = (name, signature, from, to, suite, why) => ({
  name,
  why,
  suite,
  kind: 'function',
  signature,
  from,
  to,
});
const ddl = (name, apply, restore, suite, why) => ({
  name,
  why,
  suite,
  kind: 'ddl',
  apply,
  restore,
});

export const MUTATIONS = [
  fn(
    'scope-any-gym-is-owner',
    'private.gym_scope(uuid)',
    'coalesce(private.gym_role(p_gym),',
    "coalesce(private.gym_role(p_gym),'owner',",
    'tenancy',
    'a foreign tenant ID must answer not-found',
  ),
  fn(
    'health-flags-accepted',
    'private.assert_no_health_scope(jsonb,integer)',
    'if k ~*',
    'if false and k ~*',
    'tenancy',
    'a legacy sharing, assignment or measurement flag must be refused',
  ),
  fn(
    'gym-role-ignores-revocation',
    'private.gym_role(uuid)',
    'and r.revoked_at is null',
    '',
    'roles',
    'a revoked staff role must stop counting on the next request',
  ),
  fn(
    'member-may-run-staff-commands',
    'private.gym_command(jsonb)',
    "if scope='member' then raise",
    'if false then raise',
    'tenancy',
    'a linked member must not run a staff command',
  ),
  fn(
    'foreign-child-ids-collide',
    'private.assert_gym_ids_not_foreign(uuid,text,jsonb)',
    '\nbegin\n',
    '\nbegin\n return;\n',
    'tenancy',
    'a foreign child ID must answer 404, not 409',
  ),
  fn(
    'freeze-gate-foreign-ids-collide',
    'private.freeze_gate(jsonb)',
    "perform private.assert_gym_ids_not_foreign(gid,'freeze.'||kind,body);",
    'null;',
    'tenancy',
    'a foreign child ID in a freeze command must answer 404',
  ),
  fn(
    'freeze-gate-health-flags-accepted',
    'private.freeze_gate(jsonb)',
    'perform private.assert_no_health_scope(body);',
    'null;',
    'tenancy',
    'a legacy health or sharing flag in a freeze command must be refused',
  ),
  fn(
    'admin-commands-for-everyone',
    'private.gym_admin_command(jsonb)',
    "if scope<>'owner' then",
    'if false then',
    'tenancy',
    'only the owner administers staff',
  ),
  fn(
    'retired-trainer-role-assignable',
    'private.assert_staff_role(text)',
    "p_role not in ('manager','front_desk')",
    "p_role not in ('manager','front_desk','trainer')",
    'tenancy',
    'the retired trainer role value must be rejected',
  ),
  fn(
    'front-desk-sees-money',
    'public.gym_dashboard_v1(uuid)',
    "if scope='front_desk' then",
    'if false then',
    'tenancy',
    'front desk must not receive money totals',
  ),
  fn(
    'export-job-for-front-desk',
    'private.gym_job_roles(text)',
    "when 'gym.export' then array['owner']",
    "when 'gym.export' then array['owner','front_desk']",
    'tenancy',
    'a job kind is requested only by the roles that may',
  ),
  ddl(
    'revoked-session-still-reads-roles',
    "drop policy role_read on public.gym_roles; create policy role_read on public.gym_roles for select to authenticated using (user_id=(select auth.uid()) or private.gym_role(gym_id)='owner')",
    "drop policy role_read on public.gym_roles; create policy role_read on public.gym_roles for select to authenticated using ((user_id=(select auth.uid()) and (select private.member_active())) or private.gym_role(gym_id)='owner')",
    'roles',
    'a revoked session must stop reading its own rows on the next request',
  ),
  // gym_read's member_active() is defence in depth: its linked-member branch reads gym_members, whose own policy already
  // requires member_active(), so removing it changes nothing observable (a mutation run showed it MISSED, by construction).
  ddl(
    'revoked-session-still-reads-register',
    'drop policy register_read on public.gym_members; create policy register_read on public.gym_members for select to authenticated using (private.gym_role(gym_id) is not null or linked_user_id=(select auth.uid()))',
    'drop policy register_read on public.gym_members; create policy register_read on public.gym_members for select to authenticated using (private.gym_role(gym_id) is not null or (linked_user_id=(select auth.uid()) and (select private.member_active())))',
    'roles',
    'a revoked session must stop reading its own register row on the next request',
  ),
  fn(
    'claim-skips-verified-email',
    'private.gym_staff_claim(uuid)',
    'and u.email_confirmed_at is not null',
    '',
    'roles',
    'an invitation is claimed only with a verified email address',
  ),
  fn(
    'claim-ignores-inviter-role',
    'private.gym_staff_claim(uuid)',
    "or private.gym_role_of(inv.gym_id,inv.invited_by) is distinct from 'owner'",
    '',
    'roles',
    'an invitation dies with its inviter',
  ),
  fn(
    'transfer-to-inactive-successor',
    'private.gym_admin_command(jsonb)',
    "if kind='staff.transfer_owner' and private.gym_role_of(gid,target.user_id) is null then",
    'if false then',
    'roles',
    'ownership goes only to an active account',
  ),
  ddl(
    'manager-reads-staff-commands',
    "drop policy gym_commands_read on public.gym_commands; create policy gym_commands_read on public.gym_commands for select to authenticated using (private.gym_role(gym_id) in ('owner','manager'))",
    "drop policy gym_commands_read on public.gym_commands; create policy gym_commands_read on public.gym_commands for select to authenticated using (private.gym_role(gym_id)='owner' or (private.gym_role(gym_id)='manager' and kind not like 'staff.%' and kind<>'gym.update'))",
    'roles',
    'staff-administration commands are owner-only reading',
  ),
  fn(
    'admin-health-flags-accepted',
    'private.gym_admin_command(jsonb)',
    'perform private.assert_no_health_scope(body);',
    'null;',
    'tenancy',
    'a legacy health or sharing flag in an administration request must be refused',
  ),
  fn(
    'dedupe-replay-not-recorded',
    'private.gym_job_enqueue(jsonb)',
    'insert into private.job_operations(operation_id,job_id,gym_id,requested_by,input_hash) values(oid,job.id,gid,uid,fingerprint);',
    'null;',
    'jobs',
    'a deduped request replays without queueing a second job',
  ),
  ddl(
    'audit-rows-editable',
    'drop trigger gym_audit_append_only on public.gym_audit',
    'create trigger gym_audit_append_only before update or delete on public.gym_audit for each row execute function private.guard_gym_audit()',
    'roles',
    'audit rows are append-only',
  ),
  ddl(
    'last-owner-can-leave',
    'alter table public.gym_roles disable trigger gym_roles_guard',
    'alter table public.gym_roles enable trigger gym_roles_guard',
    'roles',
    'a gym must keep an owner',
  ),
  ddl(
    'job-attempts-editable',
    'drop trigger job_attempts_append_only on private.job_attempts',
    'create trigger job_attempts_append_only before update or delete on private.job_attempts for each row execute function private.guard_job_attempts()',
    'jobs',
    'job attempts are append-only',
  ),
  fn(
    'worker-ignores-lost-role',
    'private.job_claim(text,integer,integer)',
    'if role is null or not (role=any(private.gym_job_roles(j.kind))) then',
    'if false then',
    'jobs',
    'a job whose requester lost the role must stop at needs_attention',
  ),
  ddl(
    'worker-claim-open-to-members',
    'grant execute on function private.job_claim(text,integer,integer) to authenticated; grant execute on function public.job_claim_v1(text,integer,integer) to authenticated',
    'revoke execute on function public.job_claim_v1(text,integer,integer) from authenticated; revoke execute on function private.job_claim(text,integer,integer) from authenticated',
    'tenancy',
    'worker RPCs are service role only',
  ),
];

const SUITES = {
  tenancy: 'scripts/backend/verify-gym-tenancy.mjs',
  roles: 'scripts/backend/verify-gym-roles.mjs',
  jobs: 'scripts/backend/verify-gym-jobs.mjs',
};

function runSql(db, text) {
  const out = db.psql(['-q'], text);
  if (out.status !== 0) throw new Error(psqlFailure(out));
  return out.stdout;
}
function definition(db, signature) {
  const out = db.psql([
    '-q',
    '-t',
    '-A',
    '-c',
    `select pg_get_functiondef('${signature}'::regprocedure)`,
  ]);
  if (out.status !== 0) throw new Error(psqlFailure(out));
  return out.stdout.trim();
}

/** Applies one mutation, runs its suite, restores the guard, and reports the named failures. Throws if the guard was not restored. */
export function mutate(db, dir, mutation, { suite = runSuite } = {}) {
  let original = null;
  if (mutation.kind === 'function') {
    original = definition(db, mutation.signature);
    if (!original.includes(mutation.from))
      throw new Error(`${mutation.name}: the text to break is not in ${mutation.signature}`);
    runSql(db, `${original.replace(mutation.from, mutation.to)};`);
    if (definition(db, mutation.signature) === original)
      throw new Error(`${mutation.name}: the mutation changed nothing`);
  } else runSql(db, `${mutation.apply};`);
  let result;
  try {
    result = suite(SUITES[mutation.suite], dir);
  } finally {
    runSql(db, `${mutation.kind === 'function' ? original : mutation.restore};`);
  }
  if (mutation.kind === 'function' && definition(db, mutation.signature) !== original)
    throw new Error(`${mutation.name}: the guard was not restored`);
  return { ...result, name: mutation.name, why: mutation.why };
}

function runSuite(script, dir) {
  const run = spawnSync(process.execPath, [script, dir, GYM_REPLAY_API_URL], {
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
      'usage: node scripts/backend/mutate-gym.mjs <replay directory> [mutation name ...]\n',
    );
    process.exit(1);
  }
  const db = localDatabase({ projectDir: resolve(dir), expectedApiUrl: GYM_REPLAY_API_URL });
  if (db.container !== `supabase_db_${GYM_REPLAY_PROJECT_ID}`)
    throw new Error('Not the G16.api replay; refusing to mutate');
  const chosen = names.length ? MUTATIONS.filter((m) => names.includes(m.name)) : MUTATIONS;
  let missed = 0;
  for (const mutation of chosen) {
    const out = mutate(db, resolve(dir), mutation);
    const caught = out.status !== 0 && out.failed.length > 0;
    if (!caught) missed += 1;
    process.stdout.write(
      `${caught ? 'CAUGHT' : 'MISSED'} ${out.name} (${mutation.suite}): ${out.why}\n`,
    );
    for (const name of out.failed.slice(0, 5)) process.stdout.write(`    not ok - ${name}\n`);
    if (out.failed.length > 5)
      process.stdout.write(`    ... and ${out.failed.length - 5} more failing checks\n`);
  }
  process.stdout.write(
    `\n${chosen.length - missed} of ${chosen.length} mutations caught; every guard was restored\n`,
  );
  process.exitCode = missed ? 1 : 0;
}
