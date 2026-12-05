-- G17.api part 2: the register list, the CSV/XLSX import and the account read model (PRD 12.2, 12.3, 13.5; AC06; NF-02).
-- Gym staff have operational records only. Nothing here reads or writes a member's sessions, food, body entries, goals, private
-- photos or raw AI results, and no role, flag or consent changes that.

-- 1. Register columns. An external ID lets a re-import find the same person; an opening balance is a labelled charge.
alter table public.gym_members add column external_id text check(external_id is null or length(external_id) between 1 and 64);
create unique index gym_members_external on public.gym_members(gym_id,external_id) where external_id is not null;
alter table public.gym_charges add column kind text not null default 'membership' check(kind in ('membership','opening_balance'));

create function private.try_date(p text) returns date language plpgsql immutable set search_path='' as $$
begin
 if p ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' and p>='1900-01-01' and p<='2100-12-31' then return p::date; end if;
 return null;
exception when others then return null;
end $$;
revoke all on function private.try_date(text) from public,anon;

-- 2. The register list (PRD 13.1: membership state is separate from payment state): search, filters, a keyset cursor on the gym-scoped member number, 50 by default and 100 at most.
create function private.gym_register(p_gym uuid,p_query jsonb) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare scope text:=private.gym_scope(p_gym);q jsonb:=coalesce(p_query,'{}'::jsonb);lim integer:=50;today date;gym public.gyms;
 term text;digits text;status_f text;due_f text;tag_f text;link_f text;from_d date;to_d date;archived_f text:='active';after_n integer;rows jsonb;more boolean;cursor_n integer;
