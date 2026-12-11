import subprocess, sys, re
WT = '/Users/Adya/personals/fitness_app/.claude/worktrees/agent-a15df5068717ddc5c'
DIR = '/private/tmp/claude-502/s/966233228089/scratchpad/mb7/r3'
API = 'http://127.0.0.1:58821'
DB = 'supabase_db_fitlog_mb7_replay'
FN, SQL = 'fn', 'sql'
MUTS = [
  (FN, 'A1', 'an erased actor can become a profile again', 'private.profile_actor()',
   'a.erased_at is not null or ', '', ['verify-account']),
  (FN, 'A2', 'member_active ignores erased_at', 'private.member_active()',
   'and not exists(select 1 from private.actors a where a.id=u.id and a.erased_at is not null)', 'and true', ['verify-account']),
  (SQL, 'A3', 'the registry stops exporting and purging meal items',
   "update private.personal_entities set disposition='exclude',erase='keep',purge_order=null where entity='meal_items'",
   "update private.personal_entities set disposition='export',erase='purge',purge_order=10 where entity='meal_items'", ['verify-account', 'verify-erasure']),
  (FN, 'X1', 'the account claim accepts any job kind', 'private.account_job_claim(text,text[],integer,integer)',
   " or exists(select 1 from unnest(p_kinds) k where k not in ('account.export','account.erase'))", '', ['verify-account']),
  (FN, 'X2', 'export rows are not filtered by owner', 'private.entity_rows(private.personal_entities,uuid)',
   "x.%I=$1',", "x.%I=$1 or true',", ['verify-account']),
  (FN, 'X3', 'an expired export file can still be read', 'private.account_export_file(uuid,text)',
   'if x.expires_at<=now() then raise exception', 'if false then raise exception', ['verify-account']),
  (FN, 'E1', 'a sole gym owner can delete the account', 'private.account_deletion_request(uuid,boolean,text)',
   'if jsonb_array_length(owned)>0 then', 'if false then', ['verify-erasure']),
  (FN, 'E2', 'deletion does not need a recent sign-in', 'private.account_deletion_request(uuid,boolean,text)',
   'if not private.recent_sign_in() then', 'if false then', ['verify-erasure']),
  (FN, 'E3', 'a sign-in an hour old counts as recent', 'private.recent_sign_in()',
   "interval '10 minutes'", "interval '1 hour'", ['verify-erasure']),
  (FN, 'E4', 'objects can be cleared before the tombstone is confirmed', 'private.account_erasure_objects_cleared(uuid,text)',
   "if e.tombstoned_at is null then raise exception 'The tombstone is not confirmed' using errcode='PT409'; end if;", '', ['verify-erasure']),
  (FN, 'E5', 'objects can be cleared while upload URLs may be live', 'private.account_erasure_objects_cleared(uuid,text)',
   "if now()<e.objects_after then raise exception 'Upload URLs issued before the request may still be live' using errcode='PT409'; end if;", '', ['verify-erasure']),
  (FN, 'E6', 'objects left under the prefix do not stop step 3', 'private.account_erasure_objects_cleared(uuid,text)',
   'if left_over>0 then', 'if false then', ['verify-erasure']),
  (FN, 'E7', 'step 1 does not ban sign-in', 'private.erasure_revoke(uuid)',
   "update auth.users set banned_until=now()+interval '100 years' where id=p_uid;", '', ['verify-erasure']),
  (FN, 'E8', 'erased_at is set without the register receipt', 'private.account_erasure_tombstoned(uuid,text,text)',
   "if p_receipt is null or length(p_receipt) not between 1 and 200 then raise exception", "if false then raise exception", ['verify-erasure']),
  (FN, 'I1', 'a member can mark another member\'s notice', 'private.notification_mark(uuid,boolean)',
   'where id=p_id and owner_id=uid', 'where id=p_id', ['verify-inbox']),
  (FN, 'I2', 'the inbox lists every member\'s notices', 'private.notifications_list(integer,timestamp with time zone)',
   'where owner_id=uid and (p_before', 'where (p_before', ['verify-inbox']),
  (SQL, 'I3', 'any notice kind is accepted (a missed-workout notice could exist)',
   'alter table public.notifications drop constraint notifications_kind_check',
   "alter table public.notifications add constraint notifications_kind_check check (kind = any (array['export_ready'::text, 'export_failed'::text]))", ['verify-inbox']),
  (SQL, 'I4', 'any destination is accepted',
   'alter table public.notifications drop constraint notifications_destination_check',
   "alter table public.notifications add constraint notifications_destination_check check (destination ~ '^account/export/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'::text)", ['verify-inbox']),
  (FN, 'P1', 'reminder days outside 1 to 7 are stored', 'private.update_preferences(jsonb)',
   "in ('1', '2', '3', '4', '5', '6', '7')", "in ('0', '1', '2', '3', '4', '5', '6', '7', '8')", ['verify-inbox']),
  (FN, 'P2', 'a reminder day may repeat', 'private.update_preferences(jsonb)',
   " and count(distinct e) = count(*) from jsonb_array_elements(p->'reminderDays')", " from jsonb_array_elements(p->'reminderDays')", ['verify-inbox']),
  (FN, 'P3', 'any reminder time text is stored', 'private.update_preferences(jsonb)',
   "~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'", "~ '^[0-9]+:[0-9]+$'", ['verify-inbox']),
  (FN, 'X4', 'an expired bundle keeps its files', 'private.account_job_claim(text,text[],integer,integer)',
   "update private.account_exports set files='{}'::jsonb where expires_at<=now() and files<>'{}'::jsonb;", '', ['verify-account']),
  (FN, 'X5', 'a newer bundle leaves the older one\'s files', 'private.account_export_run(uuid,text)',
   "update private.account_exports set files='{}'::jsonb where owner_id=j.user_id and files<>'{}'::jsonb;", '', ['verify-account']),
  (FN, 'O1', 'an operation ID answered by the active export is not kept', 'private.account_export_request(uuid)',
   'insert into private.account_job_operations(operation_id,job_id,user_id) values(p_operation_id,j.id,uid);', '', ['verify-account']),
  (FN, 'S1', 'the sweep ignores a registered owner column that is gone', 'private.personal_entity_gaps()',
   "or (e.owner_column is not null and not exists", "or (false and not exists", ['verify-account']),
  (FN, 'G1', 'the gym claim leases account jobs', 'private.job_claim(text,integer,integer)',
   "where status='queued' and run_after<=now() and kind not like 'account.%'", "where status='queued' and run_after<=now()", ['verify-account']),
  (FN, 'G2', 'the gym deadline sweep fails account jobs', 'private.job_claim(text,integer,integer)',
   "deadline<=now() and kind not like 'account.%';", "deadline<=now();", ['verify-account']),
  (FN, 'G3', 'an erasure at its attempt cap ends failed', 'private.account_erasure_failed(uuid,text,text,integer)',
   'update private.jobs set max_attempts=greatest(max_attempts,attempts+1) where id=p_job;', '', ['verify-erasure']),
  (FN, 'R1', 'the restore tries to revoke a last owner role', 'private.erasure_revoke(uuid)',
   "and not (r.role='owner'", "and not (false", ['verify-erasure']),
  (FN, 'R2', 'the restore ignores the register', 'private.restore_tombstones(jsonb,boolean)',
   "select (e->>'actorId')::uuid as id from jsonb_array_elements(p_entries) e", "select (e->>'actorId')::uuid as id from jsonb_array_elements(p_entries) e where false", ['verify-erasure']),
  (FN, 'R3', 'the restore does not purge personal rows', 'private.restore_tombstones(jsonb,boolean)',
   'perform private.erasure_purge_rows(uid);', '', ['verify-erasure']),
  (FN, 'I5', 'mark-all-read marks every member\'s notices', 'private.notifications_mark_all_read()',
   'where owner_id=uid and read_at is null', 'where read_at is null', ['verify-inbox']),
]
only = set(sys.argv[1:])

