import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { G18_API_URL, G18_PROJECT_ID } from './replay-g18.mjs';
import { mutate } from './mutate-gym.mjs';
import { invokedDirectly, localDatabase, psqlFailure, REPO_ROOT } from './local-stack.mjs';

// Guard mutation checks for G18.api. Each check breaks one guard on the disposable G18 replay (never the shared stack), runs the suite that must
// notice, expects at least one named `not ok` line, and puts the guard back. A function is compared byte for byte before and after; after
// each mutation a fingerprint of every G18 function (text and grants), policy, trigger, constraint and private-table grant must equal the
// one taken before the first mutation, so a restore that drifted fails the run.
//   node scripts/backend/mutate-g18.mjs <replay directory> [mutation name ...]

const fn = (name, suite, signature, from, to, why) => ({
  name,
  why,
  suite,
  kind: 'function',
  signature,
  from,
  to,
});
const ddl = (name, suite, apply, restore, why) => ({
  name,
  why,
  suite,
  kind: 'ddl',
  apply,
  restore,
});

// A mutation may name the check that must be the one to fail: it is MISSED unless a failing check name contains this text.
const expecting = (expect, mutation) => ({ ...mutation, expect });

const CLAIM = 'private.gym_invite_claim(text,text)';
const GUARD = 'private.message_purpose_guard(text,text,text)';
const CLAIMER = 'private.message_claim(text,integer)';
const REPORT = 'private.message_report(uuid,uuid,jsonb)';
const RECONCILE = 'private.message_reconcile(uuid,jsonb,integer)';
const STATUS = 'private.message_status_event(text,text,uuid,text,timestamptz)';
const ENQUEUE = 'private.message_enqueue(uuid,uuid,text,text,jsonb,text)';
const SEND = 'private.gym_invite_command(jsonb)';
const CARD = 'private.my_gym_card(uuid)';
const STRIP_TEXT = 'private.gym_strip_staff_text(jsonb)';
const E_STAFF_MEMBER = 'a person who is staff and also the linked member';
const E_KEYS = 'exactly the decided keys';
const E_LEDGER = 'staff-typed text in the ledger tables';
const LEDGER_POLICY = (table) =>
  `create policy gym_record_read on public.${table} for select to authenticated using (private.gym_role(gym_id) is not null)`;
const REGISTER_READ_ORIGINAL =
  'create policy register_read on public.gym_members for select to authenticated using (private.gym_role(gym_id) is not null)';

