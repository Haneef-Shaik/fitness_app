import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { rows, scalar } from './account-harness.mjs';
import { hoursAgo } from './g19-fixtures.mjs';
import { nextPhone } from './g17-fixtures.mjs';
import { sendInvite } from './g18-fixtures.mjs';
import { addMember, createGym, gymCmd, ok, today } from './gym-fixtures.mjs';
import { confirmJoin, requestJoin } from './verify-gym-join.mjs';

// PL-10: the other routes that reach an event's source, beyond the one command each event's own check drives, and the rule
// that no analytics trigger can fail the write it watches. Its own owner and gym, so counts are by operation id.

export async function flowChecks({ h, check, gyms, db, sql, member, named, signups }) {
  const count = (userId, event, operationId) =>
    named(userId, event).filter((row) => row.operation_id === operationId).length;

  await check('signup: a row that arrives already confirmed is one of each', async () => {
    const id = randomUUID();
    const out = sql(
      `begin;
       insert into auth.users(id, email, email_confirmed_at) values ('${id}', 'analytics-row-${id}@example.test', now());
       select e.event from private.analytics_events e join private.analytics_subjects s on s.subject_id = e.subject_id
        where s.user_id = '${id}' order by 1;
       rollback`,
    );
    assert.deepEqual(
      out.split('\n').filter((line) => line.startsWith('signup_')),
      ['signup_completed', 'signup_started'],
    );
  });
  await check('signup: an account the admin route creates confirmed is one of each', async () => {
    const out = await h.call('/auth/v1/admin/users', {
      method: 'POST',
      admin: true,
      body: {
        email: `analytics-confirmed-${randomUUID()}@example.test`,
        password: `Pw-${randomUUID()}`,
        email_confirm: true,
      },
    });
    assert.equal(out.ok, true, `create: ${out.status}`);
    signups.push(out.data.id);
    assert.equal(named(out.data.id, 'signup_started').length, 1);
    assert.equal(named(out.data.id, 'signup_completed').length, 1);
  });

  const owner = await member('flow-owner');
  const gymId = await createGym(h, owner, gyms);
  const memberId = await addMember(h, gymId, owner, 'Flow fixture');
  const column = (name) =>
    Number(scalar(db, `select ${name} from public.gym_members where id = '${memberId}'`));
  const command = async (kind, payload, id = randomUUID()) => ({
    id,
    data: ok(await gymCmd(h, owner, gymId, kind, payload, id), kind),
  });
  const reconcile = (decision) =>
    command('visit.reconcile', {
      visitId: randomUUID(),
      memberId,
      originalOperationId: randomUUID(),
      originalActorId: owner.id,
      occurredAt: hoursAgo(2),
      decision,
    });

  await check(
    'visit_saved: an owner accepting a queued visit is one event; a rejection saves none',
    async () => {
      const accepted = await reconcile('accept');
      assert.equal(count(owner.id, 'visit_saved', accepted.id), 1, 'accept');
      const rejected = await reconcile('reject');
      assert.equal(count(owner.id, 'visit_saved', rejected.id), 0, 'reject');
    },
  );
  await check(
    'visit_saved: a device file is one event per command; the same file again saves none',
    async () => {
      const number = column('number');
      const file = {
        deviceId: 'door-1',
        rows: [
          { externalEventId: 'a1', memberNumber: number, occurredAt: hoursAgo(3) },
          { externalEventId: 'a2', memberNumber: number, occurredAt: hoursAgo(30) },
        ],
      };
      const first = await command('visit.import', file);
      assert.equal(first.data.created, 2);
      assert.equal(count(owner.id, 'visit_saved', first.id), 1, 'first file');
      const again = await command('visit.import', file);
      assert.equal(again.data.created, 0);
      assert.equal(count(owner.id, 'visit_saved', again.id), 0, 'same file again');
    },
  );
  await check(
    'visit_saved: a visit id sent again under a new command saves no visit and no event',
    async () => {
      const visit = { memberId, visitId: randomUUID(), occurredAt: hoursAgo(50) };
      const first = await command('visit.record', visit);
      assert.equal(count(owner.id, 'visit_saved', first.id), 1);
      const again = await command('visit.record', visit);
      assert.equal(count(owner.id, 'visit_saved', again.id), 0);
    },
  );
  await check(
    'payment_recorded: a payment step of a finance group is one event under the step id',
    async () => {
      const stepId = randomUUID();
      const revision = column('revision');
      await command('finance.group', {
        groupId: randomUUID(),
        reason: 'Fixture group',
        members: [{ memberId, expectedRevision: revision }],
        steps: [
          {
            id: stepId,
            kind: 'payment.record',
            payload: {
              memberId,
              paymentId: randomUUID(),
              amountPaise: 5000,
              method: 'cash',
              receivedAt: new Date().toISOString(),
              reference: '',
              note: '',
            },
          },
        ],
      });
      assert.equal(count(owner.id, 'payment_recorded', stepId), 1);
    },
  );
  await check(
    'gym_linked: a join request the owner confirms is one event of the member',
    async () => {
      const joiner = await member('joiner');
      const invitedId = randomUUID();
      await command('member.save', {
        memberId: invitedId,
        name: 'Join fixture',
        phone: nextPhone(),
        ageStatus: 'adult',
        joinedOn: today(-30),
        noticeVersion: 'dev',
      });
      const { code, inviteId } = await sendInvite(h, sql, owner, gymId, invitedId);
      const asked = ok(await requestJoin(h, joiner, code), 'join request');
      assert.equal(asked.status, 'requested', asked.reason);
      assert.equal(named(joiner.id, 'gym_linked').length, 0, 'asking links nothing');
      ok(await confirmJoin(h, owner, gymId, asked.requestId, asked.matchCode), 'join.confirm');
      assert.equal(count(joiner.id, 'gym_linked', inviteId), 1);
      assert.equal(named(owner.id, 'gym_linked').length, 0);
    },
  );

  await check(
    'no analytics trigger can fail the write it watches, even on a row without the fields it reads',
    async () => {
      const triggers = rows(
        db,
        `select p.proname as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'private' and p.prorettype = 'trigger'::regtype and p.proname like 'analytics%' order by 1`,
      ).map((row) => row.name);
      assert.ok(triggers.length >= 7, `only ${triggers.length} analytics trigger functions found`);
      const failed = triggers.filter((name) => {
        try {
          return !/kept:1/.test(
            sql(
              `begin;
             create table private.analytics_probe(kind text);
             create trigger analytics_probe after insert on private.analytics_probe
               for each row execute function private.${name}();
             insert into private.analytics_probe values ('import.commit');
             select 'kept:' || count(*) from private.analytics_probe;
             rollback`,
            ),
          );
        } catch {
          return true;
        }
      });
      assert.deepEqual(failed, [], `can fail their write: ${failed.join(', ')}`);
    },
  );
}
