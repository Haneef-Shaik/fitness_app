import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { G18JOIN_API_URL, G18JOIN_PROJECT_ID } from './replay-g18join.mjs';
import { mutate } from './mutate-gym.mjs';
import { invokedDirectly, localDatabase, psqlFailure, REPO_ROOT } from './local-stack.mjs';

// Guard mutation checks for G18.join. Each check breaks one guard on the disposable G18.join replay (never the shared stack), runs the join
// suite and needs the NAMED check to fail; afterwards a fingerprint of every join function, trigger, index, constraint and grant must equal
// the one taken before the first mutation.
//   node scripts/backend/mutate-g18join.mjs <replay directory> [mutation name ...]

const REQUEST = 'private.gym_join_request(text,text,boolean)';
const COMMAND = 'private.gym_join_command(jsonb)';
const LIST = 'private.gym_join_requests_list(uuid)';
const OK = 'private.gym_join_account_ok(uuid,boolean)';
const WITHDRAW = 'private.gym_join_withdraw(uuid)';
const STATUS = 'private.gym_join_status()';
const INVITE_TRIGGER = 'private.gym_join_invite_changed()';

const fn = (expect, name, signature, from, to) => ({
  name,
  why: expect,
  expect,
  kind: 'function',
  signature,
  from,
  to,
});
const ddl = (expect, name, apply, restore) => ({
  name,
  why: expect,
  expect,
  kind: 'ddl',
  apply,
  restore,
});

const E = {
  pending: 'the same account and code',
  leaked: 'a leaked or guessed code',
  minor: 'a minor is refused',
  phone: 'an account with a verified phone',
  dead: 'an expired code is refused',
  linked: 'a row already linked',
  gone: 'an archived row, an offboarded gym',
  rate: 'the eleventh in fifteen minutes',
  list: 'staff list: pinned keys',
  roles: 'staff roles:',
  scope: 'staff scope:',
  code: 'a wrong code links nothing',
  confirm: 'the right code links the row once',
  stale: 'an expired request, a revoked invite',
  account: 'a requester who is banned',
  offboard: 'before the gym was offboarded',
  phoneWins: 'phone route wins',
  decline: 'decline: the invite is revoked',
  withdraw: 'withdraw: only the requester',
  voiding: 'voiding:',
  status: 'status: an account sees only its own',
  unlink: 'unlink: owner or manager',
  again: 'asking again with email sharing off',
  cap: 'at most five times on one invite',
  slot: 'no longer holds the slot',
  listGone: 'staff list: a requester who is banned',
  privacy: 'privacy: a confirmed link',
  grants: 'grants:',
  erasure: 'erasure:',
};

