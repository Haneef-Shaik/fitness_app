-- G18.api attempt 2 (H1, architecture 003 section 6, PRD 12.2 and 16.1). The first migration closed the register row to a linked member;
-- the verifier found the same staff-typed text still readable by a direct table read of the ledger tables (policy `gym_record_read`
-- let the linked member read their own rows, with every column): payment notes, adjustment, refund, cancellation, freeze and decision
-- reasons, visit reasons and the reason of a refund receipt. A linked member now reads their own ledger only through `my_gym_card_v1`
-- (and the older `gym_account_v1`), both of which are built by definer functions and carry none of that text.
--
-- Sweep of every public gym table for member-readable text (decisions):
--   gym_members, gym_roles, gym_commands, gym_audit, gym_requests, gym_correction_groups, gym_import_batches, gym_staff_invites:
--     already staff-only (or the caller's own role row); unchanged.
--   gyms (name, address, contact, code, coverage mode) and gym_plans (code, name, fee): the gym's own business facts, not text about
--     a person; a linked member keeps reading them.
--   gym_memberships, gym_charges, gym_charge_adjustments, gym_payments, gym_principal_events, gym_allocations, gym_receipts,
--     gym_visits, gym_freezes: closed to a member's direct read here (staff text sits in cancel_reason, reason, decision_reason, note,
--     the refund receipt snapshot and the visit reason; gym_charges.label and gym_allocations carry none, but the whole ledger moves to
--     the card so the member has one route and no half-open tables).

-- 1. The nine ledger tables are staff-read. The row filter is the staff role, as `register_read` has it.
do $$declare t text;begin
 foreach t in array array['gym_memberships','gym_freezes','gym_charges','gym_charge_adjustments','gym_payments','gym_principal_events','gym_allocations','gym_receipts','gym_visits'] loop
  execute format('drop policy gym_record_read on public.%I',t);
  execute format('create policy gym_record_read on public.%I for select to authenticated using (private.gym_role(gym_id) is not null)',t);
 end loop;
end $$;

-- 2. What a member may be shown of the ledger: staff-typed text and staff account keys are removed from every list.
create function private.gym_strip_list(p_list jsonb,p_keys text[]) returns jsonb language sql immutable set search_path='' as $$
 select coalesce((select jsonb_agg(e-p_keys order by o) from jsonb_array_elements(coalesce(p_list,'[]'::jsonb)) with ordinality t(e,o)),'[]'::jsonb)
$$;
revoke all on function private.gym_strip_list(jsonb,text[]) from public,anon,authenticated;
create function private.gym_strip_staff_text(p jsonb) returns jsonb language sql immutable set search_path='' as $$
 select p||jsonb_build_object(
  'memberships',private.gym_strip_list(p->'memberships',array['cancel_reason','actor_id']),
  'charges',private.gym_strip_list(p->'charges',array['actor_id']),
  'adjustments',private.gym_strip_list(p->'adjustments',array['reason','actor_id']),
  'payments',private.gym_strip_list(p->'payments',array['note','actor_id']),
  'principal',private.gym_strip_list(p->'principal',array['reason','actor_id']),
  'allocations',private.gym_strip_list(p->'allocations',array['actor_id']),
  'visits',private.gym_strip_list(p->'visits',array['reason','actor_id']),
  'receipts',coalesce((select jsonb_agg(case when jsonb_typeof(e->'snapshot')='object' then jsonb_set(e,'{snapshot}',(e->'snapshot')-'reason'-'note') else e end order by o) from jsonb_array_elements(coalesce(p->'receipts','[]'::jsonb)) with ordinality t(e,o)),'[]'::jsonb))
$$;
revoke all on function private.gym_strip_staff_text(jsonb) from public,anon,authenticated;

-- 3. Freezes were read inline by the invoker wrapper `gym_account_v1`, under the caller's own row access. They now come from a definer
-- view that gives staff the full row and a member the row without its reasons or staff keys.
create function private.gym_freezes_view(p_gym uuid,p_member uuid,p_as_member boolean default false) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(case when private.gym_role(p_gym) is not null and not p_as_member then to_jsonb(f) else to_jsonb(f)-'reason'-'decision_reason'-'actor_id'-'decided_by' end order by f.starts_on,f.id),'[]'::jsonb)
 from public.gym_freezes f where f.gym_id=p_gym and f.member_id=p_member and private.gym_record_access(p_gym,p_member)
$$;
revoke all on function private.gym_freezes_view(uuid,uuid,boolean) from public,anon;
grant execute on function private.gym_freezes_view(uuid,uuid,boolean) to authenticated;

-- 4. gym_account: for a caller with no staff role the staff text is removed at the source, so every route that calls it is safe.
create or replace function private.gym_account(p_gym uuid,p_member uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;staff boolean;pending boolean;credit bigint;
begin
 if not private.gym_record_access(p_gym,p_member) then raise exception 'Gym record not found' using errcode='PT404'; end if;
 staff:=private.gym_role(p_gym) is not null;
 select jsonb_build_object('member',case when staff then to_jsonb(m) else to_jsonb(m)-'notes'-'tags'-'external_id' end,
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
 else
  result:=private.gym_strip_staff_text(result);
 end if;
 return result;
end $$;

-- 5. The older account read: freezes through the definer view, and the payment note strip of the first migration now lives in gym_account.
create or replace function public.gym_account_v1(p_gym uuid,p_member uuid) returns jsonb language sql set search_path='' as $$
 select private.gym_account(p_gym,p_member)||jsonb_build_object('freezes',private.gym_freezes_view(p_gym,p_member))
$$;

-- 6. The card: the same account for the member's own record, always with the member-side strips (also for a person who is staff and the
-- linked member), and now with the member's freezes (dates and status, no reason), since the table is no longer theirs to read.
create or replace function private.my_gym_card(p_gym uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid();mid uuid;card jsonb;g public.gyms;linkedAt timestamptz;noticeV text;
begin
 if not private.member_active() then raise exception 'Active account required' using errcode='42501'; end if;
 select m.id into mid from public.gym_members m join public.gyms x on x.id=m.gym_id where m.gym_id=p_gym and m.linked_user_id=uid and x.closed_at is null;
 if mid is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 select * into g from public.gyms where id=p_gym;
 select e.created_at,e.notice_version into linkedAt,noticeV from private.gym_link_events e where e.gym_id=p_gym and e.member_id=mid and e.actor_id=uid and e.kind='invite_claimed' order by e.created_at desc limit 1;
 card:=private.gym_strip_staff_text(private.gym_account(p_gym,mid));
 card:=jsonb_set(card,'{member}',(card->'member')-'notes'-'tags'-'external_id');
 return (card-'requests'-'creditLabel')||jsonb_build_object('freezes',private.gym_freezes_view(p_gym,mid,true),
  'gym',jsonb_build_object('id',g.id,'name',g.name,'code',g.code,'timezone',g.timezone),
  'permissions',jsonb_build_object('operationalLinkSince',linkedAt,'noticeVersion',noticeV,'utilityMessages',private.gym_utility_allowed(p_gym,mid)));
end $$;
