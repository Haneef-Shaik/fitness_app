import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { invokedDirectly } from './local-stack.mjs';
import { brief, runSuite } from './identity-harness.mjs';
import {
  activeAccount,
  createGym,
  grantRole,
  gymCmd,
  noticeVersions,
  ok,
  purgeGyms,
  today,
} from './gym-fixtures.mjs';
import { nextPhone } from './g17-fixtures.mjs';
import { adminPhoneAccount, adminRpc, claim, sendInvite, sqlOn } from './g18-fixtures.mjs';

// G18.api: the messaging adapter (PRD 14.2; architecture 003 3.5, 3.10, 4.11) with its capturing TEST provider. The purpose guard fails closed
// and agrees, row for row, with the TypeScript reference on packages/domain/fixtures/message-purpose.v1.json. A dispatch is committed with the
// provider's idempotency key before any provider call; an ambiguous provider answer is held and reconciled by that key, never resent first;
// status callbacks are deduplicated and never downgrade delivered. Nothing here reaches a real provider: no real send, account or cost exists.

export const PURPOSE_FIXTURE = JSON.parse(
  readFileSync(
    new URL('../../packages/domain/fixtures/message-purpose.v1.json', import.meta.url),
    'utf8',
  ),
);

export async function suite({ h, check, options }) {
  const notices = await noticeVersions(h);
  const gyms = [];
  const sql = sqlOn(options);
  const lit = (v) => (v === null ? 'null' : `'${String(v).replaceAll("'", "''")}'`);
  try {
    const [owner, manager, desk, stranger] = await Promise.all(
      ['owner', 'manager', 'desk', 'stranger'].map((l) => activeAccount(h, l, notices)),
    );
    const gym = await createGym(h, owner, gyms);
    await grantRole(h, gym, manager, 'manager');
    await grantRole(h, gym, desk, 'front_desk');
    const addMember = async (phone, name = 'Message fixture') => {
      const memberId = randomUUID();
      ok(
        await gymCmd(h, owner, gym, 'member.save', {
          memberId,
          name,
          ...(phone ? { phone } : {}),
          ageStatus: 'adult',
          joinedOn: today(-30),
          noticeVersion: 'dev',
        }),
        'member.save',
      );
      return memberId;
    };
    const enqueue = (
      member,
      purpose = 'renewal',
      key = `k-${randomUUID()}`,
      variables = { gym_name: 'Fixture Gym', end_date: '2027-01-31' },
    ) =>
      adminRpc(h, 'message_enqueue_v1', {
        p_gym: gym,
        p_member: member,
        p_purpose: purpose,
        p_language: 'en',
        p_variables: variables,
        p_logical_key: key,
      });
    const row = (id) =>
      sql(
        `select status||'|'||coalesce(reason,'')||'|'||attempts||'|'||coalesce(dispatch_id::text,'') from private.message_dispatches where id='${id}'`,
      ).split('|');
    const captures = (id) =>
      Number(
        sql(
          `select count(*) from private.test_provider_messages c join private.message_dispatches d on d.dispatch_id=c.dispatch_id where d.id='${id}'`,
        ),
      );
    const claimMine = async (ids) => {
      const out = ok(
        await adminRpc(h, 'message_claim_v1', { p_worker: 'g18-msg', p_limit: 100 }),
        'claim',
      );
      return out.filter((c) => ids.includes(c.id));
    };
    const report = (id, dispatchId, outcome) =>
      adminRpc(h, 'message_report_v1', { p_id: id, p_dispatch: dispatchId, p_outcome: outcome });
    const provider = (c, scenario) =>
      adminRpc(h, 'message_test_provider_send_v1', {
        p_dispatch: c.dispatchId,
        p_to: c.to,
        p_body: c.body,
        p_scenario: scenario,
      });
    const phone = nextPhone();
    const mem = await addMember(phone);

    // ---------------------------------------------------------------- the purpose guard
    await check(
      'purpose guard: every row of the shared fixture gives the same answer in SQL (allowed, or refused with its hint), and unknown values fail closed',
      async () => {
        assert.ok(PURPOSE_FIXTURE.rows.length >= 20);
        for (const r of PURPOSE_FIXTURE.rows) {
          const call = `select private.message_purpose_guard(${lit(r.purpose)},${lit(r.templateClass)},${lit(r.source)})`;
          if (r.allowed) sql(call);
          else {
            const err = sql.fails(call);
            assert.match(err, new RegExp(`HINT:\\s+${r.hint}\\b`), `${r.name}: ${err}`);
          }
        }
      },
    );
    await check(
      'no marketing to a gym-supplied number through the adapter: the enqueue refuses it and writes nothing, whatever purpose a caller names',
      async () => {
        const before = sql(`select count(*) from private.message_dispatches where gym_id='${gym}'`);
        for (const purpose of ['marketing', 'promo', '', 'INVITE']) {
          const out = await enqueue(mem, purpose);
          assert.equal(out.status, 403, `${purpose}: ${brief(out)}`);
          assert.match(out.data.hint, /marketing_to_gym_number|message_purpose_unknown/, purpose);
        }
        assert.equal(
          sql(`select count(*) from private.message_dispatches where gym_id='${gym}'`),
          before,
        );
        const err = sql.fails(
          `do $$ begin perform private.message_enqueue('${gym}','${mem}','marketing','en','{}'::jsonb,'x-marketing-1'); raise exception 'NOT_REFUSED: marketing enqueued'; end $$`,
        );
        assert.match(err, /HINT:\s+marketing_to_gym_number/);
      },
    );
    await check(
      'a template whose class is marketing is refused even under a utility purpose (the registry cannot smuggle marketing in), and approved copy cannot be edited',
      async () => {
        const err = sql.fails(
          `do $$ begin insert into private.message_templates(purpose,language,version,class,provider_template_id,body,variables,authorization_basis) values('renewal','en',2,'marketing','FITLOG_PROMO_EN_V1','Big offer from {gym_name} until {end_date}!',array['gym_name','end_date'],'member_marketing_opt_in');
          perform private.message_enqueue('${gym}','${mem}','renewal','en','{"gym_name":"G","end_date":"d"}'::jsonb,'tamper-1');
          raise exception 'NOT_REFUSED: the registry row was accepted'; end $$`,
        );
        assert.match(err, /HINT:\s+marketing_to_gym_number/);
        assert.equal(
          sql(`select count(*) from private.message_templates where version=2`),
          '0',
          'the attempt rolled back',
        );
        assert.match(
          sql.fails(
            `do $$ begin update private.message_templates set body='changed copy that is long enough' where purpose='invite'; raise exception 'NOT_REFUSED: copy edited'; end $$`,
          ),
          /not edited/,
        );
        assert.match(
          sql.fails(
            `do $$ begin delete from private.message_templates where purpose='invite'; raise exception 'NOT_REFUSED: copy deleted'; end $$`,
          ),
          /not edited/,
        );
        assert.match(
          sql.fails(
            `do $$ begin update private.message_templates set class='marketing',authorization_basis='member_marketing_opt_in' where purpose='renewal'; raise exception 'NOT_REFUSED: class edited'; end $$`,
          ),
          /not edited/,
        );
      },
    );
    await check(
      'the dispatch guard runs again when the worker claims: a queued marketing row is failed PURPOSE_REFUSED and never handed to a provider',
      async () => {
        const err = sql.fails(
          `do $$ declare r text; begin
          insert into private.message_templates(purpose,language,version,class,provider_template_id,body,variables,authorization_basis) values('marketing','en',1,'marketing','FITLOG_PROMO_EN_V1','Big offer from {gym_name}!',array['gym_name'],'member_marketing_opt_in');
          insert into private.message_dispatches(id,gym_id,member_id,purpose,template_language,template_version,logical_key,recipient,recipient_source,body) values('00000000-0000-4000-8000-0000000000f1','${gym}','${mem}','marketing','en',1,'claim-recheck-1','${phone}','gym_supplied','Big offer');
          perform private.message_claim('g18-recheck',100);
          select status||':'||coalesce(reason,'')||':'||coalesce(dispatch_id::text,'none') into r from private.message_dispatches where id='00000000-0000-4000-8000-0000000000f1';
          raise exception 'RESULT:%',r; end $$`,
        );
        assert.match(err, /RESULT:failed:PURPOSE_REFUSED:none/, err);
      },
    );
    await check('the dispatch table accepts no provider but the test provider', async () => {
      const err = sql.fails(
        `do $$ begin insert into private.message_dispatches(gym_id,member_id,purpose,template_language,template_version,logical_key,recipient,recipient_source,body,provider) values('${gym}','${mem}','renewal','en',1,'real-provider-1','${phone}','gym_supplied','x','twilio'); raise exception 'NOT_REFUSED: row accepted'; end $$`,
      );
      assert.match(err, /provider/);
      const event = await adminRpc(h, 'message_status_event_v1', {
        p_provider: 'twilio',
        p_event_id: 'e1',
        p_dispatch: randomUUID(),
        p_status: 'delivered',
      });
      assert.equal(event.status, 400, brief(event));
    });

    // ---------------------------------------------------------------- enqueue
    await check(
      'enqueue: the recipient and its source come from the register, the copy is the approved template, and a logical key makes it idempotent',
      async () => {
        const key = `renew-${randomUUID()}`;
        const first = ok(await enqueue(mem, 'renewal', key), 'enqueue');
        assert.equal(first.status, 'queued');
        assert.equal(first.duplicate, false);
        const body = sql(
          `select recipient||'|'||recipient_source||'|'||body from private.message_dispatches where id='${first.id}'`,
        );
        assert.equal(
          body,
          `${phone}|gym_supplied|Your Fixture Gym membership runs to 2027-01-31. Please renew at the front desk to keep your place.`,
        );
        const again = ok(await enqueue(mem, 'renewal', key), 'again');
        assert.deepEqual(again, { id: first.id, status: 'queued', duplicate: true });
        const burst = await Promise.all(
          Array.from({ length: 8 }, () =>
            enqueue(mem, 'receipt', 'receipt-burst-1', {
              gym_name: 'Fixture Gym',
              amount: '500',
              receipt_number: 'R-1',
            }),
          ),
        );
        assert.equal(
          new Set(burst.map((b) => b.data?.id)).size,
          1,
          'eight parallel enqueues gave one message',
        );
        assert.equal(
          sql(
            `select count(*) from private.message_dispatches where logical_key='receipt-burst-1'`,
          ),
          '1',
        );
        const other = await addMember(nextPhone());
        const reused = await enqueue(other, 'renewal', key);
        assert.equal(reused.status, 409);
        assert.equal(reused.data.hint, 'message_key_reused');
      },
    );
    await check(
      'enqueue refuses missing, extra and health-shaped variables, an unknown member and a missing key',
      async () => {
        assert.equal(
          (await enqueue(mem, 'renewal', 'v-1', { gym_name: 'G' })).status,
          422,
          'a missing variable',
        );
        assert.equal(
          (await enqueue(mem, 'renewal', 'v-2', { gym_name: 'G', end_date: 'd', extra: 'x' }))
            .status,
          422,
          'an undeclared variable',
        );
        assert.equal(
          (await enqueue(mem, 'renewal', 'v-3', { gym_name: 'G', end_date: 'x'.repeat(201) }))
            .status,
          422,
          'a long value',
        );
        assert.equal(
          (await enqueue(mem, 'renewal', 'v-4', { gym_name: 'G', end_date: 'line\nbreak' })).status,
          422,
          'a control character',
        );
        assert.equal(
          (await enqueue(mem, 'renewal', 'v-5', { gym_name: 'G', end_date: 5 })).status,
          422,
          'a non-string',
        );
        assert.equal(
          (
            await enqueue(mem, 'renewal', 'v-6', {
              gym_name: 'G',
              end_date: 'd',
              health_note: '80',
            })
          ).status,
          403,
          'a health-shaped key is refused first',
        );
        assert.equal((await enqueue(randomUUID(), 'renewal', 'v-7')).status, 404);
        assert.equal(
          (await enqueue(mem, 'renewal', 'k')).status,
          422,
          'a key shorter than 3 characters',
        );
        assert.equal(
          sql(`select count(*) from private.message_dispatches where logical_key like 'v-%'`),
          '0',
        );
      },
    );
    await check(
      'a member with no number is suppressed (NO_PHONE) and an opted-out linked member gets no receipt or renewal, at enqueue and at dispatch',
      async () => {
        const none = await addMember(null);
        const quiet = ok(await enqueue(none, 'renewal'), 'no phone');
        assert.deepEqual(row(quiet.id).slice(0, 2), ['suppressed', 'NO_PHONE']);
        const p = nextPhone();
        const acct = await adminPhoneAccount(h, notices, { phone: p });
        const m = await addMember(p);
        const sent = await sendInvite(h, sql, owner, gym, m);
        assert.equal(ok(await claim(h, acct, sent.code), 'claim').status, 'linked');
        const queuedBeforeOptOut = ok(
          await enqueue(m, 'receipt', `r-${randomUUID()}`, {
            gym_name: 'G',
            amount: '1',
            receipt_number: 'R-9',
          }),
          'receipt',
        );
        ok(
          await h.rpc('gym_utility_set_v1', { p_gym: gym, p_enabled: false }, acct.token),
          'opt out',
        );
        const afterOptOut = ok(await enqueue(m, 'renewal'), 'renewal after opt-out');
        assert.deepEqual(row(afterOptOut.id).slice(0, 2), ['suppressed', 'OPTED_OUT']);
        const claimed = await claimMine([queuedBeforeOptOut.id]);
        assert.deepEqual(
          claimed,
          [],
          'a message queued before the opt-out is not handed to a provider',
        );
        assert.deepEqual(row(queuedBeforeOptOut.id).slice(0, 2), ['suppressed', 'OPTED_OUT']);
        const invite = ok(
          await enqueue(m, 'invite', `i-${randomUUID()}`, {
            gym_name: 'G',
            code: 'AAAA-BBBB-CCCC',
          }),
          'invite is not a utility reminder',
        );
        assert.equal(invite.status, 'queued', 'the invite is not governed by the reminder choice');
      },
    );

    // ---------------------------------------------------------------- the lifecycle: committed before the provider, retries, ambiguity
    await check(
      'dispatch: the key and attempt are committed before the provider is called; the provider captures once; a replayed report changes nothing',
      async () => {
        const queued = ok(await enqueue(mem, 'renewal'), 'enqueue');
        const [c] = await claimMine([queued.id]);
        assert.ok(c && c.dispatchId && c.attempt === 1);
        assert.deepEqual(row(queued.id).slice(0, 3), ['dispatching', '', '1']);
        assert.equal(row(queued.id)[3], c.dispatchId, 'the key is stored before any provider call');
        assert.equal(captures(queued.id), 0);
        const outcome = ok(await provider(c, 'accept'), 'provider');
        assert.equal(outcome.outcome, 'accepted');
        const sent = ok(await report(queued.id, c.dispatchId, outcome), 'report');
        assert.equal(sent.status, 'sent');
        assert.equal(captures(queued.id), 1);
        assert.equal(
          ok(await provider(c, 'accept'), 'again').providerMessageId,
          outcome.providerMessageId,
          'the provider honours the key',
        );
        assert.equal(captures(queued.id), 1, 'sending the same key twice captures once');
        const replay = ok(
          await report(queued.id, c.dispatchId, { outcome: 'rejected', code: 'LATE' }),
          'late report',
        );
        assert.equal(replay.status, 'sent', 'a settled message is not changed by a later report');
        const wrong = await report(queued.id, randomUUID(), outcome);
        assert.equal(wrong.status, 409);
        assert.equal(wrong.data.hint, 'dispatch_key_mismatch');
        assert.deepEqual(await claimMine([queued.id]), [], 'a sent message is never claimed again');
      },
    );
    await check(
      'transient failures retry at 1, 5 and 30 minutes under the same key, at most three attempts, then fail RETRIES_EXHAUSTED',
      async () => {
        const queued = ok(await enqueue(mem, 'renewal'), 'enqueue');
        let key;
        for (const [attempt, minutes] of [
          [1, 1],
          [2, 5],
        ]) {
          const [c] = await claimMine([queued.id]);
          assert.equal(c.attempt, attempt);
          key ??= c.dispatchId;
          assert.equal(c.dispatchId, key, 'a retry reuses the provider key');
          const out = ok(await provider(c, 'transient'), 'transient');
          const after = ok(await report(queued.id, c.dispatchId, out), 'report');
          assert.equal(after.status, 'queued');
          const wait = Number(
            sql(
              `select round(extract(epoch from run_after-now())/60) from private.message_dispatches where id='${queued.id}'`,
            ),
          );
          assert.equal(wait, minutes, `attempt ${attempt} waits ${minutes} minute(s)`);
          assert.deepEqual(await claimMine([queued.id]), [], 'not claimed before its time');
          sql(`update private.message_dispatches set run_after=now() where id='${queued.id}'`);
        }
        const [third] = await claimMine([queued.id]);
        const out = ok(await provider(third, 'transient'), 'transient');
        const done = ok(await report(queued.id, third.dispatchId, out), 'report');
        assert.equal(done.status, 'failed');
        assert.equal(done.reason, 'RETRIES_EXHAUSTED');
        assert.equal(captures(queued.id), 0);
      },
    );
    await check(
      'a permanent rejection fails the message once, with its reason code and no retry',
      async () => {
        const queued = ok(await enqueue(mem, 'renewal'), 'enqueue');
        const [c] = await claimMine([queued.id]);
        const done = ok(
          await report(queued.id, c.dispatchId, ok(await provider(c, 'reject'), 'reject')),
          'report',
        );
        assert.deepEqual([done.status, done.reason], ['failed', 'NUMBER_REFUSED']);
        assert.deepEqual(await claimMine([queued.id]), []);
      },
    );
    await check(
      'ambiguous answer, accepted: the message is held, never claimed or resent, and reconciling by the key marks it sent with exactly one capture',
      async () => {
        const queued = ok(await enqueue(mem, 'renewal'), 'enqueue');
        const [c] = await claimMine([queued.id]);
        const unknown = ok(await provider(c, 'ambiguous_accepted'), 'provider');
        assert.equal(unknown.outcome, 'unknown');
        const held = ok(await report(queued.id, c.dispatchId, unknown), 'report');
        assert.deepEqual([held.status, held.reason], ['held', 'AMBIGUOUS_PROVIDER_RESULT']);
        assert.deepEqual(
          await claimMine([queued.id]),
          [],
          'a held message is not handed to a worker',
        );
        assert.equal(captures(queued.id), 1, 'the provider did accept it');
        const settled = ok(
          await adminRpc(h, 'message_reconcile_test_v1', { p_id: queued.id, p_min_age_seconds: 0 }),
          'reconcile',
        );
        assert.equal(settled.status, 'sent');
        assert.equal(settled.reason, null);
        assert.equal(captures(queued.id), 1, 'reconciling sent nothing');
        assert.deepEqual(await claimMine([queued.id]), []);
      },
    );
    await check(
      'ambiguous answer, lost: held until the minimum age, then requeued under the same key and sent exactly once',
      async () => {
        const queued = ok(await enqueue(mem, 'renewal'), 'enqueue');
        const [c] = await claimMine([queued.id]);
        const held = ok(
          await report(
            queued.id,
            c.dispatchId,
            ok(await provider(c, 'ambiguous_lost'), 'provider'),
          ),
          'report',
        );
        assert.equal(held.status, 'held');
        assert.equal(captures(queued.id), 0);
        const early = ok(
          await adminRpc(h, 'message_reconcile_test_v1', { p_id: queued.id }),
          'reconcile early',
        );
        assert.deepEqual(
          [early.status, early.reason],
          ['held', 'AWAITING_RECONCILIATION'],
          'a slow provider is not raced',
        );
        assert.deepEqual(await claimMine([queued.id]), []);
        const requeued = ok(
          await adminRpc(h, 'message_reconcile_test_v1', { p_id: queued.id, p_min_age_seconds: 0 }),
          'reconcile',
        );
        assert.deepEqual([requeued.status, requeued.reason], ['queued', 'RECONCILED_NOT_ACCEPTED']);
        const [again] = await claimMine([queued.id]);
        assert.equal(again.dispatchId, c.dispatchId, 'the retry carries the original key');
        ok(
          await report(
            queued.id,
            again.dispatchId,
            ok(await provider(again, 'accept'), 'provider'),
          ),
          'report',
        );
        assert.equal(captures(queued.id), 1);
        assert.equal(row(queued.id)[0], 'sent');
        const settledAgain = ok(
          await adminRpc(h, 'message_reconcile_test_v1', { p_id: queued.id, p_min_age_seconds: 0 }),
          'settled',
        );
        assert.equal(settledAgain.status, 'sent', 'reconciling a settled message changes nothing');
      },
    );
    await check(
      'a worker that never reported leaves its message held after five minutes, not resent; a lookup that finds it settles it',
      async () => {
        const queued = ok(await enqueue(mem, 'renewal'), 'enqueue');
        const [c] = await claimMine([queued.id]);
        sql(
          `update private.message_dispatches set dispatched_at=now()-interval '6 minutes' where id='${queued.id}'`,
        );
        assert.deepEqual(await claimMine([queued.id]), []);
        assert.deepEqual(row(queued.id).slice(0, 2), ['held', 'WORKER_LOST']);
        assert.equal(row(queued.id)[3], c.dispatchId);
        const found = ok(
          await adminRpc(h, 'message_reconcile_v1', {
            p_id: queued.id,
            p_lookup: { found: true, providerMessageId: 'PROVIDER-1' },
            p_min_age_seconds: 300,
          }),
          'reconcile',
        );
        assert.equal(found.status, 'sent');
        assert.equal(
          (
            await adminRpc(h, 'message_reconcile_v1', {
              p_id: queued.id,
              p_lookup: { found: 'yes' },
            })
          ).status,
          400,
          'a malformed lookup is refused',
        );
      },
    );

    // ---------------------------------------------------------------- status callbacks and the invite that follows its message
    await check(
      'a worker still inside its five minutes keeps its message dispatching: a second claim neither holds nor resends it',
      async () => {
        const queued = ok(await enqueue(mem, 'renewal'), 'enqueue');
        const [c] = await claimMine([queued.id]);
        sql(
          `update private.message_dispatches set dispatched_at=now()-interval '4 minutes' where id='${queued.id}'`,
        );
        assert.deepEqual(await claimMine([queued.id]), []);
        const now = row(queued.id);
        assert.deepEqual([now[0], now[1], now[2], now[3]], ['dispatching', '', '1', c.dispatchId]);
      },
    );
    await check(
      'an outcome the provider adapter does not know is refused and leaves the message dispatching (then held as WORKER_LOST, never resent)',
      async () => {
        const queued = ok(await enqueue(mem, 'renewal'), 'enqueue');
        const [c] = await claimMine([queued.id]);
        assert.equal((await report(queued.id, c.dispatchId, { outcome: 'maybe' })).status, 400);
        assert.equal(row(queued.id)[0], 'dispatching');
        sql(
          `update private.message_dispatches set dispatched_at=now()-interval '6 minutes' where id='${queued.id}'`,
        );
        assert.deepEqual(await claimMine([queued.id]), []);
        assert.deepEqual(row(queued.id).slice(0, 2), ['held', 'WORKER_LOST']);
      },
    );
    await check(
      'the three-attempt bound holds across an ambiguous requeue: a message already at its limit fails RETRIES_EXHAUSTED instead of being sent a fourth time',
      async () => {
        const queued = ok(await enqueue(mem, 'renewal'), 'enqueue');
        const [c] = await claimMine([queued.id]);
        ok(await report(queued.id, c.dispatchId, { outcome: 'unknown' }), 'ambiguous');
        sql(
          `update private.message_dispatches set attempts=3,held_at=now()-interval '10 minutes' where id='${queued.id}'`,
        );
        const back = ok(
          await adminRpc(h, 'message_reconcile_v1', {
            p_id: queued.id,
            p_lookup: { found: false },
            p_min_age_seconds: 300,
          }),
          'reconcile',
        );
        assert.equal(back.status, 'queued');
        assert.deepEqual(await claimMine([queued.id]), []);
        assert.deepEqual(row(queued.id).slice(0, 3), ['failed', 'RETRIES_EXHAUSTED', '3']);
        assert.equal(captures(queued.id), 0);
      },
    );
    await check(
      'an invite message drops its sign-up code when it reaches any final state, including cancelled',
      async () => {
        const invite = ok(
          await enqueue(mem, 'invite', `invite-${randomUUID()}`, {
            gym_name: 'Fixture Gym',
            code: 'ABCD-EFGH-JKLM',
          }),
          'enqueue invite',
        );
        assert.match(
          sql(`select body from private.message_dispatches where id='${invite.id}'`),
          /ABCD-EFGH-JKLM/,
        );
        sql(`update private.message_dispatches set status='cancelled' where id='${invite.id}'`);
        assert.equal(
          sql(`select body from private.message_dispatches where id='${invite.id}'`),
          '[removed after dispatch]',
        );
      },
    );
    await check(
      'status events are deduplicated by (provider, event ID) and delivered is never downgraded by a late sent or failed',
      async () => {
        const tag = randomUUID().slice(0, 8);
        const queued = ok(await enqueue(mem, 'renewal'), 'enqueue');
        const [c] = await claimMine([queued.id]);
        ok(await report(queued.id, c.dispatchId, ok(await provider(c, 'accept'), 'p')), 'report');
        const event = (id, status, when) =>
          adminRpc(h, 'message_status_event_v1', {
            p_provider: 'test',
            p_event_id: id,
            p_dispatch: c.dispatchId,
            p_status: status,
            p_event_time: when,
          });
        assert.deepEqual(
          ok(await event(`ev-1-${tag}`, 'delivered', new Date().toISOString()), 'delivered'),
          { duplicate: false, applied: true, status: 'delivered' },
        );
        assert.deepEqual(ok(await event(`ev-1-${tag}`, 'delivered'), 'repeat'), {
          duplicate: true,
          applied: false,
        });
        assert.equal(ok(await event(`ev-2-${tag}`, 'sent'), 'late sent').applied, false);
        assert.equal(ok(await event(`ev-3-${tag}`, 'failed'), 'late failed').applied, false);
        assert.equal(row(queued.id)[0], 'delivered');
        assert.equal(
          sql(
            `select count(*) from private.webhook_events where provider='test' and event_id in ('ev-1-${tag}','ev-2-${tag}','ev-3-${tag}')`,
          ),
          '3',
        );
        assert.equal(
          ok(
            await adminRpc(h, 'message_status_event_v1', {
              p_provider: 'test',
              p_event_id: `ev-4-${tag}`,
              p_dispatch: randomUUID(),
              p_status: 'delivered',
            }),
            'unknown',
          ).applied,
          false,
        );
        for (const bad of ['read', 'bogus', '', null]) {
          const refusedStatus = await adminRpc(h, 'message_status_event_v1', {
            p_provider: 'test',
            p_event_id: `ev-bad-${tag}`,
            p_dispatch: c.dispatchId,
            p_status: bad,
          });
          assert.equal(refusedStatus.ok, false, `status ${JSON.stringify(bad)} is refused`);
          assert.match(JSON.stringify(refusedStatus.data), /Invalid status event/);
        }
        assert.equal(
          sql(`select count(*) from private.webhook_events where event_id='ev-bad-${tag}'`),
          '0',
          'a refused status event leaves no record',
        );
        const second = ok(await enqueue(mem, 'renewal'), 'enqueue');
        const [c2] = await claimMine([second.id]);
        ok(await report(second.id, c2.dispatchId, ok(await provider(c2, 'accept'), 'p')), 'report');
        const failed = ok(
          await adminRpc(h, 'message_status_event_v1', {
            p_provider: 'test',
            p_event_id: `ev-5-${tag}`,
            p_dispatch: c2.dispatchId,
            p_status: 'failed',
          }),
          'failed callback',
        );
        assert.deepEqual([failed.applied, failed.status], [true, 'failed']);
        assert.equal(row(second.id)[1], 'DELIVERY_FAILED');
        assert.equal(
          ok(
            await adminRpc(h, 'message_status_event_v1', {
              p_provider: 'test',
              p_event_id: `ev-6-${tag}`,
              p_dispatch: c2.dispatchId,
              p_status: 'sent',
            }),
            'sent after failed',
          ).applied,
          false,
        );
      },
    );
    await check(
      'an invite follows its message (queued, sent, delivered), is not downgraded, and a failed send leaves it failed and replaceable at once',
      async () => {
        const p = nextPhone();
        const m = await addMember(p);
        const sent = await sendInvite(h, sql, owner, gym, m, { dispatch: false });
        const state = () =>
          sql(`select status from private.gym_invites where id='${sent.inviteId}'`);
        assert.equal(state(), 'queued');
        ok(
          await adminRpc(h, 'message_dispatch_test_v1', {
            p_worker: 'g18-msg',
            p_limit: 100,
            p_scenario: 'ambiguous_lost',
          }),
          'ambiguous',
        );
        assert.equal(state(), 'queued', 'a held message leaves the invite queued');
        ok(
          await adminRpc(h, 'message_reconcile_test_v1', {
            p_id: sent.sent.messageId,
            p_min_age_seconds: 0,
          }),
          'reconcile',
        );
        ok(
          await adminRpc(h, 'message_dispatch_test_v1', {
            p_worker: 'g18-msg',
            p_limit: 100,
            p_scenario: 'accept',
          }),
          'dispatch',
        );
        assert.equal(state(), 'sent');
        const key = sql(
          `select dispatch_id from private.message_dispatches where id='${sent.sent.messageId}'`,
        );
        ok(
          await adminRpc(h, 'message_status_event_v1', {
            p_provider: 'test',
            p_event_id: `inv-${randomUUID()}`,
            p_dispatch: key,
            p_status: 'delivered',
          }),
          'delivered',
        );
        assert.equal(state(), 'delivered');
        ok(
          await adminRpc(h, 'message_status_event_v1', {
            p_provider: 'test',
            p_event_id: `inv-${randomUUID()}`,
            p_dispatch: key,
            p_status: 'failed',
          }),
          'late failed',
        );
        assert.equal(state(), 'delivered');
        // The invite follows the message alone: even a message row forced backwards (bypassing the status-event rules) never downgrades a delivered invite.
        sql(
          `update private.message_dispatches set status='failed' where id='${sent.sent.messageId}'`,
        );
        assert.equal(state(), 'delivered', 'a delivered invite is not downgraded by its message');
        sql(
          `update private.message_dispatches set status='delivered' where id='${sent.sent.messageId}'`,
        );
        // Reconciling a message that is already settled changes nothing (only a held message is looked up).
        const captured = () => sql(`select count(*) from private.test_provider_messages`);
        const before = captured();
        const settled = await adminRpc(h, 'message_reconcile_test_v1', {
          p_id: sent.sent.messageId,
          p_min_age_seconds: 0,
        });
        assert.equal(
          sql(`select status from private.message_dispatches where id='${sent.sent.messageId}'`),
          'delivered',
          `a settled message is not reconciled again (${JSON.stringify(settled.data).slice(0, 120)})`,
        );
        assert.equal(captured(), before, 'reconciling a settled message sends nothing');
        assert.equal(
          sql(`select body from private.message_dispatches where id='${sent.sent.messageId}'`),
          '[removed after dispatch]',
          'the code leaves the message record once it is sent',
        );
        const failing = await sendInvite(h, sql, owner, gym, await addMember(nextPhone()), {
          dispatch: false,
        });
        ok(
          await adminRpc(h, 'message_dispatch_test_v1', {
            p_worker: 'g18-msg',
            p_limit: 100,
            p_scenario: 'reject',
          }),
          'reject',
        );
        assert.equal(
          sql(`select status from private.gym_invites where id='${failing.inviteId}'`),
          'failed',
        );
        const list = ok(await h.rpc('gym_invites_v1', { p_gym: gym }, owner.token), 'list');
        const shown = list.find((r) => r.id === failing.inviteId);
        assert.deepEqual(
          [shown.status, shown.message.status, shown.message.reason],
          ['failed', 'failed', 'NUMBER_REFUSED'],
        );
        const again = await sendInvite(
          h,
          sql,
          owner,
          gym,
          sql(`select member_id from private.gym_invites where id='${failing.inviteId}'`),
          { dispatch: false },
        );
        assert.equal(
          sql(`select status from private.gym_invites where id='${failing.inviteId}'`),
          'revoked',
          'a failed invite is replaced at once, without the 24-hour wait',
        );
        assert.ok(again.inviteId);
      },
    );
    await check(
      'an offboarded gym queues no message: a queued one is cancelled, a new enqueue is refused with 423',
      async () => {
        const g2 = await createGym(h, owner, gyms);
        const m2 = randomUUID();
        ok(
          await gymCmd(h, owner, g2, 'member.save', {
            memberId: m2,
            name: 'Offboard fixture',
            phone: nextPhone(),
            ageStatus: 'adult',
            joinedOn: today(-1),
            noticeVersion: 'dev',
          }),
          'member',
        );
        const queued = ok(
          await adminRpc(h, 'message_enqueue_v1', {
            p_gym: g2,
            p_member: m2,
            p_purpose: 'renewal',
            p_language: 'en',
            p_variables: { gym_name: 'G', end_date: 'd' },
            p_logical_key: `off-${randomUUID()}`,
          }),
          'enqueue',
        );
        sql(`update public.gyms set offboarded_at=now() where id='${g2}'`);
        assert.deepEqual(row(queued.id).slice(0, 2), ['cancelled', 'GYM_OFFBOARDED']);
        const refused = await adminRpc(h, 'message_enqueue_v1', {
          p_gym: g2,
          p_member: m2,
          p_purpose: 'renewal',
          p_language: 'en',
          p_variables: { gym_name: 'G', end_date: 'd' },
          p_logical_key: `off-${randomUUID()}`,
        });
        assert.equal(refused.status, 423);
        // The claim cancels it too: a message still queued for a gym that went offboarded without the sweep (trigger off) is cancelled, never handed to a provider.
        const g3 = await createGym(h, owner, gyms);
        const m3 = randomUUID();
        ok(
          await gymCmd(h, owner, g3, 'member.save', {
            memberId: m3,
            name: 'Offboard claim fixture',
            phone: nextPhone(),
            ageStatus: 'adult',
            joinedOn: today(-1),
            noticeVersion: 'dev',
          }),
          'member',
        );
        const late = ok(
          await adminRpc(h, 'message_enqueue_v1', {
            p_gym: g3,
            p_member: m3,
            p_purpose: 'renewal',
            p_language: 'en',
            p_variables: { gym_name: 'G', end_date: 'd' },
            p_logical_key: `off-claim-${randomUUID()}`,
          }),
          'enqueue',
        );
        sql(
          `set session_replication_role=replica; update public.gyms set offboarded_at=now() where id='${g3}'`,
        );
        assert.equal(row(late.id)[0], 'queued', 'control: the sweep did not run');
        assert.equal((await claimMine([late.id])).length, 0, 'it is not handed to a worker');
        assert.deepEqual(row(late.id).slice(0, 2), ['cancelled', 'GYM_OFFBOARDED']);
      },
    );
    await check(
      'owner and manager read message status, reason, time and cost (never the text, the code or a full number); front desk and strangers do not',
      async () => {
        const own = ok(await h.rpc('gym_messages_v1', { p_gym: gym }, owner.token), 'owner');
        assert.ok(own.messages.length >= 5);
        assert.equal(own.spendPaise, 0, 'the test provider costs nothing');
        const text = JSON.stringify(own);
        assert.equal(
          /body|renew at the front desk|\+91\d{10}|SENTINEL|code/i.test(text),
          false,
          'text, a full number or a code is in the status list',
        );
        assert.ok(
          own.messages.every((x) => /^\+\*+\d{4}$/.test(x.recipientHint ?? '+****0000')),
          'numbers are masked',
        );
        assert.ok(
          own.messages.some((x) => x.status === 'delivered') &&
            own.messages.some((x) => x.status === 'held' || x.status === 'failed'),
        );
        assert.equal(
          ok(await h.rpc('gym_messages_v1', { p_gym: gym }, manager.token), 'manager').messages
            .length > 0,
          true,
        );
        assert.equal((await h.rpc('gym_messages_v1', { p_gym: gym }, desk.token)).status, 403);
        assert.equal((await h.rpc('gym_messages_v1', { p_gym: gym }, stranger.token)).status, 404);
      },
    );
  } finally {
    const problems = await purgeGyms(h, gyms, options);
    if (problems.length) throw new Error(`Fixture cleanup needs attention: ${problems.join('; ')}`);
  }
}

export const main = (options) => runSuite('gym messages', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