export const MUTATIONS = [
  // ---- the member's request ----
  fn(E.rate, 'request-gate-removed', REQUEST, 'perform private.gym_claim_gate(uid);', 'null;'),
  fn(
    E.rate,
    'request-refusals-uncounted',
    REQUEST,
    "values(inv.gym_id,inv.member_id,inv.id,uid,'claim_rejected',why);",
    "select inv.gym_id,inv.member_id,inv.id,uid,'claim_rejected',why where false;",
  ),
  fn(E.minor, 'request-adult-check-removed', REQUEST, "then why:='not_adult';", 'then why:=null;'),
  fn(
    E.phone,
    'request-verified-phone-allowed',
    REQUEST,
    'elsif usr.phone is not null and usr.phone_confirmed_at is not null then',
    'elsif false then',
  ),
  fn(
    E.gone,
    'request-register-phone-unchecked',
    REQUEST,
    'elsif mem.phone is distinct from inv.recipient_phone then',
    'elsif false then',
  ),
  fn(E.gone, 'request-archived-allowed', REQUEST, ' or mem.archived then', ' then'),
  fn(E.gone, 'request-offboarded-allowed', REQUEST, 'or g.offboarded_at is not null ', ''),
  fn(
    E.dead,
    'request-revoked-code-allowed',
    REQUEST,
    "elsif inv.status not in ('queued','sent','delivered') then",
    'elsif false then',
  ),
  fn(
    E.dead,
    'request-expired-code-allowed',
    REQUEST,
    'elsif inv.expires_at<=now() then',
    'elsif false then',
  ),
  fn(
    E.linked,
    'request-claimed-code-open',
    REQUEST,
    "else why:=case when inv.claimed_by=uid then 'invalid' else 'contact_gym' end; end if;",
    'else why:=null; end if;',
  ),
  fn(
    E.linked,
    'request-row-linked-to-another',
    REQUEST,
    'elsif mem.linked_user_id is not null and mem.linked_user_id<>uid then',
    'elsif false then',
  ),
  fn(
    E.linked,
    'request-duplicate-linked-identity',
    REQUEST,
    'elsif exists(select 1 from public.gym_members x where x.gym_id=inv.gym_id and x.linked_user_id=uid) then',
    'elsif false then',
  ),
  fn(
    E.linked,
    'request-duplicate-pending-identity',
    REQUEST,
    "elsif exists(select 1 from private.gym_join_requests x where x.gym_id=inv.gym_id and x.user_id=uid and x.status='pending') then why:='duplicate_identity';",
    '',
  ),
  fn(
    E.leaked,
    'request-second-account-shares-code',
    REQUEST,
    "   why:='contact_gym';\n  elsif",
    "   return jsonb_build_object('status','pending','requestId',mine.id,'gymName',g.name,'matchCode',mine.match_code,'expiresAt',mine.expires_at);\n  elsif",
  ),
  fn(E.pending, 'request-not-idempotent', REQUEST, 'if mine.user_id=uid then', 'if false then'),
  // ---- what staff see ----
  fn(
    E.roles,
    'list-open-to-front-desk',
    LIST,
    "if scope not in ('owner','manager') then",
    'if false then',
  ),
  fn(
    E.list,
    'list-email-without-consent',
    LIST,
    "'email',case when r.share_email then",
    "'email',case when true then",
  ),
  fn(E.list, 'list-unconfirmed-email', LIST, ' and u.email_confirmed_at is not null', ''),
  fn(E.list, 'list-phone-unmasked', LIST, "'+91'||repeat('*',6)||right(m.phone,4)", 'm.phone'),
  fn(
    E.list,
    'list-shows-match-code',
    LIST,
    "'attemptsLeft',5-r.failed_codes",
    "'attemptsLeft',5-r.failed_codes,'matchCode',r.match_code",
  ),
  fn(E.status, 'list-shows-expired', LIST, ' and x.expires_at>now()', ''),
  fn(
    E.again,
    'again-keeps-old-email-choice',
    REQUEST,
    'update private.gym_join_requests set share_email=p_share,notice_version=notice where id=mine.id;',
    '',
  ),
  fn(
    E.cap,
    'ask-uncapped',
    REQUEST,
    ">=5 then why:='contact_gym';",
    ">=500 then why:='contact_gym';",
  ),
  fn(
    E.cap,
    'wrong-tries-not-carried',
    REQUEST,
    '(select coalesce(max(x.failed_codes),0) from private.gym_join_requests x where x.invite_id=inv.id)) returning',
    '0) returning',
  ),
  fn(
    E.slot,
    'expired-request-keeps-slot',
    REQUEST,
    "where gym_id=inv.gym_id and status='pending' and expires_at<=now()",
    "where false and gym_id=inv.gym_id and status='pending' and expires_at<=now()",
  ),
  fn(
    E.listGone,
    'list-shows-closed-accounts',
    LIST,
    ' and private.gym_join_account_ok(x.user_id,false)',
    '',
  ),
  fn(
    E.unlink,
    'unlink-crosses-gyms',
    COMMAND,
    'where id=mid and gym_id=gid for update',
    'where id=mid for update',
  ),
  fn(
    E.code,
    'command-id-reused',
    COMMAND,
    'or previous.actor_id<>uid or previous.input_hash<>fingerprint',
    '',
  ),
  ddl(
    E.privacy,
    'body-entries-open-to-others',
    'create policy g18join_leak on public.body_entries for select to authenticated using (true)',
    'drop policy g18join_leak on public.body_entries',
  ),
  // ---- staff decisions ----
  fn(
    E.roles,
    'command-open-to-front-desk',
    COMMAND,
    "if scope not in ('owner','manager') then",
    'if false then',
  ),
  fn(
    E.roles,
    'command-self-confirmation',
    COMMAND,
    'if r.user_id=uid then raise',
    'if false then raise',
  ),
  fn(
    E.scope,
    'command-other-gym-request',
    COMMAND,
    'select * into r from private.gym_join_requests where id=rid and gym_id=gid;',
    'select * into r from private.gym_join_requests where id=rid;',
  ),
  fn(
    E.code,
    'confirm-closed-request-reopened',
    COMMAND,
    "if r.status<>'pending' then raise",
    'if false then raise',
  ),
  fn(
    E.stale,
    'confirm-expired-request',
    COMMAND,
    'if r.expires_at<=now() then raise',
    'if false then raise',
  ),
  fn(
    E.stale,
    'confirm-dead-invite',
    COMMAND,
    "if inv.status not in ('queued','sent','delivered') or inv.expires_at<=now() then raise",
    'if false then raise',
  ),
  fn(
    E.stale,
    'confirm-register-changed',
    COMMAND,
    'if mem.phone is distinct from inv.recipient_phone then raise',
    'if false then raise',
  ),
  fn(
    E.stale,
    'confirm-row-already-linked',
    COMMAND,
    'if mem.linked_user_id is not null then raise',
    'if false then raise',
  ),
  fn(
    E.stale,
    'confirm-duplicate-identity',
    COMMAND,
    'if exists(select 1 from public.gym_members x where x.gym_id=gid and x.linked_user_id=r.user_id) then raise',
    'if false then raise',
  ),
  fn(
    E.account,
    'confirm-account-unchecked',
    COMMAND,
    'if not private.gym_join_account_ok(r.user_id,true) then raise',
    'if false then raise',
  ),
  fn(
    E.account,
    'account-check-minor',
    OK,
    "and p.date_of_birth<=(now() at time zone coalesce(p.timezone,'Asia/Kolkata'))::date-interval '18 years'",
    '',
  ),
  fn(
    E.account,
    'account-check-banned',
    OK,
    'and (u.banned_until is null or u.banned_until<now())',
    '',
  ),
  fn(E.account, 'account-check-status', OK, "and p.status='active'", ''),
  fn(
    E.code,
    'confirm-any-code',
    COMMAND,
    'if typed is distinct from r.match_code then',
    'if false then',
  ),
  fn(E.code, 'confirm-unlimited-tries', COMMAND, 'if r.failed_codes+1>=5 then', 'if false then'),
  fn(
    E.code,
    'confirm-tries-uncounted',
    COMMAND,
    'set failed_codes=failed_codes+1',
    'set failed_codes=failed_codes',
  ),
  fn(
    E.code,
    'confirm-fifth-keeps-code',
    COMMAND,
    "update private.gym_invites set status='revoked',revoked_by=uid,revoked_at=now(),revision=revision+1 where id=inv.id;\n     insert",
    'insert',
  ),
  fn(E.code, 'command-replay-reapplied', COMMAND, ' return previous.result;', ' null;'),
  fn(
    E.offboard,
    'confirm-offboarded-gym',
    COMMAND,
    'if g.offboarded_at is not null then raise',
    'if false then raise',
  ),
  fn(
    E.confirm,
    'confirm-member-event-missing',
    COMMAND,
    "values(gid,mem.id,inv.id,r.user_id,'invite_claimed',r.notice_version);",
    "select gid,mem.id,inv.id,r.user_id,'invite_claimed',r.notice_version where false;",
  ),
  fn(
    E.confirm,
    'confirm-invite-not-consumed',
    COMMAND,
    "update private.gym_invites set status='claimed',claimed_by=r.user_id,claimed_at=now(),revision=revision+1 where id=inv.id;",
    '',
  ),
  fn(
    E.decline,
    'decline-keeps-code',
    COMMAND,
    "where id=inv.id and status in ('queued','sent','delivered','failed');",
    'where false;',
  ),
  fn(
    E.unlink,
    'unlink-stale-revision',
    COMMAND,
    " or (body->>'expectedRevision')::integer<>mem.revision then",
    ' then',
  ),
  fn(
    E.unlink,
    'unlink-not-linked',
    COMMAND,
    'if mem.linked_user_id is null then raise',
    'if false then raise',
  ),
  fn(
    E.unlink,
    'unlink-keeps-link',
    COMMAND,
    'set linked_user_id=null,revision=revision+1',
    'set revision=revision+1',
  ),
  // ---- the member's own view ----
  fn(E.withdraw, 'withdraw-anyones', WITHDRAW, ' and user_id=uid and', ' and'),
  fn(E.status, 'status-everyones', STATUS, 'x.user_id=uid and ', ''),
  fn(
    E.status,
    'status-code-after-expiry',
    STATUS,
    "case when r.status='pending' and r.expires_at>now() then r.match_code end",
    'r.match_code',
  ),
  // ---- voiding ----
  fn(
    E.phoneWins,
    'void-phone-claim-ignored',
    INVITE_TRIGGER,
    "new.status in ('revoked','expired','claimed')",
    "new.status in ('revoked','expired')",
  ),
  ddl(
    E.voiding,
    'void-invite-trigger-off',
    'alter table private.gym_invites disable trigger gym_join_invite_changed',
    'alter table private.gym_invites enable trigger gym_join_invite_changed',
  ),
  ddl(
    E.voiding,
    'void-archive-trigger-off',
    'alter table public.gym_members disable trigger gym_join_member_changed',
    'alter table public.gym_members enable trigger gym_join_member_changed',
  ),
  // ---- exposure ----
  ddl(
    E.grants,
    'grant-account-check',
    'grant execute on function private.gym_join_account_ok(uuid,boolean) to authenticated',
    'revoke execute on function private.gym_join_account_ok(uuid,boolean) from authenticated',
  ),
  ddl(
    E.grants,
    'grant-table',
    'grant select on private.gym_join_requests to authenticated',
    'revoke select on private.gym_join_requests from authenticated',
  ),
  ddl(
    E.grants,
    'rls-off',
    'alter table private.gym_join_requests disable row level security',
    'alter table private.gym_join_requests enable row level security',
  ),
  ddl(
    E.erasure,
    'erasure-registry-keeps',
    "update private.personal_entities set erase='keep',owner_column=null,purge_order=null where entity='gym_join_requests'",
    "update private.personal_entities set erase='purge',owner_column='user_id',purge_order=5 where entity='gym_join_requests'",
  ),
];

