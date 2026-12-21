import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { invokedDirectly } from './local-stack.mjs';
import { runSuite } from './identity-harness.mjs';
import {
  activeAccount,
  addMember,
  createGym,
  grantRole,
  gymCmd,
  noticeVersions,
  ok,
  purgeGyms,
  today,
} from './gym-fixtures.mjs';
import { sqlOn } from './g18-fixtures.mjs';
import {
  daysPlan,
  ageLink,
  hoursAgo,
  importPreview,
  linkedAdult,
  localDateOf,
  minutesFromNow,
  myVisits,
  noonOn,
  refusal,
  staffVisits,
  term,
} from './g19-fixtures.mjs';

// G19.api, part 2: staff visits and their evidence, offline staff queues (a stale roster cache, a revoked role, an authorized
// reconciliation under a unique key), the device-file import (preview, dedupe by gym, device and external event id) and staff review.
// Written BEFORE the migrations (red first): see docs/evidence/G19.api/red.txt.

const RECORD_KEYS = [
  'counted',
  'duplicate',
  'eligibilityVersion',
  'eligible',
  'id',
  'localDate',
  'reasons',
  'verification',
];
const RECONCILE_KEYS = [...RECORD_KEYS, 'decision', 'originalOperationId'].sort();
const IMPORT_KEYS = ['counted', 'created', 'duplicateEvents', 'invalid', 'unknownMembers'];