begin
 if scope is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if scope not in ('owner','manager','front_desk') then raise exception 'A staff role is required' using errcode='42501'; end if;
 if jsonb_typeof(q)<>'object' then raise exception 'The register query must be an object' using errcode='PT422'; end if;
 perform private.assert_no_health_scope(q);
 if exists(select 1 from jsonb_object_keys(q) k where k not in ('q','status','due','tag','link','joinedFrom','joinedTo','archived','limit','after')) then raise exception 'Unsupported register filter' using errcode='PT422'; end if;
 if q ? 'limit' then
  if jsonb_typeof(q->'limit')<>'number' or (q->>'limit') !~ '^[0-9]+$' or (q->>'limit')::integer not between 1 and 100 then raise exception 'The page size is from 1 to 100' using errcode='PT422'; end if;
  lim:=(q->>'limit')::integer;
 end if;
 if q ? 'after' then
  if jsonb_typeof(q->'after')<>'number' or (q->>'after') !~ '^[0-9]{1,9}$' then raise exception 'The cursor is a member number' using errcode='PT422'; end if;
  after_n:=(q->>'after')::integer;
 end if;
 term:=nullif(btrim(coalesce(q->>'q','')),'');
 if term is not null and length(term)>100 then raise exception 'The search text is at most 100 characters' using errcode='PT422'; end if;
 digits:=regexp_replace(coalesce(term,''),'[^0-9]','','g');
 status_f:=q->>'status';
 if status_f is not null and status_f not in ('active','frozen','scheduled','lapsed','cancelled','none') then raise exception 'Unsupported membership status filter' using errcode='PT422'; end if;
 due_f:=q->>'due';
 if due_f is not null and due_f not in ('any','overdue') then raise exception 'Unsupported due filter' using errcode='PT422'; end if;
 tag_f:=nullif(btrim(coalesce(q->>'tag','')),'');
 link_f:=q->>'link';
 if link_f is not null and link_f not in ('linked','unlinked') then raise exception 'Unsupported link filter' using errcode='PT422'; end if;
 if q ? 'joinedFrom' then from_d:=private.try_date(q->>'joinedFrom'); if from_d is null then raise exception 'joinedFrom is a date, YYYY-MM-DD' using errcode='PT422'; end if; end if;
 if q ? 'joinedTo' then to_d:=private.try_date(q->>'joinedTo'); if to_d is null then raise exception 'joinedTo is a date, YYYY-MM-DD' using errcode='PT422'; end if; end if;
 if q ? 'archived' then archived_f:=q->>'archived'; if archived_f not in ('active','archived','all') then raise exception 'Unsupported archived filter' using errcode='PT422'; end if; end if;
 select * into gym from public.gyms where id=p_gym;
 today:=(now() at time zone gym.timezone)::date;
 -- Set-based and limited to the candidate members: with no status or due filter only the page (plus one) is priced, so a first
 -- page of a 1,000-member register reads about 100 members' rows and not the whole tenant's (NF-02).
 with cand as (
  select m.* from public.gym_members m
  where m.gym_id=p_gym
   and (archived_f='all' or (archived_f='active' and not m.archived) or (archived_f='archived' and m.archived))
   and (term is null or strpos(lower(m.name),lower(term))>0 or (length(digits)>=3 and strpos(coalesce(m.phone,''),digits)>0) or (digits<>'' and length(digits)<=9 and m.number=digits::integer))
   and (tag_f is null or tag_f=any(m.tags))
   and (link_f is null or (link_f='linked')=(m.linked_user_id is not null))
   and (from_d is null or m.joined_on>=from_d) and (to_d is null or m.joined_on<=to_d)
   and (after_n is null or m.number>after_n)
  order by m.number
  limit (case when status_f is null and due_f is null then lim+1 end)),
 ids as materialized (select id from cand),
 adj as (select x.charge_id,sum(x.delta_paise) s from public.gym_charge_adjustments x where x.gym_id=p_gym and x.member_id in (select id from ids) group by x.charge_id),
 alc as (select x.charge_id,sum(x.delta_paise) s from public.gym_allocations x where x.gym_id=p_gym and x.member_id in (select id from ids) group by x.charge_id),
 money as (
  select c.member_id,sum(c.amount_paise+coalesce(adj.s,0)-coalesce(alc.s,0)) due,
   sum(case when c.due_on<today then c.amount_paise+coalesce(adj.s,0)-coalesce(alc.s,0) else 0 end) overdue
  from public.gym_charges c left join adj on adj.charge_id=c.id left join alc on alc.charge_id=c.id
  where c.gym_id=p_gym and c.member_id in (select id from ids) group by c.member_id),
 pev as (select x.payment_id,sum(x.amount_paise) s from public.gym_principal_events x where x.gym_id=p_gym and x.member_id in (select id from ids) group by x.payment_id),
 pal as (select x.payment_id,sum(x.delta_paise) s from public.gym_allocations x where x.gym_id=p_gym and x.member_id in (select id from ids) group by x.payment_id),
 credit as (
  select p.member_id,sum(p.amount_paise-coalesce(pev.s,0)-coalesce(pal.s,0)) credit
  from public.gym_payments p left join pev on pev.payment_id=p.id left join pal on pal.payment_id=p.id
  where p.gym_id=p_gym and p.member_id in (select id from ids) group by p.member_id),
 ms as (
  select t.member_id,count(*) terms,
   bool_or(today>=t.starts_on and today<t.ends_on and (t.cancelled_on is null or today<t.cancelled_on)) current_term,
   bool_or(t.cancelled_on is null and t.starts_on>today) future_term
  from public.gym_memberships t where t.gym_id=p_gym and t.member_id in (select id from ids) group by t.member_id),
 frozen as (
  select distinct f.member_id from public.gym_freezes f join public.gym_memberships t on t.id=f.membership_id
  where f.gym_id=p_gym and f.member_id in (select id from ids) and f.status='approved'
   and today>=t.starts_on and today<t.ends_on and (t.cancelled_on is null or today<t.cancelled_on) and today>=f.starts_on and today<f.ends_on),
 last_term as (
  select distinct on (t.member_id) t.member_id,(t.cancelled_on is not null) was_cancelled
  from public.gym_memberships t where t.gym_id=p_gym and t.member_id in (select id from ids) order by t.member_id,t.ends_on desc,t.id),
 base as (
  select m.*,
   case when ms.terms is null then 'none'
    when ms.current_term then case when fr.member_id is not null then 'frozen' else 'active' end
    when ms.future_term then 'scheduled'
    when lt.was_cancelled then 'cancelled' else 'lapsed' end status,
   coalesce(mo.due,0) due,coalesce(mo.overdue,0) overdue,coalesce(cr.credit,0) credit
  from cand m left join money mo on mo.member_id=m.id left join credit cr on cr.member_id=m.id left join ms on ms.member_id=m.id
   left join frozen fr on fr.member_id=m.id left join last_term lt on lt.member_id=m.id),
 picked as (
  select * from base b where (status_f is null or b.status=status_f) and (due_f is null or (due_f='any' and b.due>0) or (due_f='overdue' and b.overdue>0)) order by b.number limit lim+1),
 page as (select * from picked order by number limit lim)
 select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'number',p.number,'name',p.name,'phone',p.phone,'email',p.email,'ageStatus',p.age_status,'joinedOn',p.joined_on,'tags',to_jsonb(p.tags),'archived',p.archived,
   'linkState',case when p.linked_user_id is null then 'unlinked' else 'linked' end,'externalId',p.external_id,'revision',p.revision,'status',p.status,
   'validThrough',(select max(least(m.ends_on,coalesce(m.cancelled_on,m.ends_on)))-1 from public.gym_memberships m where m.gym_id=p_gym and m.member_id=p.id and (m.cancelled_on is null or m.cancelled_on>today)),
   'dueAmountPaise',p.due,'overdueAmountPaise',p.overdue,'creditAmountPaise',p.credit,
   'pendingRequest',exists(select 1 from public.gym_requests r where r.gym_id=p_gym and r.member_id=p.id and r.status='pending')) order by p.number),'[]'::jsonb),
  (select count(*)>lim from picked),
  (select max(z.number) from (select number from picked order by number limit lim) z)
  into rows,more,cursor_n from page p;
 return jsonb_build_object('rows',rows,'limit',lim,'nextCursor',case when more then cursor_n end,'today',today);