function runSuite(dir) {
  const out = spawnSync(
    process.execPath,
    ['scripts/backend/verify-gym-join.mjs', dir, G18JOIN_API_URL],
    { cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 },
  );
  const failed = `${out.stdout}\n${out.stderr}`
    .split('\n')
    .filter((line) => /^not ok - /.test(line))
    .map((line) => line.replace(/^not ok - /, ''));
  return { status: out.status, failed };
}

const FINGERPRINT = `select md5(string_agg(x,'|' order by x)) from (
 select pg_get_functiondef(p.oid)||coalesce(p.proacl::text,'') as x from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname in ('public','private') and p.prokind='f' and p.proname like 'gym_join%'
 union all select 'trigger '||pg_get_triggerdef(t.oid)||t.tgenabled::text from pg_trigger t where not t.tgisinternal and t.tgname like 'gym_join%'
 union all select 'constraint '||conname||pg_get_constraintdef(oid) from pg_constraint where conrelid='private.gym_join_requests'::regclass
 union all select 'relation '||c.oid::regclass::text||c.relrowsecurity::text||coalesce(c.relacl::text,'') from pg_class c where c.relnamespace='private'::regnamespace and c.relname like 'gym_join%'
 union all select 'registry '||owner_column||erase||purge_order from private.personal_entities where entity='gym_join_requests'
) s`;

