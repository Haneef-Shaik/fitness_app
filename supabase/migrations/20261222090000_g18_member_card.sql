-- G18.api part 1 (H1, architecture 003 section 6, PRD 12.2 and 16.1): a linked member never reads the staff-only notes, tags or
-- external ID of their own register row. The linked-member branch of `register_read` is removed, so a direct table read (and any
-- PostgREST embed of gym_members) answers nothing to a member. A member reads their own card through `my_gym_card_v1`, which has
-- no such field. `gym_read` and `gym_plans` used the same inline subquery on gym_members (it runs under the caller's RLS), so they
-- move to a definer helper in the same migration and a linked member keeps their gym row and plans.

-- 1. A caller's live link to one gym, without a table read of their own: the definer reads the register row.
create function private.gym_linked_member(p_gym uuid) returns boolean language sql stable security definer set search_path='' as $$
 select private.member_active() and exists(select 1 from public.gym_members m where m.gym_id=p_gym and m.linked_user_id=auth.uid())
$$;
revoke all on function private.gym_linked_member(uuid) from public,anon;
grant execute on function private.gym_linked_member(uuid) to authenticated;

drop policy gym_read on public.gyms;
create policy gym_read on public.gyms for select to authenticated using (
 private.gym_role(id) is not null or private.gym_linked_member(id));
drop policy plans_read on public.gym_plans;
create policy plans_read on public.gym_plans for select to authenticated using (
 private.gym_role(gym_id) is not null or private.gym_linked_member(gym_id));
-- H1: staff read the register; the person it describes does not read their own row, because the row holds staff-only text.
drop policy register_read on public.gym_members;
create policy register_read on public.gym_members for select to authenticated using (private.gym_role(gym_id) is not null);

-- 2. The member's own card. `gym_account` already drops notes, tags and the external ID for a caller who holds no staff role; a person
-- who is both staff and a linked member must get the same card here, so the strip is repeated and the staff-only parts are removed.
-- Staff-written free text on payments (their note) is staff-internal too, and so are the register's requests and credit label.
create function private.my_gym_card(p_gym uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid();mid uuid;card jsonb;g public.gyms;
begin
 if not private.member_active() then raise exception 'Active account required' using errcode='42501'; end if;
 select m.id into mid from public.gym_members m join public.gyms x on x.id=m.gym_id where m.gym_id=p_gym and m.linked_user_id=uid and x.closed_at is null;
 if mid is null then raise exception 'Gym record not found' using errcode='PT404'; end if;
 select * into g from public.gyms where id=p_gym;
 card:=private.gym_account(p_gym,mid);
 card:=jsonb_set(card,'{member}',(card->'member')-'notes'-'tags'-'external_id');
 card:=jsonb_set(card,'{payments}',coalesce((select jsonb_agg(e-'note' order by o) from jsonb_array_elements(card->'payments') with ordinality t(e,o)),'[]'::jsonb));
 return (card-'requests'-'creditLabel')||jsonb_build_object('gym',jsonb_build_object('id',g.id,'name',g.name,'code',g.code,'timezone',g.timezone));
end $$;
revoke all on function private.my_gym_card(uuid) from public,anon;
grant execute on function private.my_gym_card(uuid) to authenticated;
create function public.my_gym_card_v1(p_gym uuid) returns jsonb language sql security invoker set search_path='' as $$select private.my_gym_card(p_gym)$$;
revoke all on function public.my_gym_card_v1(uuid) from public,anon;
grant execute on function public.my_gym_card_v1(uuid) to authenticated;

-- 3. The older account read a linked member can still call. It already drops notes, tags and the external ID for a caller with no
-- staff role; the staff-typed note on a payment is staff-internal too, so it is dropped for that caller as well. Staff see it unchanged.
create or replace function public.gym_account_v1(p_gym uuid,p_member uuid) returns jsonb language sql set search_path='' as $$
 with account as (select private.gym_account(p_gym,p_member)||jsonb_build_object('freezes',(select coalesce(jsonb_agg(to_jsonb(f) order by starts_on,id),'[]') from public.gym_freezes f where gym_id=p_gym and member_id=p_member)) as a)
 select case when private.gym_role(p_gym) is not null then a
  else jsonb_set(a,'{payments}',coalesce((select jsonb_agg(e-'note' order by o) from jsonb_array_elements(a->'payments') with ordinality t(e,o)),'[]'::jsonb)) end
 from account
$$;
