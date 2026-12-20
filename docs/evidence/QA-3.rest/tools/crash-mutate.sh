#!/bin/bash
# QA-3.rest: mutation checks for verify-worker-crash.mjs on the disposable replay fitlog_qa3rest_replay only.
cd "$(dirname "$0")/../../../.."
DIR=${1:-/private/tmp/fitlog-qa3rest/replay}; URL=http://127.0.0.1:63221
P() { docker exec -i supabase_db_fitlog_qa3rest_replay psql -U postgres -d postgres -X -q -v ON_ERROR_STOP=1 "$@"; }
run() { node scripts/backend/verify-worker-crash.mjs "$DIR" "$URL" 2>&1 | grep -E "^(not ok|ok)|passed|failed|^  " | head -12; }
echo "# worker crash mutation checks, $(date -u +%FT%TZ)"
echo "## A (database): the one-bundle-per-job constraint is dropped and every bundle is written twice"
P <<SQL
alter table private.account_exports drop constraint account_exports_job_id_key;
create function public.qa3rest_a2() returns trigger language plpgsql security definer as \$\$ begin
 if (select count(*) from private.account_exports where job_id = new.job_id) = 1 then
  insert into private.account_exports(id, job_id, owner_id, schema_version, manifest, files, created_at, expires_at) values (gen_random_uuid(), new.job_id, new.owner_id, new.schema_version, new.manifest, new.files, new.created_at, new.expires_at); end if; return new; end \$\$;
create trigger qa3rest_a after insert on private.account_exports for each row execute function public.qa3rest_a2();
SQL
run
P -c "drop trigger qa3rest_a on private.account_exports; drop function public.qa3rest_a2(); delete from private.account_exports a using private.account_exports b where a.job_id = b.job_id and a.id > b.id; alter table private.account_exports add constraint account_exports_job_id_key unique (job_id);"
echo "## B (database): completing an erasure also deletes every other member's food favourites"
P <<SQL
create function public.qa3rest_b() returns trigger language plpgsql security definer as \$\$ begin
 delete from public.food_favourites where owner_id <> new.actor_id; return new; end \$\$;
create trigger qa3rest_b after update of completed_at on private.account_erasures for each row when (new.completed_at is not null) execute function public.qa3rest_b();
SQL
run
P -c "drop trigger qa3rest_b on private.account_erasures; drop function public.qa3rest_b();"
echo "## C (worker): the step hook runs after the step instead of before it (the kill lands after the objects are gone)"
SAVED=$(mktemp -d)/account-worker.mjs.orig
cp scripts/backend/account-worker.mjs "$SAVED"
trap 'cp "$SAVED" scripts/backend/account-worker.mjs' EXIT
python3 - <<'PY'
p='scripts/backend/account-worker.mjs'
s=open(p).read()
o=s
s=s.replace("    await onStep?.({ job, step: `erase:${state.next}` });\n","",1)
s=s.replace("      for (const bucket of state.buckets) await storage.deletePrefix(bucket, state.actorId);","      for (const bucket of state.buckets) await storage.deletePrefix(bucket, state.actorId);\n      await onStep?.({ job, step: 'erase:objects' });",1)
assert s != o, 'the mutant anchor no longer matches'
open(p,'w').write(s)
PY
run
cp "$SAVED" scripts/backend/account-worker.mjs
echo "## D (database): the claim treats a live lease as expired, so a second worker takes a running job"
ORIG=$(mktemp -d)/claim.sql
BEFORE=$(P -At -c "select md5(pg_get_functiondef('private.account_job_claim(text,text[],integer,integer)'::regprocedure))")
P -At -c "select pg_get_functiondef('private.account_job_claim(text,text[],integer,integer)'::regprocedure)" > "$ORIG"
python3 - "$ORIG" <<'PY'
import sys
s=open(sys.argv[1]).read()
a="where status='running' and kind=any(p_kinds) and lease_expires_at<=now() order by"
assert a in s, 'the mutant anchor no longer matches'
open(sys.argv[1]+'.mut','w').write(s.replace(a,"where status='running' and kind=any(p_kinds) order by",1))
PY
[[ -s "$ORIG.mut" ]] || { echo "mutant D was not made (anchor missing); stopping"; exit 1; }
# If this script is interrupted while mutant D is installed, the original claim function goes back.
trap 'P < "$ORIG" >/dev/null 2>&1; cp "$SAVED" scripts/backend/account-worker.mjs 2>/dev/null' INT TERM
P < "$ORIG.mut"
run
P < "$ORIG"
trap - INT TERM
SUM() { P -At -c "select md5(pg_get_functiondef('private.account_job_claim(text,text[],integer,integer)'::regprocedure))"; }
AFTER=$(SUM)
echo "## D restored: claim function checksum $AFTER (before the mutant: $BEFORE)"
[[ "$AFTER" == "$BEFORE" ]] || { echo "the claim function was NOT restored"; exit 1; }
echo "## no mutant (restored)"; run
git diff --stat scripts/backend/account-worker.mjs