function fingerprint(db) {
  const out = db.psql(['-q', '-t', '-A', '-c', FINGERPRINT]);
  if (out.status !== 0) throw new Error(psqlFailure(out));
  return out.stdout.trim();
}

if (invokedDirectly(import.meta.url)) {
  const [dir, ...names] = process.argv.slice(2);
  if (!dir) {
    process.stderr.write(
      'usage: node scripts/backend/mutate-g18join.mjs <replay directory> [mutation name ...]\n',
    );
    process.exit(1);
  }
  const db = localDatabase({ projectDir: resolve(dir), expectedApiUrl: G18JOIN_API_URL });
  if (db.container !== `supabase_db_${G18JOIN_PROJECT_ID}`)
    throw new Error('Not the G18.join replay; refusing to mutate');
  const chosen = names.length ? MUTATIONS.filter((m) => names.includes(m.name)) : MUTATIONS;
  const baseline = fingerprint(db);
  let missed = 0;
  for (const mutation of chosen) {
    const out = mutate(db, resolve(dir), mutation, { suite: (_script, d) => runSuite(d) });
    const restored = fingerprint(db) === baseline;
    const caught = out.status !== 0 && out.failed.some((name) => name.includes(mutation.expect));
    if (!caught) missed += 1;
    process.stdout.write(`${caught ? 'CAUGHT' : 'MISSED'} ${out.name}: ${mutation.expect}\n`);
    for (const name of out.failed.slice(0, 3))
      process.stdout.write(`    not ok - ${name.slice(0, 150)}\n`);
    if (!restored) {
      process.stdout.write(`RESTORE DRIFT after ${out.name}; stopping\n`);
      process.exitCode = 2;
      break;
    }
  }
  if (process.exitCode !== 2) {
    process.stdout.write(
      `\n${chosen.length - missed} of ${chosen.length} mutations caught; every guard was restored (fingerprint equal)\n`,
    );
    process.exitCode = missed ? 1 : 0;
  }
}
