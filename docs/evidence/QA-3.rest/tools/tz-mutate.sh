#!/bin/bash
# QA-3.rest: mutation checks for verify-timezone.mjs on the disposable replay fitlog_qa3rest_replay (never another stack).
# Each mutant is a trigger added to the replay, the suite is run, the trigger is dropped.
cd "$(dirname "$0")/../../../.."
DIR=${1:-/private/tmp/fitlog-qa3rest/replay}; URL=http://127.0.0.1:63221
P() { docker exec -i supabase_db_fitlog_qa3rest_replay psql -U postgres -d postgres -X -q -v ON_ERROR_STOP=1 "$@"; }
run() { node scripts/backend/verify-timezone.mjs "$DIR" "$URL" 2>&1 | grep -E "^(not ok|ok|timezone)|passed|failed" | head -14; }
mutant() { # name, description, body
  echo "## $1: $2"
  P <<SQL
create function public.qa3rest_$1() returns trigger language plpgsql security definer as \$\$ begin
 if new.timezone is distinct from old.timezone then $3 end if; return new; end \$\$;
create trigger qa3rest_$1 after update on public.profiles for each row execute function public.qa3rest_$1();
SQL
  run
  P -c "drop trigger qa3rest_$1 on public.profiles; drop function public.qa3rest_$1();"
}
echo "# AC16 time zone mutation checks, $(date -u +%FT%TZ)"
mutant m1 "a zone change recomputes every workout and meal local_date in the new zone" \
 "update public.workout_sessions set local_date = (started_at at time zone new.timezone)::date where owner_id = new.id; update public.meal_items set local_date = (consumed_at at time zone new.timezone)::date where owner_id = new.id;"
mutant m2 "a zone change shifts every body entry's instant" \
 "update public.body_entries set measured_at = measured_at + interval '1 hour' where owner_id = new.id;"
mutant m3 "a zone change rewrites the zone of every body entry (and so, for a reader, its date)" \
 "update public.body_entries set timezone = new.timezone where owner_id = new.id;"
mutant m4 "a zone change recomputes every body entry's local_date" \
 "update public.body_entries set local_date = (measured_at at time zone new.timezone)::date where owner_id = new.id;"
mutant m5 "a zone change moves every set's performed_at by an hour" \
 "update public.performed_sets set performed_at = performed_at + interval '1 hour' where session_id in (select id from public.workout_sessions where owner_id = new.id);"
echo "## no mutant (restored)"; run