end $$;
revoke all on function private.gym_register(uuid,jsonb) from public,anon;
grant execute on function private.gym_register(uuid,jsonb) to authenticated;
create function public.gym_register_v1(p_gym uuid,p_query jsonb default '{}'::jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.gym_register(p_gym,p_query)$$;
revoke all on function public.gym_register_v1(uuid,jsonb) from public,anon;
grant execute on function public.gym_register_v1(uuid,jsonb) to authenticated;

-- 4. Front-desk requests (PRD 12.1): a request is not a charge and not an activation; an owner or manager approves it.
create table public.gym_requests (
 id uuid primary key,gym_id uuid not null,member_id uuid not null,
 type text not null check(type in ('membership.issue','membership.renew','membership.cancel')),
 plan_id uuid,plan_version integer,starts_on date,renewal_of uuid,membership_id uuid,effective_on date,
 reason text not null check(length(btrim(reason)) between 1 and 2000),
 status text not null default 'pending' check(status in ('pending','approved','rejected','cancelled')),
 requested_by uuid not null references public.profiles(id),decided_by uuid references public.profiles(id),decision_reason text check(decision_reason is null or length(decision_reason)<=2000),decided_at timestamptz,
 result jsonb,revision integer not null default 1,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 foreign key(gym_id,member_id) references public.gym_members(gym_id,id),
 check((type='membership.cancel' and membership_id is not null and effective_on is not null) or (type<>'membership.cancel' and plan_id is not null and plan_version is not null and starts_on is not null))
);
create index gym_requests_pending on public.gym_requests(gym_id,created_at) where status='pending';
create index gym_requests_member on public.gym_requests(gym_id,member_id);
alter table public.gym_requests enable row level security;
revoke all on public.gym_requests from anon,authenticated;
grant select on public.gym_requests to authenticated;
create policy gym_requests_staff_read on public.gym_requests for select to authenticated using (private.gym_role(gym_id) is not null);
create trigger gym_requests_touch before update on public.gym_requests for each row execute function private.touch_updated_at();
create trigger gym_read_only_when_offboarded before insert or update or delete on public.gym_requests for each row execute function private.guard_gym_writable();

-- 5. Correction groups: one atomic reverse-and-replace (or refund and waiver) with its steps linked (PRD 13.3).
create table public.gym_correction_groups (
 id uuid primary key,gym_id uuid not null references public.gyms(id),reason text not null check(length(btrim(reason)) between 1 and 2000),
 links jsonb not null check(jsonb_typeof(links)='array'),actor_id uuid not null references public.profiles(id),created_at timestamptz not null default now()
);
create index gym_correction_groups_gym on public.gym_correction_groups(gym_id,created_at);
alter table public.gym_correction_groups enable row level security;
revoke all on public.gym_correction_groups from anon,authenticated;
grant select on public.gym_correction_groups to authenticated;
create policy gym_correction_groups_finance_read on public.gym_correction_groups for select to authenticated using (private.gym_role(gym_id) in ('owner','manager'));
create trigger gym_ledger_append_only before update or delete on public.gym_correction_groups for each row execute function private.guard_gym_ledger();
create trigger gym_ledger_no_truncate before truncate on public.gym_correction_groups for each statement execute function private.guard_gym_ledger();
create trigger gym_read_only_when_offboarded before insert on public.gym_correction_groups for each row execute function private.guard_gym_writable();

-- 6. Import batches. The preview stores every row's result; commit saves only the selected rows, once.
create table public.gym_import_batches (
 id uuid primary key,gym_id uuid not null references public.gyms(id),created_by uuid not null references public.profiles(id),
 mode text not null check(mode in ('create','create_update')),file_name text not null default '' check(length(file_name)<=200),
 status text not null default 'previewed' check(status in ('previewed','committed')),
 row_count integer not null check(row_count between 1 and 2000),valid_count integer not null,error_count integer not null,duplicate_count integer not null,update_count integer not null,
 preview_hash text not null,rows jsonb not null check(jsonb_typeof(rows)='array'),selection_hash text,result jsonb,committed_by uuid references public.profiles(id),committed_at timestamptz,
 revision integer not null default 1,created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create index gym_import_batches_gym on public.gym_import_batches(gym_id,created_at desc);
alter table public.gym_import_batches enable row level security;
revoke all on public.gym_import_batches from anon,authenticated;
grant select on public.gym_import_batches to authenticated;
create policy gym_import_batches_finance_read on public.gym_import_batches for select to authenticated using (private.gym_role(gym_id) in ('owner','manager'));
create trigger gym_import_batches_touch before update on public.gym_import_batches for each row execute function private.touch_updated_at();
create trigger gym_read_only_when_offboarded before insert or update or delete on public.gym_import_batches for each row execute function private.guard_gym_writable();

-- 7. Row validation, set-based so that 2,000 rows stay far inside the statement timeout. Nothing is coerced silently: a bad phone
-- or date is an error on its row, and a row keeps the number it had in the file.
create function private.gym_import_check(p_gym uuid,p_scope text,p_mode text,p_rows jsonb,p_today date)
returns table(rownum integer,status text,errors text[],warnings text[],normalized jsonb,duplicate jsonb,raw jsonb)
language sql stable security definer set search_path='' as $$
 with src as (
  select ord::integer ord,e rawrow,case when jsonb_typeof(e->'row')='number' and (e->>'row') ~ '^[1-9][0-9]{0,6}$' then (e->>'row')::integer when e ? 'row' then null else ord::integer+1 end rn
  from jsonb_array_elements(p_rows) with ordinality t(e,ord)),
 flat as (
  select s.ord,s.rn,s.rawrow,
   exists(select 1 from jsonb_each(s.rawrow-'row') kv where jsonb_typeof(kv.value) not in ('string','null')) nontext,
   nullif(btrim(s.rawrow->>'external_member_id'),'') ext,nullif(btrim(s.rawrow->>'name'),'') nm,nullif(btrim(s.rawrow->>'phone'),'') ph,
   nullif(lower(btrim(s.rawrow->>'email')),'') em,nullif(btrim(s.rawrow->>'age_status'),'') age,nullif(btrim(s.rawrow->>'joined_on'),'') jo,
   nullif(btrim(s.rawrow->>'plan_code'),'') pc,nullif(btrim(s.rawrow->>'starts_on'),'') st,nullif(btrim(s.rawrow->>'ends_on'),'') en,
   nullif(btrim(s.rawrow->>'opening_due'),'') od,nullif(btrim(s.rawrow->>'tags'),'') tg
  from src s),
 lp as (select distinct on (x.id) x.* from public.gym_plans x where x.gym_id=p_gym order by x.id,x.version desc),
 parsed as (
  select f.*,
   case when f.ph ~ '^\+91[6-9][0-9]{9}$' then f.ph when f.ph ~ '^[6-9][0-9]{9}$' then '+91'||f.ph end phone_n,
   private.try_date(f.jo) jo_d,private.try_date(f.st) st_d,private.try_date(f.en) en_d,
   case when f.od ~ '^(0|[1-9][0-9]{0,8})(\.[0-9]{1,2})?$' then split_part(f.od,'.',1)::bigint*100+rpad(coalesce(nullif(split_part(f.od,'.',2),''),'0'),2,'0')::bigint end od_p,
   case when f.tg is null then '{}'::text[] else array(select btrim(t) from unnest(string_to_array(regexp_replace(f.tg,'\s*[;|]\s*',';','g'),';')) t where btrim(t)<>'') end tags_a,
   (select count(*) from lp where upper(lp.code)=upper(f.pc)) plan_hits,
   (select to_jsonb(x) from (select lp.id,lp.version,lp.code,lp.name,lp.duration_value,lp.duration_unit,lp.fee_paise,lp.archived from lp where upper(lp.code)=upper(f.pc) limit 1) x) plan_j,
   (select m.id from public.gym_members m where m.gym_id=p_gym and f.ext is not null and m.external_id=f.ext) ex_by_ext,
   (select m.id from public.gym_members m where m.gym_id=p_gym and f.ph is not null and m.phone=case when f.ph ~ '^\+91[6-9][0-9]{9}$' then f.ph when f.ph ~ '^[6-9][0-9]{9}$' then '+91'||f.ph end limit 1) ex_by_phone
  from flat f),
 errs as (
  select p.*,array_remove(array[
   case when p.rn is null then 'ROW_NUMBER_INVALID' end,
   case when p.nontext then 'VALUE_NOT_TEXT' end,
   case when p.nm is null then 'NAME_REQUIRED' when length(p.nm)>100 then 'NAME_TOO_LONG' end,
   case when p.ph is not null and p.phone_n is null then 'PHONE_INVALID' end,
   case when p.em is not null and (p.em !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or length(p.em)>254) then 'EMAIL_INVALID' end,
   case when p.age is null then 'AGE_STATUS_REQUIRED' when p.age='minor' then 'MINOR_DISABLED' when p.age not in ('adult','unknown') then 'AGE_STATUS_INVALID' end,
   case when p.jo is null then 'JOINED_ON_REQUIRED' when p.jo_d is null then 'JOINED_ON_INVALID' end,
   case when p.ext is not null and length(p.ext)>64 then 'EXTERNAL_ID_TOO_LONG' end,
   case when p.tg is not null and (cardinality(p.tags_a)>10 or exists(select 1 from unnest(p.tags_a) t where length(t)>40)) then 'TAGS_INVALID' end,
   case when p.od is not null and p.od_p is null then 'OPENING_DUE_INVALID' end,
   case when p_scope='front_desk' and (p.pc is not null or p.st is not null or p.en is not null or p.od is not null) then 'FINANCIAL_COLUMNS_NEED_OWNER_OR_MANAGER' end,
   case when p_scope<>'front_desk' and p.pc is not null and p.plan_hits=0 then 'PLAN_UNKNOWN' when p_scope<>'front_desk' and p.pc is not null and p.plan_hits>1 then 'PLAN_AMBIGUOUS'
        when p_scope<>'front_desk' and p.pc is not null and (p.plan_j->>'archived')::boolean then 'PLAN_ARCHIVED' end,
   case when p_scope<>'front_desk' and p.pc is not null and p.st is null then 'STARTS_ON_REQUIRED' when p.st is not null and p.st_d is null then 'STARTS_ON_INVALID' end,
   case when p.en is not null and p.en_d is null then 'ENDS_ON_INVALID' end,
   case when p.en is not null and p.pc is null then 'ENDS_ON_NEEDS_PLAN' end,
   case when p.st_d is not null and p.en_d is not null and p.en_d<=p.st_d then 'ENDS_BEFORE_START' end,
   case when p.st is not null and p.pc is null and p_scope<>'front_desk' then 'STARTS_ON_NEEDS_PLAN' end
  ],null) errors from parsed p),
 dup as (
  select e.*,
   count(*) filter (where e.cardinality_ok) over (partition by e.ext order by e.ord) ext_seen,
   count(*) filter (where e.cardinality_ok) over (partition by e.phone_n order by e.ord) phone_seen
  from (select x.*,(cardinality(x.errors)=0) cardinality_ok from errs x) e)
 select d.rn,
  case when cardinality(d.errors)>0 then 'error'
   when d.ex_by_ext is not null then case when p_mode='create_update' then 'update' else 'duplicate' end
   when d.ex_by_phone is not null then 'duplicate'
   when d.ext is not null and d.ext_seen>1 then 'duplicate'
   when d.phone_n is not null and d.phone_seen>1 then 'duplicate'
   else 'valid' end,
  d.errors,
  array_remove(array[case when d.ex_by_ext is not null and p_mode='create_update' and (d.pc is not null or d.st is not null or d.en is not null or d.od is not null) then 'FINANCIAL_COLUMNS_IGNORED' end],null),
  jsonb_build_object('externalId',d.ext,'name',d.nm,'phone',d.phone_n,'email',d.em,'ageStatus',d.age,'joinedOn',d.jo_d,'tags',to_jsonb(d.tags_a),
   'planCode',d.pc,'planId',d.plan_j->>'id','planVersion',(d.plan_j->>'version')::integer,'planName',d.plan_j->>'name','startsOn',d.st_d,
   'endsOn',case when d.pc is null or d.st_d is null then null else coalesce(d.en_d,private.membership_end(d.st_d,(d.plan_j->>'duration_value')::integer,d.plan_j->>'duration_unit')) end,
   'validThrough',case when d.pc is null or d.st_d is null then null else coalesce(d.en_d,private.membership_end(d.st_d,(d.plan_j->>'duration_value')::integer,d.plan_j->>'duration_unit'))-1 end,
   'openingDuePaise',d.od_p,'memberId',d.ex_by_ext,
   'before',case when d.ex_by_ext is not null then (select jsonb_build_object('name',m.name,'phone',m.phone,'email',m.email,'ageStatus',m.age_status,'tags',to_jsonb(m.tags),'revision',m.revision) from public.gym_members m where m.id=d.ex_by_ext) end),
  case when d.ex_by_ext is not null then jsonb_build_object('reason','external_id','memberId',d.ex_by_ext)
       when d.ex_by_phone is not null then jsonb_build_object('reason','phone','memberId',d.ex_by_phone)
       when d.ext is not null and d.ext_seen>1 then jsonb_build_object('reason','in_file','field','external_member_id')
       when d.phone_n is not null and d.phone_seen>1 then jsonb_build_object('reason','in_file','field','phone') end,
  d.rawrow
 from dup d order by d.ord
$$;
revoke all on function private.gym_import_check(uuid,text,text,jsonb,date) from public,anon,authenticated;

create function private.gym_import_summary(p jsonb) returns jsonb language sql immutable set search_path='' as $$
 select jsonb_build_object('rows',jsonb_array_length(p),'valid',count(*) filter(where r->>'status'='valid'),'errors',count(*) filter(where r->>'status'='error'),
  'duplicates',count(*) filter(where r->>'status'='duplicate'),'updates',count(*) filter(where r->>'status'='update')) from jsonb_array_elements(p) r
$$;
revoke all on function private.gym_import_summary(jsonb) from public,anon,authenticated;

-- 8. import.preview and import.commit, one command surface. Both check scope first and replay by operation ID.
create function private.gym_import_command(p_command jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare gid uuid:=(p_command->>'gymId')::uuid;oid uuid:=(p_command->>'id')::uuid;kind text:=p_command->>'kind';body jsonb:=p_command->'payload';uid uuid:=auth.uid();
 scope text;previous public.gym_commands;fingerprint text:=md5(p_command::text);gym public.gyms;today date;mode text;rows_in jsonb;checked jsonb;summary jsonb;batch public.gym_import_batches;
 res jsonb;bid uuid;selected integer[];reviewed integer[];sel_hash text;bad integer[];notice text;created integer:=0;updated integer:=0;seq integer;rw record;member_id uuid;
 extid text;outcomes jsonb:='[]'::jsonb;plan public.gym_plans;mrow public.gym_members;membership_id uuid;opening jsonb;
begin
 if not private.member_active() or gid is null or oid is null or body is null or jsonb_typeof(body)<>'object' then raise exception 'Active account and command required' using errcode='42501'; end if;
 scope:=private.gym_scope(gid);
 if scope is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if scope not in ('owner','manager','front_desk') then raise exception 'A staff role is required' using errcode='42501'; end if;
 if kind not in ('import.preview','import.commit') then raise exception 'Unsupported import operation' using errcode='22023'; end if;
 if octet_length(p_command::text)>10000000 then raise exception 'The import is larger than 10 MB' using errcode='PT413'; end if;
 perform pg_advisory_xact_lock(hashtextextended(gid::text,1));
 select * into previous from public.gym_commands where id=oid;
 if found then
  if previous.gym_id<>gid or previous.actor_id<>uid or previous.input_hash<>fingerprint then raise exception 'Command ID reused' using errcode='22023'; end if;
  if previous.kind='import.preview' then
   select * into batch from public.gym_import_batches where id=(previous.result->>'batchId')::uuid;
   return jsonb_build_object('batchId',batch.id,'status','previewed','mode',batch.mode,'summary',private.gym_import_summary(batch.rows),'previewHash',batch.preview_hash,'rows',(select jsonb_agg(r-'raw' order by (r->>'row')::integer) from jsonb_array_elements(batch.rows) r));
  end if;
  return previous.result;
 end if;
 select * into gym from public.gyms where id=gid and closed_at is null for update;
 if not found then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if gym.offboarded_at is not null then raise exception 'This gym is offboarded and read-only; its export stays available' using errcode='PT423'; end if;
 today:=(now() at time zone gym.timezone)::date;
 if kind='import.preview' then
  perform private.assert_no_health_scope(body-'rows');
  bid:=(body->>'batchId')::uuid;mode:=coalesce(body->>'mode','create');rows_in:=body->'rows';
  if bid is null or mode not in ('create','create_update') then raise exception 'A batch ID and a mode (create or create_update) are required' using errcode='PT422'; end if;
  if exists(select 1 from public.gym_import_batches where id=bid and gym_id<>gid) then raise exception 'Gym record not found' using errcode='PT404'; end if;
  if exists(select 1 from public.gym_import_batches where id=bid) then raise exception 'This batch ID is already used' using errcode='PT409'; end if;
  if jsonb_typeof(rows_in)<>'array' or jsonb_array_length(rows_in)=0 then raise exception 'The file has no data rows' using errcode='PT422'; end if;
  if jsonb_array_length(rows_in)>2000 then raise exception 'The file has more than 2,000 data rows' using errcode='PT413'; end if;
  if mode='create_update' and scope='front_desk' then raise exception 'Updating existing members needs an owner or manager' using errcode='42501'; end if;
  if length(coalesce(body->>'fileName',''))>200 then raise exception 'The file name is at most 200 characters' using errcode='PT422'; end if;
  if exists(select 1 from jsonb_array_elements(rows_in) e where jsonb_typeof(e)<>'object') then raise exception 'Every row is an object' using errcode='PT422'; end if;
  if exists(select 1 from jsonb_array_elements(rows_in) e,jsonb_object_keys(e) k where k not in ('row','external_member_id','name','phone','email','age_status','joined_on','plan_code','starts_on','ends_on','opening_due','tags')) then raise exception 'The file has a column that is not in the template' using errcode='PT422'; end if;
  if exists(select 1 from jsonb_array_elements(rows_in) e,jsonb_each(e-'row') kv where jsonb_typeof(kv.value)='string' and length(kv.value#>>'{}')>500) then raise exception 'A cell is longer than 500 characters' using errcode='PT422'; end if;
  select jsonb_agg(jsonb_build_object('row',c.rownum,'status',c.status,'errors',to_jsonb(c.errors),'warnings',to_jsonb(c.warnings),'normalized',c.normalized,'duplicate',c.duplicate,'raw',c.raw,'outcome',null) order by c.rownum)
   into checked from private.gym_import_check(gid,scope,mode,rows_in,today) c;
  if exists(select 1 from jsonb_array_elements(checked) r where r->>'row' is null) or (select count(distinct r->>'row') from jsonb_array_elements(checked) r)<>jsonb_array_length(checked) then raise exception 'Row numbers must be positive and unique' using errcode='PT422'; end if;
  summary:=private.gym_import_summary(checked);
  insert into public.gym_import_batches(id,gym_id,created_by,mode,file_name,row_count,valid_count,error_count,duplicate_count,update_count,preview_hash,rows)
   values(bid,gid,uid,mode,coalesce(body->>'fileName',''),(summary->>'rows')::integer,(summary->>'valid')::integer,(summary->>'errors')::integer,(summary->>'duplicates')::integer,(summary->>'updates')::integer,
    md5(checked::text),checked);
  res:=jsonb_build_object('batchId',bid,'status','previewed','mode',mode,'summary',summary,'previewHash',md5(checked::text),'rows',(select jsonb_agg(r-'raw' order by (r->>'row')::integer) from jsonb_array_elements(checked) r));
  insert into public.gym_commands(id,gym_id,actor_id,kind,input_hash,result) values(oid,gid,uid,'import.preview',fingerprint,jsonb_build_object('batchId',bid,'status','previewed','summary',summary,'previewHash',md5(checked::text)));
  insert into public.gym_audit(gym_id,actor_id,operation_id,kind,detail) values(gid,uid,oid,'import.preview',jsonb_build_object('batchId',bid,'summary',summary));
  return res;
 end if;
 -- import.commit
 bid:=(body->>'batchId')::uuid;
 select * into batch from public.gym_import_batches where id=bid and gym_id=gid for update;
 if not found then raise exception 'Import batch not found' using errcode='PT404'; end if;
 if scope='front_desk' and batch.created_by<>uid then raise exception 'Import batch not found' using errcode='PT404'; end if;
 if jsonb_typeof(body->'selectedRows')<>'array' or exists(select 1 from jsonb_array_elements(body->'selectedRows') e where jsonb_typeof(e)<>'number' or (e#>>'{}') !~ '^[1-9][0-9]{0,6}$') then raise exception 'Select the rows to save' using errcode='PT422'; end if;
 selected:=array(select distinct (e#>>'{}')::integer from jsonb_array_elements(body->'selectedRows') e order by 1);
 if cardinality(selected)=0 then raise exception 'Select at least one row to save' using errcode='PT422'; end if;
 reviewed:='{}';
 if body ? 'reviewedDuplicates' then
  if jsonb_typeof(body->'reviewedDuplicates')<>'array' or exists(select 1 from jsonb_array_elements(body->'reviewedDuplicates') e where jsonb_typeof(e)<>'number' or (e#>>'{}') !~ '^[1-9][0-9]{0,6}$') then raise exception 'Reviewed duplicates are row numbers' using errcode='PT422'; end if;
  reviewed:=array(select distinct (e#>>'{}')::integer from jsonb_array_elements(body->'reviewedDuplicates') e order by 1);
  if cardinality(reviewed)>0 and scope not in ('owner','manager') then raise exception 'Possible duplicates need an owner or manager review' using errcode='42501'; end if;
 end if;
 sel_hash:=md5(selected::text||'|'||reviewed::text);
 if batch.status='committed' then
  if batch.selection_hash<>sel_hash then raise exception 'This batch was already saved with a different selection' using errcode='PT409'; end if;
  insert into public.gym_commands(id,gym_id,actor_id,kind,input_hash,result) values(oid,gid,uid,'import.commit',fingerprint,batch.result);
  return batch.result;
 end if;
 if body->>'previewHash' is null or body->>'previewHash'<>batch.preview_hash then raise exception 'The preview changed; preview the file again' using errcode='PT409'; end if;
 notice:=nullif(btrim(coalesce(body->>'noticeVersion','')),'');
 if notice is null or length(notice)>100 then raise exception 'The notice version is required' using errcode='PT422'; end if;
 if exists(select 1 from unnest(selected) s where not exists(select 1 from jsonb_array_elements(batch.rows) r where (r->>'row')::integer=s)) then raise exception 'A selected row is not in this batch' using errcode='PT422'; end if;
 bad:=array(select s from unnest(selected) s join jsonb_array_elements(batch.rows) r on (r->>'row')::integer=s where r->>'status'='error');
 if cardinality(bad)>0 then raise exception 'Rows with errors cannot be saved: %',array_to_string(bad,', ') using errcode='PT422'; end if;
 bad:=array(select s from unnest(selected) s join jsonb_array_elements(batch.rows) r on (r->>'row')::integer=s where r->>'status'='duplicate' and not (s=any(reviewed)));
 if cardinality(bad)>0 then raise exception 'Possible duplicates need an explicit review: %',array_to_string(bad,', ') using errcode='PT422'; end if;
 select coalesce(max(member_sequence),0) into seq from public.gyms where id=gid;
 for rw in select (x->>'row')::integer rn,x->>'status' st,x->'normalized' nz from jsonb_array_elements(batch.rows) x where (x->>'row')::integer=any(selected) order by (x->>'row')::integer loop
  if rw.st='update' then
   select * into mrow from public.gym_members where id=(rw.nz->>'memberId')::uuid and gym_id=gid for update;
   if not found or mrow.revision<>(rw.nz->'before'->>'revision')::integer then raise exception 'Member changed since the preview (row %); preview the file again',rw.rn using errcode='PT409'; end if;
   update public.gym_members set name=rw.nz->>'name',phone=coalesce(rw.nz->>'phone',phone),email=coalesce(rw.nz->>'email',email),age_status=rw.nz->>'ageStatus',
    tags=case when jsonb_array_length(rw.nz->'tags')>0 then array(select jsonb_array_elements_text(rw.nz->'tags')) else tags end,revision=revision+1 where id=mrow.id;
   updated:=updated+1;outcomes:=outcomes||jsonb_build_array(jsonb_build_object('row',rw.rn,'outcome','updated','memberId',mrow.id));
  else
   seq:=seq+1;member_id:=md5(bid::text||':'||rw.rn)::uuid;
   extid:=rw.nz->>'externalId';
   -- A duplicate the owner reviewed and chose to save keeps no second copy of an external ID the register already holds.
   if extid is not null and exists(select 1 from public.gym_members where gym_id=gid and external_id=extid) then extid:=null; end if;
   if exists(select 1 from public.gym_members where id=member_id) then raise exception 'Gym record not found' using errcode='PT404'; end if;
   insert into public.gym_members(id,gym_id,number,name,phone,email,age_status,joined_on,tags,notes,notice_version,external_id)
    values(member_id,gid,seq,rw.nz->>'name',rw.nz->>'phone',rw.nz->>'email',rw.nz->>'ageStatus',(rw.nz->>'joinedOn')::date,array(select jsonb_array_elements_text(rw.nz->'tags')),'',notice,extid);
   if rw.nz->>'planCode' is not null then
    select * into plan from public.gym_plans where id=(rw.nz->>'planId')::uuid and gym_id=gid order by version desc limit 1;
    if not found or plan.version<>(rw.nz->>'planVersion')::integer or plan.archived then raise exception 'A plan changed since the preview (row %); preview the file again',rw.rn using errcode='PT409'; end if;
    membership_id:=md5(bid::text||':m:'||rw.rn)::uuid;
    insert into public.gym_memberships(id,gym_id,member_id,plan_id,plan_version,starts_on,ends_on,original_ends_on,snapshot,actor_id)
     values(membership_id,gid,member_id,plan.id,plan.version,(rw.nz->>'startsOn')::date,(rw.nz->>'endsOn')::date,(rw.nz->>'endsOn')::date,to_jsonb(plan)-'gym_id'-'created_at',uid);
   end if;
   if coalesce((rw.nz->>'openingDuePaise')::bigint,0)>0 then
    insert into public.gym_charges(id,gym_id,member_id,membership_id,amount_paise,due_on,label,actor_id,kind)
     values(md5(bid::text||':c:'||rw.rn)::uuid,gid,member_id,null,(rw.nz->>'openingDuePaise')::bigint,today,'Opening balance (imported)',uid,'opening_balance');
   end if;
   created:=created+1;outcomes:=outcomes||jsonb_build_array(jsonb_build_object('row',rw.rn,'outcome','saved','memberId',member_id,'number',seq));
  end if;
 end loop;
 if created>0 then update public.gyms set member_sequence=seq where id=gid; end if;
 -- The file's raw cells are dropped once the batch is committed; the normalised rows and outcomes remain as the record.
 select jsonb_agg(case when (x->>'row')::integer=any(selected) then (x-'raw')||jsonb_build_object('outcome',(select o->>'outcome' from jsonb_array_elements(outcomes) o where (o->>'row')::integer=(x->>'row')::integer),'memberId',(select o->>'memberId' from jsonb_array_elements(outcomes) o where (o->>'row')::integer=(x->>'row')::integer))
                  else (x-'raw')||jsonb_build_object('outcome',case when x->>'status'='error' then 'error' else 'skipped' end) end order by (x->>'row')::integer)
  into checked from jsonb_array_elements(batch.rows) x;
 res:=jsonb_build_object('batchId',bid,'status','committed','saved',created,'updated',updated,'skipped',(select count(*) from jsonb_array_elements(checked) x where x->>'outcome'='skipped'),'errors',(select count(*) from jsonb_array_elements(checked) x where x->>'outcome'='error'),
  'rows',(select jsonb_agg(jsonb_build_object('row',x->>'row','outcome',x->>'outcome','memberId',x->>'memberId','errors',x->'errors') order by (x->>'row')::integer) from jsonb_array_elements(checked) x));
 update public.gym_import_batches set status='committed',rows=checked,selection_hash=sel_hash,result=res,committed_by=uid,committed_at=now(),revision=revision+1 where id=bid;
 insert into public.gym_commands(id,gym_id,actor_id,kind,input_hash,result) values(oid,gid,uid,'import.commit',fingerprint,res);
 insert into public.gym_audit(gym_id,actor_id,operation_id,kind,detail) values(gid,uid,oid,'import.commit',jsonb_build_object('batchId',bid,'saved',created,'updated',updated));
 return res;
end $$;
revoke all on function private.gym_import_command(jsonb) from public,anon;
grant execute on function private.gym_import_command(jsonb) to authenticated;
create function public.gym_import_command_v1(p_command jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.gym_import_command(p_command)$$;
revoke all on function public.gym_import_command_v1(jsonb) from public,anon;
grant execute on function public.gym_import_command_v1(jsonb) to authenticated;

-- The saved/skipped/error report of one batch (the file's own error rows, to download).
create function private.gym_import_get(p_gym uuid,p_batch uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare scope text:=private.gym_scope(p_gym);b public.gym_import_batches;
begin
 if scope is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 if scope not in ('owner','manager','front_desk') then raise exception 'A staff role is required' using errcode='42501'; end if;
 select * into b from public.gym_import_batches where id=p_batch and gym_id=p_gym and (scope in ('owner','manager') or created_by=auth.uid());
 if not found then raise exception 'Import batch not found' using errcode='PT404'; end if;
 return jsonb_build_object('batchId',b.id,'status',b.status,'mode',b.mode,'fileName',b.file_name,'summary',private.gym_import_summary(b.rows),'previewHash',b.preview_hash,'result',b.result,'createdAt',b.created_at,'rows',b.rows);
end $$;
revoke all on function private.gym_import_get(uuid,uuid) from public,anon;
grant execute on function private.gym_import_get(uuid,uuid) to authenticated;
create function public.gym_import_get_v1(p_gym uuid,p_batch uuid) returns jsonb language sql security invoker set search_path='' as $$select private.gym_import_get(p_gym,p_batch)$$;
revoke all on function public.gym_import_get_v1(uuid,uuid) from public,anon;
grant execute on function public.gym_import_get_v1(uuid,uuid) to authenticated;

-- 9. The account read model. A linked member sees their own account without staff-only notes, tags or requests (003 6, QA-1 F-2).
-- Each receipt carries a derived status (a reversed payment keeps its receipt) and the credit says when a request is pending.
create or replace function private.gym_account(p_gym uuid,p_member uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;staff boolean;pending boolean;credit bigint;
begin
 if not private.gym_record_access(p_gym,p_member) then raise exception 'Gym record not found' using errcode='PT404'; end if;
 staff:=private.gym_role(p_gym) is not null;
 select jsonb_build_object('member',case when staff then to_jsonb(m) else to_jsonb(m)-'notes'-'tags' end,
  'memberships',(select coalesce(jsonb_agg(to_jsonb(x) order by starts_on desc,id),'[]') from public.gym_memberships x where gym_id=p_gym and member_id=p_member),
  'charges',(select coalesce(jsonb_agg(to_jsonb(x) order by due_on,id),'[]') from public.gym_charges x where gym_id=p_gym and member_id=p_member),
  'adjustments',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from public.gym_charge_adjustments x where gym_id=p_gym and member_id=p_member),
  'payments',(select coalesce(jsonb_agg(to_jsonb(x) order by received_at desc,id),'[]') from public.gym_payments x where gym_id=p_gym and member_id=p_member),
  'receipts',(select coalesce(jsonb_agg(to_jsonb(x)||jsonb_build_object('status',case when x.kind<>'payment' then 'issued'
     when coalesce((select sum(e.amount_paise) from public.gym_principal_events e where e.payment_id=x.payment_id and e.event_type='reversal'),0)>=(select p.amount_paise from public.gym_payments p where p.id=x.payment_id) then 'reversed'
     when coalesce((select sum(e.amount_paise) from public.gym_principal_events e where e.payment_id=x.payment_id and e.event_type='reversal'),0)>0 then 'partly_reversed' else 'valid' end) order by issued_at desc,id),'[]') from public.gym_receipts x where gym_id=p_gym and member_id=p_member),
  'principal',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from public.gym_principal_events x where gym_id=p_gym and member_id=p_member),
  'allocations',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from public.gym_allocations x where gym_id=p_gym and member_id=p_member),
  'visits',(select coalesce(jsonb_agg(to_jsonb(x) order by occurred_at desc,id),'[]') from (select * from public.gym_visits where gym_id=p_gym and member_id=p_member order by occurred_at desc,id limit 100) x),
  'balance',private.gym_balance(p_gym,p_member)) into result from public.gym_members m where gym_id=p_gym and id=p_member;
 if result is null then raise exception 'Member not found' using errcode='PT404';end if;
 if staff then
  select exists(select 1 from public.gym_requests r where r.gym_id=p_gym and r.member_id=p_member and r.status='pending' and r.type in ('membership.issue','membership.renew')) into pending;
  credit:=(result->'balance'->>'credit')::bigint;
  result:=result||jsonb_build_object('requests',(select coalesce(jsonb_agg(to_jsonb(r)-'result' order by r.created_at desc,r.id),'[]') from public.gym_requests r where r.gym_id=p_gym and r.member_id=p_member),
   'creditLabel',case when credit>0 and pending then 'pending_membership_approval' when credit>0 then 'unapplied_credit' end);
 end if;
 return result;
end $$;