export const MUTATIONS = [
  // ---- H1: a linked member never reads staff-only notes, tags or the external ID of their own record ----
  ddl(
    'h1-register-read-member-branch-restored',
    'link',
    `drop policy register_read on public.gym_members; create policy register_read on public.gym_members for select to authenticated using (private.gym_role(gym_id) is not null or (linked_user_id=(select auth.uid()) and (select private.member_active())))`,
    `drop policy register_read on public.gym_members; ${REGISTER_READ_ORIGINAL}`,
    "a direct table read of the member's own register row must answer nothing",
  ),
  ddl(
    'h1-register-read-own-row-policy-added',
    'link',
    'create policy member_own_row on public.gym_members for select to authenticated using (linked_user_id=auth.uid())',
    'drop policy member_own_row on public.gym_members',
    'a second permissive policy on the register is the same leak and must be noticed',
  ),
  fn(
    'h1-card-keeps-staff-fields',
    'link',
    CARD,
    "-'notes'-'tags'-'external_id'",
    '',
    'the card drops notes, tags and the external ID',
  ),
  fn(
    'h1-card-keeps-requests',
    'link',
    CARD,
    "(card-'requests'-'creditLabel')",
    'card',
    'the card drops staff requests and the credit label',
  ),
  // ---- H1 attempt 2: staff-typed ledger text is closed to a member's direct read and stripped from every member route ----
  ...[
    'gym_memberships',
    'gym_freezes',
    'gym_charges',
    'gym_charge_adjustments',
    'gym_payments',
    'gym_principal_events',
    'gym_allocations',
    'gym_receipts',
    'gym_visits',
  ].map((table) =>
    expecting(
      E_LEDGER,
      ddl(
        `h1-ledger-read-member-branch-restored-${table.replace('gym_', '')}`,
        'link',
        `drop policy gym_record_read on public.${table}; create policy gym_record_read on public.${table} for select to authenticated using (private.gym_role(gym_id) is not null or private.gym_record_access(gym_id,member_id))`,
        `drop policy gym_record_read on public.${table}; ${LEDGER_POLICY(table)}`,
        `a member direct read of ${table} must answer nothing: staff-typed text lives there`,
      ),
    ),
  ),
  expecting(
    E_LEDGER,
    ddl(
      'h1-ledger-second-policy-added-payments',
      'link',
      'create policy tmp_member_pay on public.gym_payments for select to authenticated using (private.gym_record_access(gym_id,member_id))',
      'drop policy tmp_member_pay on public.gym_payments',
      'a second permissive policy on the payments is the same leak and must be noticed',
    ),
  ),
  ...[
    [
      'payment-note',
      "'payments',private.gym_strip_list(p->'payments',array['note','actor_id'])",
      "'payments',private.gym_strip_list(p->'payments',array['actor_id'])",
    ],
    [
      'adjustment-reason',
      "'adjustments',private.gym_strip_list(p->'adjustments',array['reason','actor_id'])",
      "'adjustments',private.gym_strip_list(p->'adjustments',array['actor_id'])",
    ],
    [
      'principal-reason',
      "'principal',private.gym_strip_list(p->'principal',array['reason','actor_id'])",
      "'principal',private.gym_strip_list(p->'principal',array['actor_id'])",
    ],
    ['cancel-reason', "array['cancel_reason','actor_id']", "array['actor_id']"],
    [
      'visit-reason',
      "'visits',private.gym_strip_list(p->'visits',array['reason','actor_id'])",
      "'visits',private.gym_strip_list(p->'visits',array['actor_id'])",
    ],
    ['receipt-snapshot-text', "(e->'snapshot')-'reason'-'note'", "(e->'snapshot')"],
  ].map(([what, from, to]) =>
    expecting(
      E_LEDGER,
      fn(
        `h1-strip-keeps-${what}`,
        'link',
        STRIP_TEXT,
        from,
        to,
        `a member route keeps the staff-typed ${what}`,
      ),
    ),
  ),
  expecting(
    E_LEDGER,
    fn(
      'h1-strip-list-removes-nothing',
      'link',
      'private.gym_strip_list(jsonb,text[])',
      'e-p_keys order by o',
      'e order by o',
      'the list stripper removes no key',
    ),
  ),
  expecting(
    E_LEDGER,
    fn(
      'h1-account-read-skips-strip-for-member',
      'link',
      'private.gym_account(uuid,uuid)',
      'result:=private.gym_strip_staff_text(result);',
      'null;',
      'the account read a linked member can still call strips nothing',
    ),
  ),
  expecting(
    E_STAFF_MEMBER,
    fn(
      'h1-card-skips-strip',
      'link',
      CARD,
      'card:=private.gym_strip_staff_text(private.gym_account(p_gym,mid));',
      'card:=private.gym_account(p_gym,mid);',
      'the card carries the staff-typed ledger text',
    ),
  ),
  expecting(
    E_LEDGER,
    fn(
      'h1-freezes-view-shows-reasons-to-member',
      'link',
      'private.gym_freezes_view(uuid,uuid,boolean)',
      'case when private.gym_role(p_gym) is not null and not p_as_member then',
      'case when true then',
      'a member sees the freeze reason and the decision reason',
    ),
  ),
  expecting(
    E_LEDGER,
    fn(
      'h1-card-drops-freezes',
      'link',
      CARD,
      "'freezes',private.gym_freezes_view(p_gym,mid,true),",
      '',
      'the card no longer carries the member own freezes',
    ),
  ),
  expecting(
    E_KEYS,
    fn(
      'h1-strip-keeps-allocation-actor',
      'link',
      STRIP_TEXT,
      "'allocations',private.gym_strip_list(p->'allocations',array['actor_id'])",
      "'allocations',private.gym_strip_list(p->'allocations',array[]::text[])",
      'a member route shows which staff member recorded an allocation (a key nobody decided)',
    ),
  ),
  expecting(
    E_KEYS,
    fn(
      'h1-strip-keeps-charge-actor',
      'link',
      STRIP_TEXT,
      "'charges',private.gym_strip_list(p->'charges',array['actor_id'])",
      "'charges',private.gym_strip_list(p->'charges',array[]::text[])",
      'a member route shows which staff member raised a charge',
    ),
  ),
  expecting(
    E_STAFF_MEMBER,
    fn(
      'h1-card-freezes-as-staff',
      'link',
      CARD,
      "'freezes',private.gym_freezes_view(p_gym,mid,true),",
      "'freezes',private.gym_freezes_view(p_gym,mid,false),",
      'a person who is staff and also the linked member sees the freeze reasons on their member card',
    ),
  ),
  expecting(
    E_LEDGER,
    fn(
      'h1-strip-keeps-receipt-reason',
      'link',
      STRIP_TEXT,
      "(e->'snapshot')-'reason'-'note'",
      "(e->'snapshot')-'note'",
      'a member route keeps the staff-typed reason in a refund receipt',
    ),
  ),
  expecting(
    E_LEDGER,
    fn(
      'h1-strip-keeps-receipt-note',
      'link',
      STRIP_TEXT,
      "(e->'snapshot')-'reason'-'note'",
      "(e->'snapshot')-'reason'",
      'a member route keeps a note in a receipt snapshot',
    ),
  ),
  expecting(
    'an empty ledger',
    fn(
      'h1-freezes-view-null-when-empty',
      'link',
      'private.gym_freezes_view(uuid,uuid,boolean)',
      "order by f.starts_on,f.id),'[]'::jsonb)",
      'order by f.starts_on,f.id),null::jsonb)',
      'a member with no freezes gets null, not an empty list',
    ),
  ),
  fn(
    'h1-account-read-keeps-staff-fields-for-member',
    'link',
    'private.gym_account(uuid,uuid)',
    "else to_jsonb(m)-'notes'-'tags'-'external_id' end",
    'else to_jsonb(m) end',
    'the account read that a member can still call strips the staff-only fields',
  ),
  // ---- AC07 and AC23: who may claim ----
  fn(
    'claim-not-adult-accepted',
    'link',
    CLAIM,
    "then why:='not_adult';",
    'then null;',
    'a non-adult must be refused',
  ),
  fn(
    'claim-adult-boundary-moved',
    'link',
    CLAIM,
    "interval '18 years'",
    "interval '17 years'",
    'a member who turns 18 tomorrow is refused',
  ),
  fn(
    'claim-unverified-phone-accepted',
    'link',
    CLAIM,
    "then why:='phone_unverified';",
    'then null;',
    'a phone that is not confirmed cannot claim',
  ),
  fn(
    'claim-account-phone-not-compared',
    'link',
    CLAIM,
    "or mem.phone is distinct from '+'||regexp_replace(usr.phone,'[^0-9]','','g')",
    'or false',
    'the verified phone must be the register phone (a wrong phone cannot claim)',
  ),
  fn(
    'claim-invite-phone-not-compared',
    'link',
    CLAIM,
    'mem.phone is distinct from inv.recipient_phone or',
    'false or',
    'a changed register phone voids the old invite',
  ),
  fn(
    'claim-expired-accepted',
    'link',
    CLAIM,
    'elsif inv.expires_at<=now() then',
    'elsif false then',
    'an expired token must be refused',
  ),
  fn(
    'claim-revoked-or-failed-token-accepted',
    'link',
    CLAIM,
    "elsif inv.status not in ('queued','sent','delivered') then",
    'elsif false then',
    'a revoked token is dead',
  ),
  fn(
    'claim-used-code-by-other-account-links',
    'link',
    CLAIM,
    "else why:=case when inv.claimed_by=uid then 'invalid' else 'contact_gym' end; end if;",
    'else linked:=true; end if;',
    'another account holding a used code is told to contact the gym, never linked',
  ),
  fn(
    'claim-same-account-replay-refused',
    'link',
    CLAIM,
    'if inv.claimed_by=uid and mem.linked_user_id=uid then linked:=true;',
    'if false then linked:=true;',
    'the same account sending the same code again is answered idempotently',
  ),
  fn(
    'claim-row-linked-elsewhere-accepted',
    'link',
    CLAIM,
    "mem.linked_user_id is not null and mem.linked_user_id<>uid then why:='contact_gym';",
    "false then why:='contact_gym';",
    'a row linked to another account cannot be claimed',
  ),
  fn(
    'claim-duplicate-identity-accepted',
    'link',
    CLAIM,
    "x.linked_user_id=uid and x.id<>mem.id) then why:='duplicate_identity'",
    "x.linked_user_id=uid and x.id<>mem.id and false) then why:='duplicate_identity'",
    'an account linked in a gym cannot claim a second row there',
  ),
  fn(
    'claim-offboarded-gym-accepted',
    'link',
    CLAIM,
    'g.closed_at is not null or g.offboarded_at is not null or mem.id is null',
    'g.closed_at is not null or mem.id is null',
    'an offboarded gym answers invalid',
  ),
  fn(
    'claim-archived-member-accepted',
    'link',
    CLAIM,
    "or mem.archived then why:='invalid';",
    "then why:='invalid';",
    'an archived register row cannot be claimed',
  ),
  fn(
    'claim-notice-not-required',
    'link',
    CLAIM,
    'if length(notice) not between 1 and 40 then',
    'if false then',
    'a claim without the notice version is refused',
  ),
  fn(
    'claim-audit-names-the-account',
    'link',
    CLAIM,
    "'00000000-0000-4000-8000-00000000a001',inv.id,'invite.claimed'",
    "uid,inv.id,'invite.claimed'",
    "the owner's audit shows that a link happened, not which account made it",
  ),
  fn(
    'claim-refusal-not-counted',
    'link',
    CLAIM,
    "insert into private.gym_link_events(gym_id,member_id,invite_id,actor_id,kind,reason) values(inv.gym_id,inv.member_id,inv.id,uid,'claim_rejected',why);",
    'null;',
    'a refusal is counted against the account (rate limit, staff phone-problem flag)',
  ),
  fn(
    'claim-rate-limit-removed',
    'link',
    'private.gym_claim_gate(uuid)',
    "e.created_at>now()-interval '15 minutes')>=10",
    "e.created_at>now()-interval '15 minutes')>=1000000",
    'the eleventh wrong try in fifteen minutes answers 429',
  ),
  fn(
    'claim-gate-allows-inactive-account',
    'link',
    'private.gym_claim_gate(uuid)',
    'if p_uid is null or not private.member_active() then',
    'if p_uid is null then',
    'claims need an active account',
  ),
  fn(
    'unlink-any-member',
    'link',
    'private.gym_unlink(uuid)',
    'where gym_id=p_gym and linked_user_id=uid returning',
    'where gym_id=p_gym returning',
    'an account unlinks only its own record',
  ),
  fn(
    'utility-set-any-member',
    'link',
    'private.gym_utility_set(uuid,boolean)',
    'where m.gym_id=p_gym and m.linked_user_id=uid and x.closed_at is null',
    'where m.gym_id=p_gym and x.closed_at is null',
    'an account changes only its own message choice',
  ),
  // ---- staff side of the invite ----
  fn(
    'invite-send-ignores-revision',
    'link',
    SEND,
    "if (body->>'expectedRevision')::integer<>mem.revision then",
    'if false then',
    'a stale register revision is a 409',
  ),
  fn(
    'invite-send-ignores-preview-hash',
    'link',
    SEND,
    "if body->>'previewHash' is distinct from private.gym_invite_hash(gid,mid) then",
    'if false then',
    'a stale preview is a 409',
  ),
  fn(
    'invite-send-ignores-cooldown',
    'link',
    SEND,
    "if live.expires_at>now() and live.status<>'failed' and live.created_at>now()-interval '24 hours' then raise",
    'if false then raise',
    'a second invite inside 24 hours is refused',
  ),
  fn(
    'invite-send-ignores-no-phone',
    'link',
    SEND,
    'if mem.phone is null then raise',
    'if false then raise',
    'a member with no number cannot be invited',
  ),
  fn(
    'invite-send-ignores-already-linked',
    'link',
    SEND,
    'if mem.linked_user_id is not null then raise',
    'if false then raise',
    'a linked member cannot be invited again',
  ),
  fn(
    'invite-send-ignores-archived',
    'link',
    SEND,
    'if mem.archived then raise',
    'if false then raise',
    'an archived member cannot be invited',
  ),
  fn(
    'invite-send-open-to-any-role',
    'link',
    SEND,
    "if scope not in ('owner','manager','front_desk') then",
    'if false then',
    'a linked member is not staff',
  ),
  fn(
    'invite-send-resend-keeps-old-token',
    'link',
    SEND,
    "update private.gym_invites set status=case when expires_at<=now() then 'expired' else 'revoked' end,",
    'update private.gym_invites set status=status,',
    'a resend revokes the first token',
  ),
  fn(
    'invite-revoke-claimed-allowed',
    'link',
    SEND,
    "if live.status='claimed' then raise",
    'if false then raise',
    'a claimed invitation cannot be revoked',
  ),
  fn(
    'invite-send-health-words-accepted',
    'link',
    SEND,
    'perform private.assert_no_health_scope(body);',
    'null;',
    'a health-shaped key in an invite command is refused',
  ),
  fn(
    'invite-command-id-reuse-accepted',
    'link',
    SEND,
    'if previous.gym_id<>gid or previous.actor_id<>uid or previous.input_hash<>fingerprint then raise',
    'if false then raise',
    'a command id reused for another command is refused',
  ),
  fn(
    'invite-preview-open-to-any-role',
    'link',
    'private.gym_invite_preview(uuid,uuid)',
    "if scope not in ('owner','manager','front_desk') then raise",
    'if false then raise',
    'only staff preview an invitation',
  ),
  fn(
    'invite-list-open-to-any-role',
    'link',
    'private.gym_invites_list(uuid,uuid)',
    "if scope not in ('owner','manager','front_desk') then raise",
    'if false then raise',
    'only staff list invitations',
  ),
  fn(
    'invite-lookup-leaks-member',
    'link',
    'private.gym_invite_lookup(text)',
    "'gymName',g.name,'expiresAt',inv.expires_at)",
    "'gymName',g.name,'expiresAt',inv.expires_at,'memberId',inv.member_id)",
    'a looked-up code shows the gym name and the end time only',
  ),
  fn(
    'invite-token-stored-plain',
    'link',
    'private.gym_token_hash(text)',
    "select encode(sha256(convert_to(private.gym_token_form(p_token),'UTF8')),'hex')",
    'select private.gym_token_form(p_token)',
    'a token is stored only as a hash',
  ),
  fn(
    'invite-offboard-keeps-live-invites',
    'link',
    'private.gym_invite_offboard()',
    "update private.gym_invites set status='revoked'",
    'update private.gym_invites set status=status',
    'an offboarded gym keeps no live invitation',
  ),
  fn(
    'invite-follows-message-downgrades-delivered',
    'messages',
    'private.gym_invite_sync()',
    "((new.status='delivered' and status<>'delivered')",
    "((new.status='delivered')",
    'an invite follows its message and never goes backwards',
  ),
  // ---- messaging purpose guard: fails closed ----
  fn(
    'guard-gym-number-rule-removed',
    'messages',
    GUARD,
    "if (purpose_class='marketing' or p_class='marketing') and p_source='gym_supplied' then",
    'if false then',
    'no marketing to a number a gym supplied (its own hint)',
  ),
  fn(
    'guard-marketing-unavailable-removed',
    'messages',
    GUARD,
    "if purpose_class='marketing' or p_class='marketing' then",
    'if false then',
    'marketing is not sent without a recorded opt-in',
  ),
  fn(
    'guard-ignores-template-class',
    'messages',
    GUARD,
    "(purpose_class='marketing' or p_class='marketing') and p_source='gym_supplied'",
    "purpose_class='marketing' and p_source='gym_supplied'",
    'a marketing template under a utility purpose is still marketing',
  ),
  fn(
    'guard-unknown-values-fail-open',
    'messages',
    GUARD,
    "if purpose_class is null or p_class is null or p_class not in ('utility','marketing') or p_source is null or p_source not in ('gym_supplied','member_verified','member_marketing_opt_in') then",
    'if false then',
    'an unknown or missing value is refused',
  ),
  fn(
    'guard-missing-source-accepted',
    'messages',
    GUARD,
    "or p_source is null or p_source not in ('gym_supplied','member_verified','member_marketing_opt_in')",
    '',
    'a missing or invented source of the number is refused',
  ),
  fn(
    'guard-unknown-purpose-accepted',
    'messages',
    GUARD,
    'if purpose_class is null or p_class is null',
    'if p_class is null',
    'an unknown purpose is refused',
  ),
  fn(
    'enqueue-purpose-guard-skipped',
    'messages',
    ENQUEUE,
    "perform private.message_purpose_guard(p_purpose,'utility','gym_supplied');",
    'null;',
    'the purpose is checked before any lookup',
  ),
  fn(
    'enqueue-template-guard-skipped',
    'messages',
    ENQUEUE,
    'perform private.message_purpose_guard(p_purpose,t.class,src);',
    'null;',
    'the purpose is checked again with the template class',
  ),
  fn(
    'enqueue-source-always-verified',
    'messages',
    ENQUEUE,
    "then 'member_verified' else 'gym_supplied' end;",
    "then 'member_verified' else 'member_verified' end;",
    'a gym-supplied number is recorded as gym-supplied',
  ),
  fn(
    'enqueue-health-variables-accepted',
    'messages',
    'private.message_render(text,text[],jsonb)',
    'perform private.assert_no_health_scope(p_variables);',
    'null;',
    'a health-shaped variable name is refused',
  ),
  fn(
    'enqueue-undeclared-variable-accepted',
    'messages',
    'private.message_render(text,text[],jsonb)',
    'if not (k=any(p_declared)) or',
    'if false or',
    'only declared variables',
  ),
  fn(
    'enqueue-long-variable-accepted',
    'messages',
    'private.message_render(text,text[],jsonb)',
    "or length(v#>>'{}') not between 1 and 200",
    '',
    'a variable is 1 to 200 characters',
  ),
  fn(
    'enqueue-opt-out-ignored',
    'messages',
    ENQUEUE,
    "elsif p_purpose<>'invite' and mem.linked_user_id is not null and not private.gym_utility_allowed(p_gym,p_member) then",
    'elsif false then',
    'an opted-out linked member gets no receipt or renewal',
  ),
  fn(
    'enqueue-offboarded-accepted',
    'messages',
    ENQUEUE,
    'if exists(select 1 from public.gyms g where g.id=p_gym and (g.offboarded_at is not null or g.closed_at is not null)) then raise',
    'if false then raise',
    'an offboarded gym queues no message',
  ),
  fn(
    'enqueue-key-reuse-accepted',
    'messages',
    ENQUEUE,
    'if d.gym_id<>p_gym or d.member_id is distinct from p_member or d.purpose<>p_purpose then raise',
    'if false then raise',
    'a logical key belongs to one message',
  ),
  fn(
    'claim-time-guard-skipped',
    'messages',
    CLAIMER,
    'perform private.message_purpose_guard(d.purpose,t.class,d.recipient_source);',
    'null;',
    'the guard runs again when the worker claims',
  ),
  fn(
    'claim-time-offboard-skipped',
    'messages',
    CLAIMER,
    'if exists(select 1 from public.gyms g where g.id=d.gym_id and (g.offboarded_at is not null or g.closed_at is not null)) then',
    'if false then',
    "an offboarded gym's queued message is cancelled at dispatch",
  ),
  fn(
    'claim-time-opt-out-skipped',
    'messages',
    CLAIMER,
    "if d.purpose<>'invite' and d.member_id is not null and not private.gym_utility_allowed(d.gym_id,d.member_id) then",
    'if false then',
    'an opt-out made after queueing is honoured at dispatch',
  ),
  // ---- messaging: ambiguous provider results reconcile; no blind resend ----
  fn(
    'claim-takes-held-messages',
    'messages',
    CLAIMER,
    "where status='queued' and run_after<=now() order by",
    "where status in ('queued','held') and run_after<=now() order by",
    'a held message is never claimed or resent',
  ),
  fn(
    'claim-key-regenerated-on-retry',
    'messages',
    CLAIMER,
    'dispatch_id=coalesce(dispatch_id,gen_random_uuid())',
    'dispatch_id=gen_random_uuid()',
    'a retry keeps the provider idempotency key',
  ),
  fn(
    'claim-lost-worker-requeues',
    'messages',
    CLAIMER,
    "set status='held',reason='WORKER_LOST',held_at=now()",
    "set status='queued',reason='WORKER_LOST',run_after=now()",
    'a dispatch whose worker never reported is held, not resent',
  ),
  fn(
    'claim-lost-worker-window-zero',
    'messages',
    CLAIMER,
    "dispatched_at<=now()-interval '5 minutes'",
    'dispatched_at<=now()',
    'a slow worker is not raced',
  ),
  fn(
    'report-ambiguous-requeues',
    'messages',
    REPORT,
    "set status='held',reason='AMBIGUOUS_PROVIDER_RESULT',held_at=now()",
    "set status='queued',reason='AMBIGUOUS_PROVIDER_RESULT',run_after=now()",
    'an ambiguous provider answer is held for reconciliation',
  ),
  fn(
    'report-retries-unbounded',
    'messages',
    REPORT,
    'if d.attempts>=d.max_attempts then',
    'if false then',
    'at most three attempts, then RETRIES_EXHAUSTED',
  ),
  fn(
    'report-no-backoff',
    'messages',
    REPORT,
    'case d.attempts when 1 then 60 when 2 then 300 else 1800 end',
    'case d.attempts when 1 then 0 when 2 then 0 else 0 end',
    'retries wait 1, 5 and 30 minutes',
  ),
  fn(
    'report-key-mismatch-accepted',
    'messages',
    REPORT,
    'if d.dispatch_id is distinct from p_dispatch then raise',
    'if false then raise',
    'a report names its dispatch key',
  ),
  fn(
    'report-settled-message-overwritten',
    'messages',
    REPORT,
    "if d.status not in ('dispatching','held') then return private.message_view(d); end if;",
    'null;',
    'a replayed report changes nothing',
  ),
  fn(
    'report-invite-body-kept',
    'messages',
    REPORT,
    "sent_at=now(),body=case when purpose='invite' then '[removed after dispatch]' else body end where id=d.id returning * into d;\n elsif o='rejected'",
    "sent_at=now() where id=d.id returning * into d;\n elsif o='rejected'",
    'an invite code is not kept after dispatch',
  ),
  fn(
    'reconcile-found-resent',
    'messages',
    RECONCILE,
    "if (p_lookup->>'found')::boolean then",
    'if false then',
    'a provider that has the message settles it as sent, with no second send',
  ),
  fn(
    'reconcile-requeues-before-min-age',
    'messages',
    RECONCILE,
    'elsif d.held_at<=now()-make_interval(secs=>p_min_age_seconds) then',
    'elsif true then',
    'a not-found answer waits for the minimum age',
  ),
  fn(
    'reconcile-settled-reprocessed',
    'messages',
    RECONCILE,
    "if d.status<>'held' then return private.message_view(d); end if;",
    'null;',
    'only a held message is reconciled',
  ),
  fn(
    'status-event-duplicates-applied',
    'messages',
    STATUS,
    "if fresh=0 then return jsonb_build_object('duplicate',true,'applied',false); end if;",
    'null;',
    'a repeated event (provider, event id) does nothing',
  ),
  fn(
    'status-event-delivered-downgraded',
    'messages',
    STATUS,
    "and (nxt>cur or (p_status='failed' and d.status in ('sent','held','dispatching'))) then",
    'then',
    'delivered is never downgraded',
  ),
  fn(
    'status-event-other-provider-accepted',
    'messages',
    STATUS,
    "if p_provider is distinct from 'test' or",
    'if',
    'only the test provider is accepted',
  ),
  fn(
    'status-event-invalid-status-accepted',
    'messages',
    STATUS,
    "or p_status is null or p_status not in ('sent','delivered','failed')",
    '',
    'an unknown status is refused',
  ),
  fn(
    'message-view-shows-full-number',
    'messages',
    'private.message_view(private.message_dispatches)',
    "'+'||repeat('*',greatest(length(d.recipient)-5,0))||right(d.recipient,4)",
    'd.recipient',
    'the owner sees a masked number',
  ),
  fn(
    'messages-list-open-to-front-desk',
    'messages',
    'private.gym_messages(uuid,integer)',
    "if scope not in ('owner','manager') then raise",
    'if false then raise',
    'owner and manager only',
  ),
  // ---- review round: limits, boundaries and the worker bound ----
  fn(
    'gate-counts-only-unknown-tokens',
    'link',
    'private.gym_claim_gate(uuid)',
    "e.kind in ('claim_rejected','token_unknown')",
    "e.kind in ('token_unknown')",
    'refusals of a real code count toward the limit',
  ),
  fn(
    'gate-window-is-hours',
    'link',
    'private.gym_claim_gate(uuid)',
    "e.created_at>now()-interval '15 minutes'",
    "e.created_at>now()-interval '15 hours'",
    'the window is fifteen minutes',
  ),
  fn(
    'gate-not-per-account',
    'link',
    'private.gym_claim_gate(uuid)',
    'e.actor_id=p_uid and ',
    '',
    'the limit is counted per account',
  ),
  fn(
    'claim-adult-line-inclusive',
    'link',
    CLAIM,
    'prof.date_of_birth>(now() at time zone',
    'prof.date_of_birth>=(now() at time zone',
    'born 18 years ago today is an adult',
  ),
  fn(
    'claim-token-length-unbounded',
    'link',
    CLAIM,
    "length(coalesce(p_token,''))<=64 and token_hash=h",
    'token_hash=h',
    'a padded code is invalid, never normalised into a real one',
  ),
  fn(
    'lookup-token-length-unbounded',
    'link',
    'private.gym_invite_lookup(text)',
    "length(coalesce(p_token,''))<=64 and token_hash=",
    'token_hash=',
    'a padded code is invalid at lookup too',
  ),
  fn(
    'invite-send-revision-cast-unchecked',
    'link',
    SEND,
    "body->>'expectedRevision' !~ '^[0-9]{1,9}$'",
    'false',
    'a non-numeric revision is a 422',
  ),
  fn(
    'unlink-bumps-revision',
    'link',
    'private.gym_unlink(uuid)',
    'set linked_user_id=null where gym_id=p_gym',
    'set linked_user_id=null,revision=revision+1 where gym_id=p_gym',
    'a member can withdraw the link from an offboarded gym',
  ),
  fn(
    'claim-ignores-attempt-bound',
    'messages',
    CLAIMER,
    'if d.attempts>=d.max_attempts then',
    'if false then',
    'at most three attempts, also after an ambiguous requeue',
  ),
  fn(
    'report-unknown-outcome-accepted',
    'messages',
    REPORT,
    "o not in ('accepted','rejected','transient_error','unknown')",
    'false',
    'an unknown provider outcome is refused',
  ),
  fn(
    'reconcile-malformed-lookup-accepted',
    'messages',
    RECONCILE,
    "jsonb_typeof(p_lookup->'found')<>'boolean' or ",
    '',
    'a malformed lookup answer is refused',
  ),
  ddl(
    'invite-body-kept-after-final-state',
    'messages',
    'alter table private.message_dispatches disable trigger message_dispatches_scrub',
    'alter table private.message_dispatches enable trigger message_dispatches_scrub',
    'an invite message drops its code in every final state',
  ),
  // ---- box 3: a link exposes no personal health data to staff ----
  ddl(
    'staff-read-personal-rows',
    'link',
    'create policy tmp_g18_staff_read on public.body_entries for select to authenticated using (exists(select 1 from public.gym_roles r where r.user_id=auth.uid() and r.revoked_at is null))',
    'drop policy tmp_g18_staff_read on public.body_entries',
    "no staff role reads a linked member's body entries",
  ),
  fn(
    'claim-copies-a-profile-field-into-the-register',
    'link',
    CLAIM,
    'update public.gym_members set linked_user_id=uid,revision=revision+1 where id=mem.id and linked_user_id is null;',
    "update public.gym_members set linked_user_id=uid,revision=revision+1,notes=coalesce((select p.display_name from public.profiles p where p.id=uid),'') where id=mem.id and linked_user_id is null;",
    "a claim writes no personal field into the gym's records",
  ),
  fn(
    'invite-list-names-the-claimant',
    'link',
    'private.gym_invites_list(uuid,uuid)',
    "'revokedAt',i.revoked_at,",
    "'revokedAt',i.revoked_at,'claimedBy',i.claimed_by,",
    'the invite list names no claimant',
  ),
  // ---- grants and constraints ----
  ddl(
    'worker-claim-open-to-members',
    'link',
    'grant execute on function public.message_claim_v1(text,integer) to authenticated; grant execute on function private.message_claim(text,integer) to authenticated',
    'revoke execute on function public.message_claim_v1(text,integer) from authenticated; revoke execute on function private.message_claim(text,integer) from authenticated',
    'worker functions are service role only',
  ),
  ddl(
    'enqueue-open-to-members',
    'link',
    'grant execute on function public.message_enqueue_v1(uuid,uuid,text,text,jsonb,text) to authenticated; grant execute on function private.message_enqueue(uuid,uuid,text,text,jsonb,text) to authenticated',
    'revoke execute on function public.message_enqueue_v1(uuid,uuid,text,text,jsonb,text) from authenticated; revoke execute on function private.message_enqueue(uuid,uuid,text,text,jsonb,text) from authenticated',
    'a signed-in account cannot queue a message',
  ),
  ddl(
    'claim-open-to-anon',
    'link',
    'grant execute on function public.gym_invite_claim_v1(text,text) to anon; grant execute on function private.gym_invite_claim(text,text) to anon',
    'revoke execute on function public.gym_invite_claim_v1(text,text) from anon; revoke execute on function private.gym_invite_claim(text,text) from anon',
    'a claim needs a signed-in account',
  ),
  ddl(
    'link-tables-readable-by-members',
    'link',
    'grant select on private.gym_invites,private.gym_link_events,private.message_dispatches to authenticated',
    'revoke all on private.gym_invites,private.gym_link_events,private.message_dispatches from authenticated',
    'no private link or message table is readable by a signed-in role',
  ),
  ddl(
    'dispatch-accepts-any-provider',
    'messages',
    'alter table private.message_dispatches drop constraint message_dispatches_provider_check',
    "alter table private.message_dispatches add constraint message_dispatches_provider_check check(provider='test')",
    'the dispatch table accepts no provider but the test provider',
  ),
  ddl(
    'approved-templates-editable',
    'messages',
    'alter table private.message_templates disable trigger message_templates_guard',
    'alter table private.message_templates enable trigger message_templates_guard',
    'approved copy cannot be edited',
  ),
  ddl(
    'webhook-events-not-deduplicated',
    'messages',
    'alter table private.webhook_events drop constraint webhook_events_pkey',
    'alter table private.webhook_events add constraint webhook_events_pkey primary key(provider,event_id)',
    'status events are deduplicated by (provider, event id)',
  ),
  ddl(
    'logical-key-not-unique',
    'messages',
    'alter table private.message_dispatches drop constraint message_dispatches_logical_key_key; create index tmp_g18_logical_key on private.message_dispatches(logical_key)',
    'drop index private.tmp_g18_logical_key; alter table private.message_dispatches add constraint message_dispatches_logical_key_key unique(logical_key)',
    'one dispatch row per logical key',
  ),
  fn(
    'link-events-editable',
    'link',
    'private.guard_gym_link_events()',
    "raise exception 'Link events are append-only' using errcode='42501';",
    'return coalesce(new,old);',
    'link events are append-only',
  ),
];

