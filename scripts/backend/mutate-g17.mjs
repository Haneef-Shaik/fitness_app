import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { G17_REPLAY_API_URL, G17_REPLAY_PROJECT_ID } from './replay-g17.mjs';
import { mutate } from './mutate-gym.mjs';
import { invokedDirectly, localDatabase, REPO_ROOT } from './local-stack.mjs';

// Guard mutation checks for G17.api. Each check breaks one guard on the disposable G17 replay (never the shared stack), runs the
// suite that must notice, expects at least one named `not ok` line, and puts the guard back; the function definition is compared
// byte for byte before and after.
//   node scripts/backend/mutate-g17.mjs <replay directory> [mutation name ...]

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
  ddl(
    'ledger-allocations-editable',
    'drop trigger gym_ledger_append_only on public.gym_allocations',
    'create trigger gym_ledger_append_only before update or delete on public.gym_allocations for each row execute function private.guard_gym_ledger()',
    'finance',
    'an allocation of money to a charge must not be editable either',
  ),
  fn(
    'import-reviewed-duplicate-repeats-external-id',
    'private.gym_import_command(jsonb)',
    'if extid is not null and exists(select 1 from public.gym_members where gym_id=gid and external_id=extid) then extid:=null; end if;',
    '',
    'import',
    'a reviewed duplicate must save without a second copy of an external ID (never a 500)',
  ),
  fn(
    'offboarded-replay-refused',
    'private.gym_command(jsonb)',
    'and not exists(select 1 from public.gym_commands c where c.gym_id=gid',
    'and not exists(select 1 from public.gym_commands c where false and c.gym_id=gid',
    'lifecycle',
    'a replay of a command sent before offboarding returns its stored result',
  ),
  fn(
    'export-purge-does-nothing',
    'private.gym_exports_purge()',
    'where purged_at is null and expires_at<=now()',
    'where false and purged_at is null and expires_at<=now()',
    'lifecycle',
    'an expired export body is emptied by the purge',
  ),
  fn(
    'valid-through-ignores-cancellation',
    'private.gym_register(uuid,jsonb)',
    'max(least(m.ends_on,coalesce(m.cancelled_on,m.ends_on)))-1',
    'max(m.ends_on)-1',
    'register',
    'valid through stops at a scheduled cancellation',
  ),
  ddl(
    'ledger-payments-editable',
    'drop trigger gym_ledger_append_only on public.gym_payments',
    'create trigger gym_ledger_append_only before update or delete on public.gym_payments for each row execute function private.guard_gym_ledger()',
    'finance',
    'a settled payment row must not be editable by anyone',
  ),
  fn(
    'ledger-delete-ignores-period',
    'private.guard_gym_ledger()',
    'and g.closed_at<=now()-make_interval(months=>months)',
    '',
    'lifecycle',
    'a ledger row must stay until the retention period after closure has run',
  ),
  fn(
    'ledger-delete-ignores-legal-hold',
    'private.guard_gym_ledger()',
    'and held is null',
    '',
    'lifecycle',
    'a legal hold must keep ledger rows past the period',
  ),
  fn(
    'offboarded-gym-writable',
    'private.guard_gym_writable()',
    'if g.offboarded_at is not null and not',
    'if false and not',
    'lifecycle',
    'an offboarded gym must refuse every write, not only the commands that check',
  ),
  fn(
    'retention-run-ignores-hold',
    'private.gym_retention_run(uuid)',
    'st.legal_hold_at is not null or',
    'false or',
    'lifecycle',
    'the retention job must stop at a legal hold',
  ),
  fn(
    'export-carries-account-ids',
    'private.gym_export_build(uuid,text)',
    "'gym_members',array['linked_user_id']",
    "'gym_members','{}'::text[]",
    'lifecycle',
    'the gym export must not carry the account ID of a linked member',
  ),
  fn(
    'export-formulas-not-neutralised',
    'private.gym_csv_cell(jsonb)',
    "t:=''''||t;",
    'null;',
    'lifecycle',
    'a spreadsheet formula in an exported cell must be neutralised',
  ),
  fn(
    'export-open-to-staff',
    'private.gym_export_owner(uuid)',
    "if exists(select 1 from public.gym_roles r where r.gym_id=p_gym and r.user_id=auth.uid() and r.role='owner' and r.revoked_at is null) then return; end if;",
    'if private.gym_scope(p_gym) is not null then return; end if;',
    'lifecycle',
    'only the owner may read an export (AC21)',
  ),
  fn(
    'export-never-expires',
    'private.gym_export_file(uuid,uuid,text)',
    'if e.purged_at is not null or e.expires_at<=now() then',
    'if false then',
    'lifecycle',
    'an export download is time-limited',
  ),
  fn(
    'lifecycle-open-to-managers',
    'private.gym_lifecycle_command(jsonb)',
    "if scope<>'owner' then raise exception 'The owner role is required' using errcode='42501'; end if;",
    '',
    'lifecycle',
    'export, offboarding and closure are the owner only',
  ),
  fn(
    'offboard-accepts-stale-export',
    'private.gym_lifecycle_command(jsonb)',
    'if e.fingerprint<>private.gym_data_fingerprint(gid) then',
    'if false then',
    'lifecycle',
    'offboarding needs an export that covers the latest data',
  ),
  fn(
    'offboard-keeps-queued-jobs',
    'private.gym_lifecycle_command(jsonb)',
    "and j.kind not in ('gym.export','gym.retention');",
    "and j.kind not in ('gym.export','gym.retention') and false;",
    'lifecycle',
    'offboarding must stop queued reminders and imports',
  ),
  fn(
    'close-does-not-unlink',
    'private.gym_lifecycle_command(jsonb)',
    'set linked_user_id=null where gym_id=gid and linked_user_id is not null;',
    'set linked_user_id=linked_user_id where gym_id=gid and linked_user_id is not null;',
    'lifecycle',
    'closing the gym must unlink the register',
  ),
  fn(
    'refund-reversal-overlap-allowed',
    'private.gym_command_core(jsonb)',
    'if exists(select 1 from public.gym_principal_events where payment_id=payment.id and int8range',
    'if false and exists(select 1 from public.gym_principal_events where payment_id=payment.id and int8range',
    'finance',
    'the same principal must never be refunded and reversed (AC35, 409)',
  ),
  fn(
    'gym-lock-removed',
    'private.gym_command_core(jsonb)',
    'perform pg_advisory_xact_lock(hashtextextended(gid::text,1));',
    'null;',
    'finance',
    'the per-gym lock gives gap-free receipts and one winner in a race (AC20, AC35)',
  ),
  fn(
    'front-desk-can-approve-requests',
    'private.gym_finance_command(jsonb)',
    "if kind<>'request.cancel' and scope not in ('owner','manager') then raise exception",
    "if false and kind<>'request.cancel' and scope not in ('owner','manager') then raise exception",
    'finance',
    'a front desk request is issued only by an owner or manager (AC43)',
  ),
  fn(
    'import-saves-every-row',
    'private.gym_import_command(jsonb)',
    "where (x->>'row')::integer=any(selected) order by",
    'where true order by',
    'import',
    'an import commit saves only the selected rows (AC06)',
  ),
  fn(
    'import-row-limit-removed',
    'private.gym_import_command(jsonb)',
    'jsonb_array_length(rows_in)>2000',
    'jsonb_array_length(rows_in)>2000000',
    'import',
    'an import file is at most 2,000 rows',
  ),
  fn(
    'register-ignores-tenant',
    'private.gym_register(uuid,jsonb)',
    'where m.gym_id=p_gym\n   and (archived_f',
    'where true\n   and (archived_f',
    'register',
    "the register lists only the caller's own gym",
  ),
  fn(
    'register-page-unbounded',
    'private.gym_register(uuid,jsonb)',
    "(q->>'limit')::integer not between 1 and 100",
    "(q->>'limit')::integer not between 1 and 100000",
    'register',
    'a register page is at most 100 rows',
  ),
  fn(
    'account-shows-staff-notes-to-member',
    'private.gym_account(uuid,uuid)',
    "else to_jsonb(m)-'notes'-'tags'-'external_id' end",
    'else to_jsonb(m) end',
    'register',
    'a linked member must not read staff-only notes, tags or the external ID',
  ),
  fn(
    'front-desk-review-spelling-bypass',
    'private.gym_command(jsonb)',
    "if kind='payment.record' and body ? 'reviewDuplicateReference' then",
    "if kind='payment.record' and body->>'reviewDuplicateReference'='true' then",
    'finance',
    "front desk must never self-review a duplicate reference, in any spelling ('yes', '1', 1)",
  ),
  fn(
    'duplicate-review-flag-not-boolean-checked',
    'private.gym_command(jsonb)',
    "if jsonb_typeof(body->'reviewDuplicateReference')<>'boolean' then",
    'if false then',
    'finance',
    'a non-boolean review flag is refused before the core casts it',
  ),
  fn(
    'offboarded-revoke-refused',
    'private.guard_gym_writable()',
    "(to_jsonb(new)->>'revoked_at') is not null",
    "(to_jsonb(new)->>'revoked_at') is null",
    'lifecycle',
    'an offboarded gym must still let the owner revoke staff access',
  ),
  fn(
    'offboarded-revoke-also-widens',
    'private.guard_gym_writable()',
    "and (to_jsonb(new)-'revoked_at'-'revoked_by'-'revision'-'updated_at')=(to_jsonb(old)-'revoked_at'-'revoked_by'-'revision'-'updated_at') then return new;",
    'then return new;',
    'lifecycle',
    'a revoke must not be able to carry a role change through an offboarded gym',
  ),
  fn(
    'lifecycle-bypass-trusts-setting',
    'private.guard_gym_writable()',
    'if private.lifecycle_marked(gid) then',
    "if current_setting('fitlog.gym_lifecycle',true)=gid::text then",
    'lifecycle',
    'a setting any session can set must not lift the offboarded read-only guard',
  ),
  fn(
    'retention-run-purges-after-gate',
    'private.gym_retention_run(uuid)',
    'purged:=private.gym_exports_purge();\n select * into g from public.gyms where id=p_gym for update;',
    'purged:=0;\n select * into g from public.gyms where id=p_gym for update;',
    'lifecycle',
    'expired export bodies are emptied even when the retention gate keeps everything',
  ),
  fn(
    'group-allows-same-member-twice',
    'private.gym_finance_command(jsonb)',
    "(select count(distinct e->>'memberId') from jsonb_array_elements(body->'members') e)<>jsonb_array_length(body->'members')",
    'false and true',
    'finance',
    'a correction group names each member once',
  ),
  fn(
    'group-foreign-id-answers-conflict',
    'private.gym_finance_command(jsonb)',
    'where id=grp and gym_id<>gid) then raise exception',
    'where id=grp and false) then raise exception',
    'finance',
    "another gym's group ID answers 404, not 409",
  ),
  fn(
    'erasure-unknown-member-answers-422',
    'private.gym_lifecycle_command(jsonb)',
    "why:=btrim(coalesce(body->>'reason',''));\n  if not found then raise exception 'Gym record not found' using errcode='PT404'; end if;",
    "why:=btrim(coalesce(body->>'reason',''));\n  if not found then raise exception 'Gym record not found' using errcode='PT422'; end if;",
    'lifecycle',
    'a member of another gym answers 404 like every cross-gym ID',
  ),
  ddl(
    'retention-seeded-with-a-period',
    "update private.retention_schedule set retain_months=12 where kind='gym_ledger'",
    "update private.retention_schedule set retain_months=null where kind='gym_ledger'",
    'lifecycle',
    'no statutory financial period is hard-coded while DEC-04 is open (PRD 22.3)',
  ),
  // G17.api-fix1: every derived ID is a valid RFC 4122 UUID and still a pure function of its seed.
  fn(
    'derived-uuid-version-unset',
    'private.derived_uuid(text)',
    "||'3'||",
    '||substr(h,13,1)||',
    'import',
    'a derived ID carries a version nibble from 1 to 8 (zod z.uuid() and the app deep-link check refuse the others)',
  ),
  fn(
    'derived-uuid-variant-unset',
    'private.derived_uuid(text)',
    "to_hex((get_byte(decode('0'||substr(h,17,1),'hex'),0)&3)|8)",
    'substr(h,17,1)',
    'import',
    'a derived ID carries the RFC 4122 variant (8, 9, a or b)',
  ),
  fn(
    'derived-uuid-not-deterministic',
    'private.derived_uuid(text)',
    'md5(p_seed)',
    "md5(p_seed||clock_timestamp()::text)",
    'import',
    'a derived ID is a pure function of its seed, so a recomputed or replayed command names the same rows',
  ),
  fn(
    'import-member-id-plain-md5',
    'private.gym_import_command(jsonb)',
    "member_id:=private.derived_uuid(bid::text||':'||rw.rn);",
    "member_id:=md5(bid::text||':'||rw.rn)::uuid;",
    'import',
    'the import derives each member ID through the RFC 4122 helper',
  ),
  fn(
    'import-membership-id-plain-md5',
    'private.gym_import_command(jsonb)',
    "membership_id:=private.derived_uuid(bid::text||':m:'||rw.rn);",
    "membership_id:=md5(bid::text||':m:'||rw.rn)::uuid;",
    'import',
    'the import derives each membership ID through the RFC 4122 helper',
  ),
  fn(
    'import-charge-id-plain-md5',
    'private.gym_import_command(jsonb)',
    "private.derived_uuid(bid::text||':c:'||rw.rn)",
    "md5(bid::text||':c:'||rw.rn)::uuid",
    'import',
    'the import derives each opening-balance charge ID through the RFC 4122 helper',
  ),
  fn(
    'request-membership-id-plain-md5',
    'private.gym_finance_command(jsonb)',
    "private.derived_uuid(rid::text||':membership')",
    "md5(rid::text||':membership')::uuid",
    'finance',
    'an approved request derives its membership ID through the RFC 4122 helper',
  ),
  fn(
    'request-issue-step-id-plain-md5',
    'private.gym_finance_command(jsonb)',
    "private.derived_uuid(oid::text||':issue')",
    "md5(oid::text||':issue')::uuid",
    'finance',
    'an approved request derives its issue step command ID through the RFC 4122 helper',
  ),
  fn(
    'request-cancel-step-id-plain-md5',
    'private.gym_finance_command(jsonb)',
    "private.derived_uuid(oid::text||':cancel')",
    "md5(oid::text||':cancel')::uuid",
    'finance',
    'an approved cancellation derives its step command ID through the RFC 4122 helper',
  ),
  fn(
    'duplicate-reference-hint-missing',
    'private.gym_command(jsonb)',
    "using errcode='PT409',hint='duplicate_reference'",
    "using errcode='PT409'",
    'finance',
    'a duplicate payment reference answers 409 with the stable hint duplicate_reference (the app must not read message text)',
  ),
  fn(
    'stale-revision-hint-missing',
    'private.gym_command(jsonb)',
    "using errcode='PT409',hint='stale_revision'",
    "using errcode='PT409'",
    'finance',
    'a stale member or membership revision answers 409 with the stable hint stale_revision',
  ),
  fn(
    'derived-uuid-variant-drops-a-hash-bit',
    'private.derived_uuid(text)',
    "'hex'),0)&3)|8)",
    "'hex'),0)&1)|8)",
    'import',
    'a derived ID is still a valid UUID but must keep every hash bit outside the version and variant bits (122 of 128)',
  ),
  fn(
    'conflict-hint-on-every-409',
    'private.gym_command(jsonb)',
    "raise exception '%',sqlerrm using errcode='PT409';",
    "raise exception '%',sqlerrm using errcode='PT409',hint='stale_revision';",
    'finance',
    'a 409 that is not a duplicate reference or a stale revision (an overlapping term) carries no hint',
  ),
  fn(
    'request-issue-step-uses-cancel-seed',
    'private.gym_finance_command(jsonb)',
    "private.derived_uuid(oid::text||':issue')",
    "private.derived_uuid(oid::text||':cancel')",
    'finance',
    'an approval derives its step from its own seed, never the other kind\'s (same RFC 4122 shape, different row)',
  ),
  fn(
    'import-member-seed-changed',
    'private.gym_import_command(jsonb)',
    "member_id:=private.derived_uuid(bid::text||':'||rw.rn);",
    "member_id:=private.derived_uuid(bid::text||':x:'||rw.rn);",
    'import',
    'the import derives IDs from the same seeds as before (batch ID and row), so a recomputed import names the same rows',
  ),
  fn(
    'export-id-plain-md5',
    'private.gym_lifecycle_command(jsonb)',
    "eid:=private.derived_uuid(oid::text||':export');",
    "eid:=md5(oid::text||':export')::uuid;",
    'lifecycle',
    'an export ID is derived through the RFC 4122 helper',
  ),
];

const SUITES = {
  lifecycle: 'scripts/backend/verify-gym-lifecycle.mjs',
  finance: 'scripts/backend/verify-gym-finance.mjs',
  import: 'scripts/backend/verify-gym-import.mjs',
  register: 'scripts/backend/verify-gym-register.mjs',
};

function runSuite(mutation, dir) {
  const run = spawnSync(process.execPath, [SUITES[mutation.suite], dir, G17_REPLAY_API_URL], {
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
      'usage: node scripts/backend/mutate-g17.mjs <replay directory> [mutation name ...]\n',
    );
    process.exit(1);
  }
  const db = localDatabase({ projectDir: resolve(dir), expectedApiUrl: G17_REPLAY_API_URL });
  if (db.container !== `supabase_db_${G17_REPLAY_PROJECT_ID}`)
    throw new Error('Not the G17.api replay; refusing to mutate');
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