def psql(sql):
    r = subprocess.run(['docker', 'exec', '-i', DB, 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-At'], input=sql, capture_output=True, text=True)
    if r.returncode != 0: raise SystemExit('psql failed: ' + r.stderr)
    return r.stdout
definition = lambda sig: psql(f"select pg_get_functiondef('{sig}'::regprocedure);")
apply = lambda d: psql(d.rstrip('\n') + ';\n')

def run_suites(suites):
    caught = False
    for s in suites:
        r = subprocess.run(['node', f'scripts/backend/{s}.mjs', DIR, API], cwd=WT, capture_output=True, text=True)
        out = r.stdout + r.stderr
        lines = [l for l in out.splitlines() if re.match(r'^\s*(not ok|FAIL|✗)', l)]
        print(f'{s}: exit {r.returncode}'); print('\n'.join(lines))
        caught = caught or r.returncode != 0
    return caught

for m in MUTS:
    kind, mid, name, a, b = m[:5]
    c, suites = (m[5], m[6]) if kind == FN else (None, m[5])
    if only and mid not in only: continue
    if kind == FN:
        sig, frm, to = a, b, c
        orig = definition(sig)
        print(f'## {mid}: {name}\nfunction: {sig}\nreplaced: {frm}\nwith:     {to or "(nothing)"}', flush=True)
        if orig.count(frm) != 1:
            print(f'NOT APPLIED (fragment found {orig.count(frm)} times)\n', flush=True); continue
        apply(orig.replace(frm, to))
        try: caught = run_suites(suites)
        finally:
            apply(orig); print('restored: ' + ('yes' if definition(sig) == orig else 'NO'), flush=True)
    else:
        m = re.match(r'alter table (\S+) drop constraint (\S+)', a)
        if m:
            d = psql(f"select pg_get_constraintdef(oid) from pg_constraint where conname = '{m.group(2)}' and conrelid = '{m.group(1)}'::regclass;").strip()
            b = f'alter table {m.group(1)} add constraint {m.group(2)} {d}'
        print(f'## {mid}: {name}\napplied:  {a}\nrestore:  {b}', flush=True)
        psql(a + ';')
        try: caught = run_suites(suites)
        finally: psql(b + ';'); print('restored: yes', flush=True)
    print('CAUGHT' if caught else 'SURVIVED', flush=True); print(flush=True)