const SUITES = {
  link: 'scripts/backend/verify-gym-link.mjs',
  messages: 'scripts/backend/verify-gym-messages.mjs',
};

function runSuite(mutation, dir) {
  const run = spawnSync(process.execPath, [SUITES[mutation.suite], dir, G18_API_URL], {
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

/** One text for every guard this run may break: function text and grants, policies, triggers, constraints and private-table grants. */
const FINGERPRINT = `select md5(coalesce(string_agg(x,E'\\n' order by x),'')) from (
 select pg_get_functiondef(p.oid)||coalesce(p.proacl::text,'') as x from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname in ('public','private') and p.prokind='f' and p.proname ~ '^(gym_|message_|test_provider|my_gym|guard_)'
 union all select 'policy '||polrelid::regclass::text||polname||coalesce(pg_get_expr(polqual,polrelid),'')||coalesce(pg_get_expr(polwithcheck,polrelid),'') from pg_policy
  where polrelid::regclass::text ~ '^(public\\.)?gym'
 union all select 'trigger '||pg_get_triggerdef(t.oid)||t.tgenabled::text from pg_trigger t join pg_class c on c.oid=t.tgrelid where not t.tgisinternal and c.relnamespace in ('public'::regnamespace,'private'::regnamespace) and c.relname ~ '^(gym_|message_|webhook_)'
 union all select 'constraint '||conrelid::regclass::text||conname||pg_get_constraintdef(oid) from pg_constraint where conrelid::regclass::text ~ '^private\\.(gym_|message_|webhook_)'
 union all select 'relation '||c.oid::regclass::text||c.relrowsecurity::text||coalesce(c.relacl::text,'') from pg_class c where c.relnamespace='private'::regnamespace and c.relkind in ('r','i') and c.relname ~ '^(gym_|message_|webhook_|test_provider)' and c.relname !~ '^tmp_'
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
      'usage: node scripts/backend/mutate-g18.mjs <replay directory> [mutation name ...]\n',
    );
    process.exit(1);
  }
  const db = localDatabase({ projectDir: resolve(dir), expectedApiUrl: G18_API_URL });
  if (db.container !== `supabase_db_${G18_PROJECT_ID}`)
    throw new Error('Not the G18.api replay; refusing to mutate');
  const chosen = names.length ? MUTATIONS.filter((m) => names.includes(m.name)) : MUTATIONS;
  const baseline = fingerprint(db);
  let missed = 0;
  for (const mutation of chosen) {
    const out = mutate(db, resolve(dir), mutation, {
      suite: (_script, d) => runSuite(mutation, d),
    });
    const restored = fingerprint(db) === baseline;
    const intended = !mutation.expect || out.failed.some((name) => name.includes(mutation.expect));
    const caught = out.status !== 0 && out.failed.length > 0 && intended;
    if (!caught) missed += 1;
    process.stdout.write(
      `${caught ? 'CAUGHT' : 'MISSED'} ${out.name} (${mutation.suite}): ${out.why}\n`,
    );
    if (mutation.expect && !intended)
      process.stdout.write(`    expected a failing check named "${mutation.expect}"\n`);
    for (const name of out.failed.slice(0, 3)) process.stdout.write(`    not ok - ${name}\n`);
    if (out.failed.length > 3)
      process.stdout.write(`    ... and ${out.failed.length - 3} more failing checks\n`);
    if (!restored) {
      process.stdout.write(
        `RESTORE DRIFT after ${out.name}: the replay no longer matches its starting state; stopping\n`,
      );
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