export async function suite({ h, check, options }) {
  const notices = await noticeVersions(h);
  const gyms = [];
  const sql = sqlOn(options);
  try {
    const make = (label) => activeAccount(h, label, notices);
    const [owner, manager, desk, desk2, stranger, otherOwner] = await Promise.all(
      ['owner', 'manager', 'desk', 'desk2', 'stranger', 'other-owner'].map(make),
    );
    const gym = await createGym(h, owner, gyms);
    await grantRole(h, gym, manager, 'manager');
    await grantRole(h, gym, desk, 'front_desk');
    await grantRole(h, gym, desk2, 'front_desk');
    const gymB = await createGym(h, otherOwner, gyms);
    const plan = await daysPlan(h, owner, gym, 60);
    const visitRows = (memberId) =>
      Number(sql(`select count(*) from public.gym_visits where member_id='${memberId}'`));
    const commandRow = (id) =>
      Number(sql(`select count(*) from public.gym_commands where id='${id}'`));
    const record = (user, memberId, extra = {}, id = randomUUID()) =>
      gymCmd(
        h,
        user,
        gym,
        'visit.record',
        { memberId, visitId: randomUUID(), occurredAt: hoursAgo(2), ...extra },
        id,
      );
    const numberOf = (memberId) =>
      Number(sql(`select number from public.gym_members where id='${memberId}'`));
    const rowOf = (visitId) =>
      JSON.parse(
        sql(
          `select row_to_json(x) from (select v.verification,v.source,v.eligible,v.actor_id,v.occurred_at,v.received_at,m.reconciled_original_op,m.reconciled_original_actor,m.base_class,m.review from public.gym_visits v join private.gym_visit_meta m on m.visit_id=v.id where v.id='${visitId}') x`,
        ),
      );

    const staffL = await linkedAdult(h, sql, owner, gym, notices, 'Staff mark linked');
    ageLink(sql, staffL.memberId, 30);
    await term(h, owner, gym, staffL.memberId, plan, today(-10));
    const unlinked = await addMember(h, gym, owner, 'Unlinked register member');
    await term(h, owner, gym, unlinked, plan, today(-10));

    // ---------------------------------------------------------------- the staff mark
    await check(
      'staff visit: owner, manager and front desk record a staff verified visit with the decided answer; a linked member, a stranger, another gym and a health flag are refused',
      async () => {
        for (const user of [owner, manager, desk]) {
          const out = ok(
            await record(user, staffL.memberId, { occurredAt: hoursAgo(2 + Math.random()) }),
            'visit.record',
          );
          assert.deepEqual(Object.keys(out).sort(), RECORD_KEYS);
          assert.equal(out.verification, 'staff_verified');
        }
        const first = ok(
          await record(owner, staffL.memberId, { occurredAt: hoursAgo(26) }),
          'visit.record',
        );
        assert.equal(first.eligible, true);
        assert.deepEqual(first.reasons, []);
        assert.equal(first.eligibilityVersion, 1);
        assert.equal((await record(staffL.user, staffL.memberId)).status, 403);
        assert.equal((await record(stranger, staffL.memberId)).status, 404);
        assert.equal((await record(otherOwner, staffL.memberId)).status, 404);
        assert.equal(
          (await record(owner, staffL.memberId, { trainerAssignment: true })).status,
          403,
        );
      },
    );
    await check(
      'staff visit: a replay answers the same and stores nothing new; the same visit id under another command is idempotent; a foreign visit id is 404',
      async () => {
        const id = randomUUID();
        const visitId = randomUUID();
        const at = hoursAgo(3);
        const first = ok(await record(desk, unlinked, { visitId, occurredAt: at }, id), 'first');
        assert.deepEqual(ok(await record(desk, unlinked, { visitId, occurredAt: at }, id)), first);
        const rows = visitRows(unlinked);
        const sameVisit = ok(
          await record(desk, unlinked, { visitId, occurredAt: at }, randomUUID()),
          'same visit id',
        );
        assert.equal(sameVisit.id, first.id);
        assert.equal(visitRows(unlinked), rows);
        const taken = randomUUID();
        const other = await addMember(h, gymB, otherOwner);
        ok(
          await gymCmd(h, otherOwner, gymB, 'visit.record', {
            memberId: other,
            visitId: taken,
            occurredAt: hoursAgo(1),
          }),
          'gym B',
        );
        assert.equal((await record(desk, unlinked, { visitId: taken })).status, 404);
      },
    );
    await check(
      'staff visit evidence: someone who is not linked is retained but cannot rank (not_linked); the original time survives',
      async () => {
        const at = hoursAgo(5);
        const out = ok(await record(manager, unlinked, { occurredAt: at }), 'unlinked');
        assert.equal(out.eligible, false);
        assert.deepEqual(out.reasons, ['not_linked']);
        const row = rowOf(out.id);
        assert.equal(Date.parse(row.occurred_at), Date.parse(at));
        assert.ok(Date.parse(row.received_at) > Date.parse(row.occurred_at));
        assert.equal(out.localDate, localDateOf(at));
      },
    );
    await check(
      'late and off-clock staff visits need review: more than 72 hours late, or a device clock more than ten minutes off; a future time is refused',
      async () => {
        const late = ok(await record(desk, staffL.memberId, { occurredAt: hoursAgo(80) }), 'late');
        assert.equal(late.verification, 'needs_review');
        assert.equal(late.eligible, false);
        assert.deepEqual(late.reasons, ['time_review']);
        const skewed = ok(
          await record(desk, staffL.memberId, {
            occurredAt: hoursAgo(30),
            clientNow: minutesFromNow(-11),
          }),
          'skewed',
        );
        assert.equal(skewed.verification, 'needs_review');
        const ok9 = ok(
          await record(desk, staffL.memberId, {
            occurredAt: hoursAgo(31),
            clientNow: minutesFromNow(9),
          }),
          'nine minutes',
        );
        assert.equal(ok9.verification, 'staff_verified');
        assert.deepEqual(
          refusal(await record(desk, staffL.memberId, { occurredAt: minutesFromNow(6) })),
          { status: 422, hint: 'future_time' },
        );
        ok(
          await record(desk, staffL.memberId, { occurredAt: minutesFromNow(4) }),
          'four minutes ahead',
        );
      },
    );
    await check(
      'a stale roster cache cannot create a staff visit: more than 24 hours between the roster sync and the visit is refused and stores nothing',
      async () => {
        const at = hoursAgo(4);
        const before = visitRows(staffL.memberId);
        const id = randomUUID();
        const stale = await record(
          desk,
          staffL.memberId,
          { occurredAt: at, rosterSyncedAt: hoursAgo(4 + 25) },
          id,
        );
        assert.deepEqual(refusal(stale), { status: 422, hint: 'roster_stale' });
        assert.equal(visitRows(staffL.memberId), before);
        assert.equal(commandRow(id), 0);
        ok(
          await record(desk, staffL.memberId, { occurredAt: at, rosterSyncedAt: hoursAgo(4 + 23) }),
          'fresh enough',
        );
        assert.equal(
          (await record(desk, staffL.memberId, { occurredAt: at, rosterSyncedAt: 'yesterday' }))
            .status,
          422,
        );
      },
    );

    // ---------------------------------------------------------------- revoked staff and authorized reconciliation
    const revoke = (user) =>
      h.call(`/rest/v1/gym_roles?gym_id=eq.${gym}&user_id=eq.${user.id}`, {
        method: 'PATCH',
        admin: true,
        body: { revoked_at: new Date().toISOString() },
      });
    const reinstate = (user) =>
      h.call(`/rest/v1/gym_roles?gym_id=eq.${gym}&user_id=eq.${user.id}`, {
        method: 'PATCH',
        admin: true,
        body: { revoked_at: null },
      });
    const reconcile = (user, body, id = randomUUID()) =>
      gymCmd(h, user, gym, 'visit.reconcile', body, id);
    const queued = { opId: randomUUID(), visitId: randomUUID(), at: hoursAgo(3) };
    await check(
      'revoked staff: a queued visit sent after the role was revoked is refused with its own reason, and no visit, command, audit row or receipt is made',
      async () => {
        const audits = Number(sql(`select count(*) from public.gym_audit where gym_id='${gym}'`));
        const visits = visitRows(staffL.memberId);
        const receipts = Number(
          sql(`select count(*) from public.gym_receipts where gym_id='${gym}'`),
        );
        ok(await revoke(desk), 'revoke desk');
        const out = await record(
          desk,
          staffL.memberId,
          { visitId: queued.visitId, occurredAt: queued.at },
          queued.opId,
        );
        assert.deepEqual(refusal(out), { status: 404, hint: 'role_revoked' });
        assert.equal(visitRows(staffL.memberId), visits);
        assert.equal(commandRow(queued.opId), 0);
        assert.equal(
          Number(sql(`select count(*) from public.gym_audit where gym_id='${gym}'`)),
          audits,
        );
        assert.equal(
          Number(sql(`select count(*) from public.gym_receipts where gym_id='${gym}'`)),
          receipts,
        );
        assert.equal(
          sql(`select count(*) from public.gym_visits where id='${queued.visitId}'`),
          '0',
        );
        const stranger404 = await record(stranger, staffL.memberId);
        assert.deepEqual(
          refusal(stranger404),
          { status: 404, hint: null },
          'a stranger gets no hint',
        );
      },
    );
    await check(
      'reconciliation: only an owner or manager reconciles, with a known original actor and a real time; others are refused and nothing is stored',
      async () => {
        const body = {
          visitId: queued.visitId,
          memberId: staffL.memberId,
          originalOperationId: queued.opId,
          originalActorId: desk.id,
          occurredAt: queued.at,
          decision: 'accept',
        };
        assert.equal((await reconcile(desk2, body)).status, 403, 'front desk');
        assert.equal(
          (await reconcile(desk, body)).status,
          404,
          'the revoked staff member cannot reconcile their own queue',
        );
        assert.equal((await reconcile(stranger, body)).status, 404);
        assert.equal((await reconcile(otherOwner, body)).status, 404);
        assert.deepEqual(
          refusal(await reconcile(owner, { ...body, originalActorId: stranger.id })),
          { status: 422, hint: 'unknown_original_actor' },
        );
        assert.deepEqual(
          refusal(await reconcile(owner, { ...body, occurredAt: minutesFromNow(6) })),
          { status: 422, hint: 'future_time' },
        );
        assert.equal((await reconcile(owner, { ...body, decision: 'maybe' })).status, 422);
        assert.equal((await reconcile(owner, { ...body, healthSharing: true })).status, 403);
        assert.equal(visitRows(staffL.memberId) >= 1, true);
        assert.equal(
          sql(`select count(*) from public.gym_visits where id='${queued.visitId}'`),
          '0',
        );
        assert.equal(
          sql(`select count(*) from private.gym_visit_reconciliations where gym_id='${gym}'`),
          '0',
        );
      },
    );
    let accepted;
    await check(
      'reconciliation: an owner accepts once, the visit keeps its ORIGINAL time and the original actor, is made by the owner, and a replay answers the same',
      async () => {
        const body = {
          visitId: queued.visitId,
          memberId: staffL.memberId,
          originalOperationId: queued.opId,
          originalActorId: desk.id,
          occurredAt: queued.at,
          decision: 'accept',
        };
        const id = randomUUID();
        accepted = ok(await reconcile(owner, body, id), 'reconcile');
        assert.deepEqual(Object.keys(accepted).sort(), RECONCILE_KEYS);
        assert.equal(accepted.decision, 'accept');
        assert.equal(accepted.id, queued.visitId);
        assert.equal(accepted.verification, 'staff_verified');
        assert.equal(accepted.eligible, true);
        assert.deepEqual(
          ok(await reconcile(owner, body, id)),
          accepted,
          'a replay of the reconciliation',
        );
        const row = rowOf(queued.visitId);
        assert.equal(Date.parse(row.occurred_at), Date.parse(queued.at), 'never edited to now');
        assert.equal(row.actor_id, owner.id, 'the owner made the new operation');
        assert.equal(row.reconciled_original_op, queued.opId);
        assert.equal(row.reconciled_original_actor, desk.id);
        assert.equal(
          sql(`select count(*) from public.gym_visits where id='${queued.visitId}'`),
          '1',
        );
        const listed = ok(
          await staffVisits(h, manager, gym, { member: staffL.memberId }),
          'staff list',
        ).visits.find((v) => v.id === queued.visitId);
        assert.deepEqual(listed.reconciledFrom, { operationId: queued.opId, actorId: desk.id });
      },
    );
    await check(
      'reconciliation: a second reconciliation of the same original operation, and a later replay of the original, are refused; the revoked user does not regain access',
      async () => {
        const again = await reconcile(owner, {
          visitId: randomUUID(),
          memberId: staffL.memberId,
          originalOperationId: queued.opId,
          originalActorId: desk.id,
          occurredAt: queued.at,
          decision: 'accept',
        });
        assert.deepEqual(refusal(again), { status: 409, hint: 'already_reconciled' });
        const asReject = await reconcile(manager, {
          visitId: randomUUID(),
          memberId: staffL.memberId,
          originalOperationId: queued.opId,
          originalActorId: desk.id,
          occurredAt: queued.at,
          decision: 'reject',
        });
        assert.deepEqual(
          refusal(asReject),
          { status: 409, hint: 'already_reconciled' },
          'an accepted one cannot be turned into a rejection',
        );
        const rows = visitRows(staffL.memberId);
        ok(await reinstate(desk), 'reinstate');
        const replay = await record(
          desk,
          staffL.memberId,
          { visitId: queued.visitId, occurredAt: queued.at },
          queued.opId,
        );
        assert.deepEqual(
          refusal(replay),
          { status: 409, hint: 'already_reconciled' },
          'the original replay is rejected',
        );
        const replayNewVisit = await record(
          desk,
          staffL.memberId,
          { visitId: randomUUID(), occurredAt: queued.at },
          queued.opId,
        );
        assert.deepEqual(refusal(replayNewVisit), { status: 409, hint: 'already_reconciled' });
        assert.equal(visitRows(staffL.memberId), rows, 'one accepted replacement and nothing more');
        ok(await revoke(desk), 'revoke again');
        assert.equal(
          (await h.rpc('gym_account_v1', { p_gym: gym, p_member: staffL.memberId }, desk.token))
            .status,
          404,
          'no roster or finance access returns',
        );
        ok(await reinstate(desk), 'reinstate for the next checks');
      },
    );
    await check(
      'reconciliation: a rejection stores the decision and no visit, keeps the original replay out, and an operation that was already applied cannot be reconciled',
      async () => {
        const op = randomUUID();
        const visitId = randomUUID();
        const reject = ok(
          await reconcile(owner, {
            visitId,
            memberId: staffL.memberId,
            originalOperationId: op,
            originalActorId: desk.id,
            occurredAt: hoursAgo(6),
            decision: 'reject',
          }),
          'reject',
        );
        assert.equal(reject.decision, 'reject');
        assert.equal(reject.id, null);
        assert.equal(sql(`select count(*) from public.gym_visits where id='${visitId}'`), '0');
        assert.equal(
          sql(
            `select decision from private.gym_visit_reconciliations where gym_id='${gym}' and original_operation_id='${op}'`,
          ),
          'reject',
        );
        assert.deepEqual(
          refusal(await record(desk, staffL.memberId, { visitId, occurredAt: hoursAgo(6) }, op)),
          { status: 409, hint: 'already_reconciled' },
        );
        const applied = randomUUID();
        ok(
          await record(desk, staffL.memberId, { occurredAt: hoursAgo(7) }, applied),
          'an applied command',
        );
        const out = await reconcile(owner, {
          visitId: randomUUID(),
          memberId: staffL.memberId,
          originalOperationId: applied,
          originalActorId: desk.id,
          occurredAt: hoursAgo(7),
          decision: 'accept',
        });
        assert.deepEqual(refusal(out), { status: 409, hint: 'already_applied' });
      },
    );

    // ---------------------------------------------------------------- the device-file import
    const m1 = await addMember(h, gym, owner, 'Import one');
    const m2 = await addMember(h, gym, owner, 'Import two');
    const m3 = await addMember(h, gym, owner, 'Import three');
    for (const id of [m1, m2, m3]) await term(h, owner, gym, id, plan, today(-40));
    const importCmd = (user, deviceId, rows, id = randomUUID()) =>
      gymCmd(h, user, gym, 'visit.import', { deviceId, rows }, id);
    const rowFor = (memberId, at, ext = randomUUID()) => ({
      externalEventId: ext,
      memberNumber: numberOf(memberId),
      occurredAt: at,
    });
    const counts = () => ({
      payments: sql(`select count(*) from public.gym_payments where gym_id='${gym}'`),
      receipts: sql(`select count(*) from public.gym_receipts where gym_id='${gym}'`),
      members: sql(`select count(*) from public.gym_members where gym_id='${gym}'`),
      charges: sql(`select count(*) from public.gym_charges where gym_id='${gym}'`),
      accounts: sql('select count(*) from auth.users'),
    });
    const noon = noonOn(today(-10));
    const later = new Date(Date.parse(noon) + 3_600_000).toISOString();
    const file = [
      rowFor(m1, noon, 'E-1'),
      rowFor(m2, noon, 'E-2'),
      rowFor(m1, later, 'E-3'),
      { externalEventId: 'E-4', memberNumber: 9999, occurredAt: noon },
      { externalEventId: 'E-5', memberNumber: numberOf(m3), occurredAt: 'last tuesday' },
      { externalEventId: 'E-6', memberNumber: numberOf(m3), occurredAt: minutesFromNow(30) },
      rowFor(m3, noon, 'E-1'),
    ];
    await check(
      'import preview: new rows, rows already imported, a second row on the same day, an unknown member, a bad time and a future time are each named, and nothing is written',
      async () => {
        const before = {
          ...counts(),
          visits: sql(`select count(*) from public.gym_visits where gym_id='${gym}'`),
        };
        const out = ok(await importPreview(h, owner, gym, 'door-1', file), 'preview');
        assert.deepEqual(
          out.rows.map((r) => r.status),
          [
            'new',
            'new',
            'same_day',
            'unknown_member',
            'invalid_time',
            'future_time',
            'duplicate_event',
          ],
        );
        assert.deepEqual(out.counts, {
          new: 2,
          sameDay: 1,
          duplicateEvent: 1,
          unknownMember: 1,
          invalidTime: 1,
          futureTime: 1,
          invalidRow: 0,
        });
        assert.deepEqual(
          {
            ...counts(),
            visits: sql(`select count(*) from public.gym_visits where gym_id='${gym}'`),
          },
          before,
        );
        assert.equal(
          (await importPreview(h, desk, gym, 'door-1', file)).status,
          403,
          'front desk records visits by hand',
        );
        assert.equal((await importPreview(h, stranger, gym, 'door-1', file)).status, 404);
        assert.equal(
          (await importPreview(h, owner, gym, 'door 1!', file)).status,
          422,
          'a device id is plain',
        );
        assert.equal(
          (await importPreview(h, owner, gym, 'door-1', [])).status,
          422,
          'an empty file',
        );
        const many = Array.from({ length: 501 }, (_, i) => rowFor(m1, hoursAgo(150), `M-${i}`));
        assert.deepEqual(refusal(await importPreview(h, owner, gym, 'door-1', many)), {
          status: 422,
          hint: 'too_many_rows',
        });
      },
    );
    await check(
      'import: a coordinate in a device file, as a key or inside a text, is refused for the whole file on preview and on commit, and nothing is stored',
      async () => {
        const visits = () => sql(`select count(*) from public.gym_visits where gym_id='${gym}'`);
        const before = visits();
        const bodies = [
          [{ ...rowFor(m1, noon), lat: 12.97 }],
          [{ ...rowFor(m1, noon), gps: { lng: 77.59 } }],
          [rowFor(m1, noon, '12.9716001, 77.5946001')],
        ];
        for (const rows of bodies) {
          assert.deepEqual(refusal(await importPreview(h, owner, gym, 'door-1', rows)), {
            status: 422,
            hint: 'raw_location_refused',
          });
          assert.deepEqual(refusal(await importCmd(owner, 'door-1', rows)), {
            status: 422,
            hint: 'raw_location_refused',
          });
        }
        assert.equal(visits(), before);
      },
    );
    let first;
    await check(
      'import commit: valid rows become staff verified device events, the repeat of an external event is skipped, and the same day keeps one counting visit; no payment, receipt, charge or identity is created',
      async () => {
        const before = counts();
        const id = randomUUID();
        first = ok(await importCmd(owner, 'door-1', file, id), 'import');
        assert.deepEqual(Object.keys(first).sort(), IMPORT_KEYS);
        assert.deepEqual(first, {
          created: 3,
          counted: 2,
          duplicateEvents: 1,
          unknownMembers: 1,
          invalid: 2,
        });
        assert.deepEqual(
          ok(await importCmd(owner, 'door-1', file, id)),
          first,
          'the same batch replays the same answer',
        );
        assert.deepEqual(
          counts(),
          before,
          'an import creates no payment, receipt, charge, member or account',
        );
        const rows = sql(
          `select string_agg(v.source||'/'||v.verification,',' order by v.occurred_at) from public.gym_visits v where v.gym_id='${gym}' and v.member_id in ('${m1}','${m2}','${m3}')`,
        );
        assert.equal(rows, 'device/staff_verified,device/staff_verified,device/staff_verified');
        assert.equal(
          sql(`select count(*) from private.gym_visit_days where member_id='${m1}'`),
          '1',
          'two rows on one day, one counting visit',
        );
      },
    );
    await check(
      'import dedupe: the same file again under a new batch skips every event, a partial overlap saves only the new events, and the same external id on another device or another gym is its own event',
      async () => {
        const again = ok(await importCmd(manager, 'door-1', file), 'second import');
        assert.deepEqual(again, {
          created: 0,
          counted: 0,
          duplicateEvents: 4,
          unknownMembers: 1,
          invalid: 2,
        });
        const overlap = [
          file[0],
          file[1],
          rowFor(m2, hoursAgo(100), 'E-7'),
          rowFor(m3, hoursAgo(99), 'E-8'),
        ];
        const partial = ok(await importCmd(owner, 'door-1', overlap), 'partial overlap');
        assert.deepEqual(partial, {
          created: 2,
          counted: 2,
          duplicateEvents: 2,
          unknownMembers: 0,
          invalid: 0,
        });
        const otherDevice = ok(await importCmd(owner, 'door-2', [file[0]]), 'another device');
        assert.equal(otherDevice.created, 1, 'a different device has its own external ids');
        const otherNumber = await addMember(h, gymB, otherOwner);
        const inB = ok(
          await gymCmd(h, otherOwner, gymB, 'visit.import', {
            deviceId: 'door-1',
            rows: [
              {
                externalEventId: 'E-1',
                memberNumber: numberOf(otherNumber),
                occurredAt: hoursAgo(10),
              },
            ],
          }),
          'another gym',
        );
        assert.equal(
          inB.created,
          1,
          'the same device id and event id in another gym is independent',
        );
        assert.equal(
          sql(
            `select count(*) from private.gym_visit_meta where gym_id='${gym}' and device_id='door-1' and external_event_id='E-1'`,
          ),
          '1',
        );
        assert.equal((await importCmd(desk, 'door-1', [file[0]])).status, 403);
      },
    );
    await check(
      'import: the dedupe is a unique database index, so a second writer cannot make two events share a device and an external id',
      async () => {
        const pair = sql(
          `select string_agg(visit_id::text,',') from (select visit_id from private.gym_visit_meta where gym_id='${gym}' and device_id='door-1' order by created_at limit 2) x`,
        ).split(',');
        assert.equal(pair.length, 2, 'two device events to collide');
        assert.match(
          sql.fails(
            `update private.gym_visit_meta set external_event_id=(select external_event_id from private.gym_visit_meta where visit_id='${pair[1]}') where visit_id='${pair[0]}'`,
          ),
          /duplicate key|unique/i,
        );
        const constraint = sql(
          `select count(*) from pg_indexes where schemaname='private' and tablename='gym_visit_meta' and indexdef ~* 'unique' and indexdef ~* 'gym_id' and indexdef ~* 'device_id' and indexdef ~* 'external_event_id'`,
        );
        assert.equal(constraint, '1');
      },
    );

    // ---------------------------------------------------------------- staff review
    const reviewCmd = (user, visitId, decision, id = randomUUID()) =>
      gymCmd(h, user, gym, 'visit.review', { visitId, decision }, id);
    await check(
      'review: a manager accepts a questionable time once, the visit then ranks under a new eligibility version; front desk, a member and a stranger cannot, and a second review is refused',
      async () => {
        const R = await linkedAdult(h, sql, owner, gym, notices, 'Review accept');
        ageLink(sql, R.memberId, 30);
        await term(h, owner, gym, R.memberId, plan, today(-10));
        const late = ok(await record(desk, R.memberId, { occurredAt: hoursAgo(90) }), 'late');
        assert.equal(late.verification, 'needs_review');
        assert.equal((await reviewCmd(desk, late.id, 'accept')).status, 403);
        assert.equal((await reviewCmd(R.user, late.id, 'accept')).status, 403);
        assert.equal((await reviewCmd(stranger, late.id, 'accept')).status, 404);
        assert.equal((await reviewCmd(otherOwner, late.id, 'accept')).status, 404);
        const queue = ok(
          await staffVisits(h, owner, gym, { status: 'needs_review', member: R.memberId }),
          'queue',
        );
        assert.deepEqual(
          queue.visits.map((v) => v.id),
          [late.id],
        );
        const id = randomUUID();
        const out = ok(await reviewCmd(manager, late.id, 'accept', id), 'accept');
        assert.deepEqual(Object.keys(out).sort(), [
          'decision',
          'eligibilityVersion',
          'eligible',
          'id',
          'reasons',
          'review',
        ]);
        assert.equal(out.eligible, true);
        assert.equal(out.eligibilityVersion, 2);
        assert.deepEqual(ok(await reviewCmd(manager, late.id, 'accept', id)), out, 'a replay');
        assert.deepEqual(refusal(await reviewCmd(owner, late.id, 'accept')), {
          status: 409,
          hint: 'already_reviewed',
        });
        const mine = ok(await myVisits(h, R.user, gym), 'mine').visits.find(
          (v) => v.id === late.id,
        );
        assert.equal(mine.review, 'accepted');
        assert.equal(mine.eligible, true);
        assert.equal(mine.eligibilityVersion, 2);
      },
    );
    await check(
      'review: a rejection (revoked evidence) keeps the record, makes it ineligible, and hands the day to the next best event; a verified visit cannot be "accepted", and every decision is audited',
      async () => {
        const R = await linkedAdult(h, sql, owner, gym, notices, 'Review reject');
        ageLink(sql, R.memberId, 30);
        await term(h, owner, gym, R.memberId, plan, today(-10));
        const at = hoursAgo(50);
        const weak = ok(
          await record(desk, R.memberId, { occurredAt: at, clientNow: minutesFromNow(-20) }),
          'questionable',
        );
        const strong = ok(await record(owner, R.memberId, { occurredAt: at }), 'verified');
        assert.equal(strong.counted, true);
        assert.deepEqual(refusal(await reviewCmd(owner, strong.id, 'accept')), {
          status: 422,
          hint: 'not_in_review',
        });
        const out = ok(await reviewCmd(owner, strong.id, 'reject'), 'reject');
        assert.equal(out.eligible, false);
        assert.deepEqual(out.reasons, ['rejected']);
        assert.equal(out.review, 'rejected');
        assert.equal(
          sql(
            `select visit_id from private.gym_visit_days where member_id='${R.memberId}' and local_date='${localDateOf(at)}'`,
          ),
          weak.id,
          'the day passes to the remaining event',
        );
        assert.equal(
          sql(`select count(*) from public.gym_visits where member_id='${R.memberId}'`),
          '2',
          'nothing is deleted',
        );
        assert.ok(
          Number(
            sql(
              `select count(*) from public.gym_audit where gym_id='${gym}' and kind='visit.review'`,
            ),
          ) >= 2,
        );
        const own = ok(await reviewCmd(owner, weak.id, 'reject'), 'reject the last one');
        assert.equal(own.review, 'rejected');
        assert.equal(
          sql(`select count(*) from private.gym_visit_days where member_id='${R.memberId}'`),
          '0',
          'no counting visit is left',
        );
      },
    );
    await check(
      'an incomplete command is a 422 and changes nothing: a review without a decision, a rebuild without a cause, a reconcile without a decision, an import row with a missing key, a file without rows, an unknown key',
      async () => {
        const R = await linkedAdult(h, sql, owner, gym, notices, 'Incomplete input');
        ageLink(sql, R.memberId, 30);
        await term(h, owner, gym, R.memberId, plan, today(-10));
        const late = ok(await record(desk, R.memberId, { occurredAt: hoursAgo(90) }), 'late');
        const reconciliations = () => sql('select count(*) from private.gym_visit_reconciliations');
        const before = {
          rec: reconciliations(),
          versions: sql('select count(*) from private.gym_visit_eligibility'),
        };
        const invalid = { status: 422, hint: 'invalid_input' };
        for (const payload of [
          { visitId: late.id },
          { visitId: late.id, decision: null },
          { visitId: late.id, decision: 7 },
        ])
          assert.deepEqual(
            refusal(await gymCmd(h, owner, gym, 'visit.review', payload)),
            invalid,
            JSON.stringify(payload),
          );
        assert.equal(
          sql(
            `select coalesce(review,'none') from private.gym_visit_meta where visit_id='${late.id}'`,
          ),
          'none',
        );
        for (const payload of [{ memberId: R.memberId }, { memberId: R.memberId, cause: null }])
          assert.deepEqual(
            refusal(await gymCmd(h, owner, gym, 'visit.rebuild', payload)),
            invalid,
            JSON.stringify(payload),
          );
        const rc = {
          visitId: randomUUID(),
          memberId: R.memberId,
          originalOperationId: randomUUID(),
          originalActorId: desk.id,
          occurredAt: hoursAgo(3),
        };
        for (const patch of [{}, { decision: null }, { decision: 'maybe' }])
          assert.deepEqual(
            refusal(await reconcile(owner, { ...rc, ...patch })),
            invalid,
            JSON.stringify(patch),
          );
        assert.equal(reconciliations(), before.rec, 'no operation was burned');
        assert.equal(sql('select count(*) from private.gym_visit_eligibility'), before.versions);
        const noon = noonOn(today(-9));
        const row = {
          externalEventId: 'K-1',
          memberNumber: numberOf(R.memberId),
          occurredAt: noon,
        };
        const bad = [
          { memberNumber: row.memberNumber, occurredAt: noon },
          { externalEventId: 'K-2', occurredAt: noon },
          { externalEventId: 'K-3', memberNumber: row.memberNumber },
          { ...row, externalEventId: 'has space' },
          { ...row, externalEventId: null },
        ];
        const preview = ok(await importPreview(h, owner, gym, 'door-9', bad), 'preview');
        assert.deepEqual(
          preview.rows.map((r) => r.status),
          bad.map(() => 'invalid_row'),
        );
        assert.equal(preview.counts.invalidRow, bad.length);
        const committed = ok(
          await gymCmd(h, owner, gym, 'visit.import', { deviceId: 'door-9', rows: bad }),
          'commit',
        );
        assert.deepEqual(committed, {
          created: 0,
          counted: 0,
          duplicateEvents: 0,
          unknownMembers: 0,
          invalid: bad.length,
        });
        assert.equal(
          refusal(await gymCmd(h, owner, gym, 'visit.import', { deviceId: 'door-9' })).status,
          422,
        );
        assert.equal(refusal(await importPreview(h, owner, gym, 'door-9', [])).status, 422);
        assert.deepEqual(refusal(await record(owner, R.memberId, { surprise: 1 })), invalid);
        assert.equal(visitRows(R.memberId), 1);
      },
    );
    await check(
      "an owner's own gym still answers 404 for another gym's member, visit and operation ids, and says nothing about them",
      async () => {
        const foreignMember = await addMember(h, gymB, otherOwner, 'Foreign member');
        const foreignVisit = randomUUID();
        ok(
          await gymCmd(h, otherOwner, gymB, 'visit.record', {
            memberId: foreignMember,
            visitId: foreignVisit,
            occurredAt: hoursAgo(1),
          }),
          'gym B visit',
        );
        const rows = Number(sql(`select count(*) from public.gym_visits where gym_id='${gym}'`));
        assert.equal(
          (await record(owner, foreignMember)).status,
          404,
          'visit.record with a foreign member',
        );
        assert.equal(
          (await reviewCmd(owner, foreignVisit, 'reject')).status,
          404,
          'visit.review with a foreign visit',
        );
        assert.equal(
          (
            await gymCmd(h, owner, gym, 'visit.rebuild', {
              memberId: foreignMember,
              cause: 'age_correction',
            })
          ).status,
          404,
          'visit.rebuild with a foreign member',
        );
        const body = {
          visitId: foreignVisit,
          memberId: staffL.memberId,
          originalOperationId: randomUUID(),
          originalActorId: desk.id,
          occurredAt: hoursAgo(3),
          decision: 'accept',
        };
        assert.equal(
          (await reconcile(owner, body)).status,
          404,
          'visit.reconcile with a foreign visit',
        );
        assert.equal(
          Number(sql(`select count(*) from public.gym_visits where gym_id='${gym}'`)),
          rows,
        );
      },
    );
  } finally {
    const problems = await purgeGyms(h, gyms, options);
    if (problems.length) throw new Error(`Fixture cleanup needs attention: ${problems.join('; ')}`);
  }
}

export const main = (options) => runSuite('gym visit history', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
