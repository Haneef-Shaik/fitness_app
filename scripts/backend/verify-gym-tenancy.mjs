import assert from 'node:assert/strict';
import { memberCommand, MEMBER_COMMAND_PATH } from './member-writes.mjs';
import { randomUUID } from 'node:crypto';
import {
  LOCAL_API_URL,
  REPO_ROOT,
  invokedDirectly,
  localDatabase,
  psqlFailure,
} from './local-stack.mjs';
import { brief, runSuite } from './identity-harness.mjs';
import { applyOk, operation as planOperation } from './plans-harness.mjs';
import { importCmd, lifecycleCmd } from './g17-fixtures.mjs';
import {
  PERMISSIONS,
  activeAccount,
  addMember,
  adminCmd,
  createGym,
  freezeCmd,
  gate,
  grantRole,
  gymCmd,
  jobCmd,
  linkMember,
  message,
  noticeVersions,
  ok,
  purgeGyms,
  revision,
  rpcArgs,
  seedLedger,
  today,
} from './gym-fixtures.mjs';

// G16.api boxes 1 and 3 (PRD 12.1, 16.1, 22.1; AC09): another gym's ID answers 404 on every route, no staff role reads or
// writes a member's private health data, a retired trainer role is refused, and every gym table and RPC answers each role
// as packages/domain/fixtures/gym-permissions.v1.json says. The check names are the inventory in the handoff. Every
// account and gym is synthetic and removed here.

const PERSONAL = [
  'body_entries',
  'goals',
  'nutrition_targets',
  'workout_sessions',
  'performed_sets',
  'workout_revisions',
  'mutation_outcomes',
  'meal_items',
  'schedule_occurrences',
  'programme_schedules',
  'programmes',
  'foods',
  'exercises',
  'consent_events',
];
const SEEDED = [
  'body_entries',
  'goals',
  'nutrition_targets',
  'workout_sessions',
  'performed_sets',
  'workout_revisions',
  'mutation_outcomes',
];
const identity = (table, row) => (table === 'gym_roles' ? row.user_id : row.id);

/** Personal rows for the linked member, made with the member's own token: the control the staff reads are compared with. */
async function seedPersonal(h, member) {
  const date = today();
  const body = await h.call(MEMBER_COMMAND_PATH, {
    method: 'POST',
    token: member.token,
    body: memberCommand('body_entries', {
      id: randomUUID(),
      owner_id: member.id,
      measured_at: new Date().toISOString(),
      local_date: date,
      timezone: 'Asia/Kolkata',
      weight_kg: 80,
    }),
  });
  ok(body, 'body entry');
  // Targets are written through the member command (MB-5 closed direct writes), so the control row exists the supported way.
  const targetId = randomUUID();
  await applyOk(
    h,
    member,
    planOperation(member, 'target.save', targetId, 0, {
      target: {
        id: targetId,
        effectiveDate: date,
        kcal: 2200,
        protein: 150,
        carbs: null,
        fat: null,
        fibre: null,
        method: 'manual',
      },
      replace: false,
      confirmBackdate: false,
    }),
  );
  ok(
    await h.call(MEMBER_COMMAND_PATH, {
      method: 'POST',
      token: member.token,
      body: memberCommand('goals', {
        id: randomUUID(),
        owner_id: member.id,
        name: 'Fixture goal',
        goal_type: 'loss',
        metric: 'weight',
        baseline: 80,
        baseline_cutoff: new Date().toISOString(),
        start_date: date,
        target: 75,
      }),
    }),
    'goal',
  );
  const row = (
    await h.call('/rest/v1/exercises?id=eq.20000000-0000-4000-8000-000000000001', {
      token: member.token,
    })
  ).data[0];
  assert.ok(row, 'the development exercise catalogue is seeded');
  const exercise = {
    id: row.id,
    version: row.version,
    name: row.name,
    type: row.logging_type,
    loadBasis: row.load_basis,
    multiplier: row.multiplier,
    equipment: row.equipment,
    primaryMuscles: row.primary_muscles,
    secondaryMuscles: row.secondary_muscles,
    instructions: row.instructions,
    aliases: row.aliases,
    ownerId: row.owner_id,
    archived: row.archived,
  };
  const sid = randomUUID();
  const iid = randomUUID();
  const now = new Date().toISOString();
  const session = {
    id: sid,
    ownerId: member.id,
    name: 'Fixture workout',
    programmeId: null,
    dayId: null,
    occurrenceId: null,
    status: 'in_progress',
    startedAt: now,
    localDate: date,
    timezone: 'Asia/Kolkata',
    sets: [],
    instances: [{ id: iid, exercise, prescription: null, skipped: false }],
    pauses: [],
    notes: '',
    revision: 1,
  };
  const operation = (kind, baseRevision, payload) => ({
    id: randomUUID(),
    ownerId: member.id,
    entityId: sid,
    kind,
    baseRevision,
    payload,
    dependencies: [],
  });
  ok(
    await h.rpc(
      'apply_operation_v1',
      { p_operation: operation('session.create', 0, { session }) },
      member.token,
    ),
    'session.create',
  );
  const log = operation('set.commit', 1, {});
  log.payload = {
    set: {
      id: randomUUID(),
      mutationId: log.id,
      instanceId: iid,
      reps: 8,
      loadKg: 80,
      durationSeconds: null,
      distanceMetres: null,
      rpe: null,
      rir: null,
      type: 'working',
      notes: '',
      performedAt: now,
      deletedAt: null,
    },
  };
  ok(await h.rpc('apply_operation_v1', { p_operation: log }, member.token), 'set.commit');
  return { sid, operation };
}

/** The payload each kind takes in a permission check. Where the role check comes first, the input is invalid, so an allowed role gets a rule error and a refused role gets 403, with nothing written. */
function stub(surface, kind, ctx) {
  const { gym, mid, rev, ledger } = ctx;
  const base = { memberId: mid, expectedRevision: rev };
  const table = {
    gym_command_v1: {
      'member.save': {
        ...base,
        name: 'Stub',
        ageStatus: 'minor',
        joinedOn: today(-3),
        noticeVersion: 'dev',
      },
      'member.archive': { ...base, archived: false },
      'plan.save': {
        planId: ledger.planId,
        baseVersion: 99,
        code: 'MONTH',
        name: 'Stub',
        durationValue: 1,
        durationUnit: 'months',
        feePaise: 1,
      },
      'membership.issue': {
        ...base,
        planId: randomUUID(),
        planVersion: 1,
        membershipId: randomUUID(),
        startsOn: today(400),
      },
      'membership.cancel': {
        ...base,
        membershipId: ledger.membershipId,
        membershipRevision: 1,
        effectiveDate: today(),
        reason: '',
      },
      'payment.record': {
        ...base,
        paymentId: randomUUID(),
        amountPaise: 0,
        method: 'cash',
        receivedAt: new Date().toISOString(),
        reference: '',
      },
      'credit.apply': { ...base },
      'charge.waive': { ...base, chargeId: ledger.chargeId, amountPaise: 0, reason: 'stub' },
      'payment.refund': {
        ...base,
        paymentId: ledger.paymentId,
        amountPaise: 0,
        principalStartPaise: 0,
        reason: 'stub',
      },
      'payment.reverse': {
        ...base,
        paymentId: ledger.paymentId,
        amountPaise: 0,
        principalStartPaise: 0,
        reason: 'stub',
      },
      'visit.record': {
        memberId: mid,
        visitId: randomUUID(),
        occurredAt: new Date(Date.now() + 86_400_000).toISOString(),
      },
      'visit.review': { visitId: ledger.visitId, decision: 'accept' },
      'visit.rebuild': { memberId: mid, cause: 'age_correction' },
      'visit.reconcile': {
        visitId: randomUUID(),
        memberId: mid,
        originalOperationId: randomUUID(),
        originalActorId: randomUUID(),
        occurredAt: new Date().toISOString(),
        decision: 'accept',
      },
      'visit.import': { deviceId: 'stub-device', rows: [] },
      'finance.group': { groupId: randomUUID(), reason: 'stub', members: [], steps: [] },
      'request.prepare': { ...base, type: 'membership.issue', reason: 'stub' },
      'request.approve': { requestId: randomUUID(), previewHash: 'stub' },
      'request.reject': { requestId: randomUUID(), reason: 'stub' },
      'request.cancel': { requestId: randomUUID(), reason: 'stub' },
    },
    gym_import_command_v1: {
      'import.preview': { batchId: randomUUID(), mode: 'create', rows: [] },
      'import.commit': { batchId: randomUUID(), selectedRows: [], previewHash: 'stub' },
    },
    gym_lifecycle_command_v1: {
      'export.request': {},
      'offboard.confirm': { previewHash: 'stub' },
      'close.confirm': {},
      'erasure.request': { memberId: mid, reason: 'stub' },
    },
    freeze_command_v1: {
      request: {
        memberId: mid,
        freezeId: randomUUID(),
        membershipId: ledger.membershipId,
        startsOn: today(1),
        endsOn: today(2),
        reason: '',
      },
      approve: { memberId: mid, freezeId: ledger.freezeId, previewHash: 'stub' },
      reject: { memberId: mid, freezeId: ledger.freezeId, requestRevision: 999, reason: 'stub' },
      unfreeze: {
        memberId: mid,
        freezeId: ledger.freezeId,
        returnOn: today(),
        reason: 'stub',
        previewHash: 'stub',
      },
    },
    freeze_preview_v1: {
      approve: { memberId: mid, freezeId: ledger.freezeId, shiftRenewals: false },
      unfreeze: { memberId: mid, freezeId: ledger.freezeId, returnOn: today() },
    },
    gym_admin_command_v1: {
      'staff.invite': {
        inviteId: randomUUID(),
        email: `stub-${randomUUID()}@example.invalid`,
        role: 'trainer',
      },
      'staff.invite_revoke': { inviteId: randomUUID() },
      'staff.change_role': { userId: randomUUID(), role: 'front_desk', expectedRevision: 1 },
      'staff.revoke': { userId: randomUUID(), expectedRevision: 1 },
      'staff.transfer_owner': { toUserId: randomUUID() },
      'gym.update': { expectedRevision: 999 },
    },
    gym_job_enqueue_v1: Object.fromEntries(
      Object.keys(PERMISSIONS.commands.gym_job_enqueue_v1).map((jobKind) => [jobKind, {}]),
    ),
  };
  const found = table[surface]?.[kind];
  assert.ok(found, `no stub for ${surface} ${kind}`);
  return { gym, found };
}

function send(h, user, surface, kind, ctx) {
  const { gym, found } = stub(surface, kind, ctx);
  if (surface === 'gym_command_v1') return gymCmd(h, user, gym, kind, found);
  if (surface === 'freeze_command_v1') return freezeCmd(h, user, gym, kind, found);
  if (surface === 'freeze_preview_v1')
    return freezeCmd(h, user, gym, kind, found, { preview: true });
  if (surface === 'gym_admin_command_v1') return adminCmd(h, user, gym, kind, found);
  if (surface === 'gym_import_command_v1') return importCmd(h, user, gym, kind, found);
  if (surface === 'gym_lifecycle_command_v1') return lifecycleCmd(h, user, gym, kind, found);
  return jobCmd(h, user, gym, kind, found);
}

export async function suite({ h, check, target, options }) {
  const notices = await noticeVersions(h);
  const gyms = [];
  try {
    const make = (label) => activeAccount(h, label, notices);
    const [ownerA, managerA, deskA, ownerB, managerB, deskB, member, outsider] = await Promise.all(
      ['ownerA', 'managerA', 'deskA', 'ownerB', 'managerB', 'deskB', 'member', 'outsider'].map(
        make,
      ),
    );
    const gymA = await createGym(h, ownerA, gyms);
    const gymB = await createGym(h, ownerB, gyms);
    await grantRole(h, gymA, managerA, 'manager');
    await grantRole(h, gymA, deskA, 'front_desk');
    await grantRole(h, gymB, managerB, 'manager');
    await grantRole(h, gymB, deskB, 'front_desk');
    const mA = await addMember(h, gymA, ownerA, 'Linked member');
    const mA2 = await addMember(h, gymA, ownerA, 'Other member');
    const mB = await addMember(h, gymB, ownerB, 'Member of B');
    await linkMember(h, mA, member);
    const ledger = await seedLedger(h, gymA, ownerA, mA);
    const ledger2 = await seedLedger(h, gymA, ownerA, mA2, ledger.planId);
    const ledgerB = await seedLedger(h, gymB, ownerB, mB);
    const invite = ok(
      await h.call('/rest/v1/gym_staff_invites', {
        method: 'POST',
        admin: true,
        body: {
          id: randomUUID(),
          gym_id: gymA,
          email: 'fixture-invite@example.invalid',
          role: 'front_desk',
          invited_by: ownerA.id,
          expires_at: new Date(Date.now() + 86_400_000).toISOString(),
        },
      }),
      'invite fixture',
    );
    assert.ok(invite);
    const personal = await seedPersonal(h, member);
    const staff = { owner: ownerA, manager: managerA, front_desk: deskA };
    const roleUsers = { ...staff, member };
    const foreign = {
      'owner of another gym': ownerB,
      'manager of another gym': managerB,
      'front desk of another gym': deskB,
      'signed-in outsider': outsider,
    };
    const admin = (path, options = {}) => h.call(path, { admin: true, ...options });
    // One row in each G17.api gym table, so that "none" for a role proves a policy and not an empty table.
    ok(
      await admin('/rest/v1/gym_requests', {
        method: 'POST',
        body: {
          id: randomUUID(),
          gym_id: gymA,
          member_id: mA,
          type: 'membership.issue',
          plan_id: ledger.planId,
          plan_version: ledger.planVersion,
          starts_on: today(10),
          reason: 'Fixture request',
          requested_by: deskA.id,
        },
      }),
      'request fixture',
    );
    ok(
      await admin('/rest/v1/gym_correction_groups', {
        method: 'POST',
        body: {
          id: randomUUID(),
          gym_id: gymA,
          reason: 'Fixture group',
          links: [],
          actor_id: ownerA.id,
        },
      }),
      'group fixture',
    );
    ok(
      await admin('/rest/v1/gym_import_batches', {
        method: 'POST',
        body: {
          id: randomUUID(),
          gym_id: gymA,
          created_by: ownerA.id,
          mode: 'create',
          row_count: 1,
          valid_count: 1,
          error_count: 0,
          duplicate_count: 0,
          update_count: 0,
          preview_hash: 'fixture',
          rows: [],
        },
      }),
      'batch fixture',
    );
    const context = async (gym, mid, led) => ({
      gym,
      mid,
      ledger: led,
      rev: await revision(h, mid),
    });
    const counts = async (gym) =>
      Object.fromEntries(
        await Promise.all(
          Object.keys(PERMISSIONS.tables)
            .filter((t) => t !== 'gyms')
            .map(async (t) => [
              t,
              (await admin(`/rest/v1/${t}?gym_id=eq.${gym}&select=gym_id`)).data.length,
            ]),
        ),
      );

    // ---- Box 1: a foreign tenant ID answers 404 on every route, and nothing changes ----
    const before = await counts(gymA);
    const surfaces = [
      'gym_command_v1',
      'freeze_command_v1',
      'freeze_preview_v1',
      'gym_admin_command_v1',
      'gym_job_enqueue_v1',
      'gym_import_command_v1',
      'gym_lifecycle_command_v1',
    ];
    for (const [who, user] of Object.entries(foreign)) {
      for (const surface of surfaces) {
        await check(
          `AC09 cross-tenant: ${who} gets 404 from every ${surface} kind on another gym`,
          async () => {
            const ctx = await context(gymA, mA, ledger);
            for (const kind of Object.keys(PERMISSIONS.commands[surface])) {
              const out = await send(h, user, surface, kind, ctx);
              assert.equal(out.status, 404, `${kind}: ${brief(out)} ${message(out)}`);
              assert.match(message(out), /Gym record not found/, kind);
            }
          },
        );
      }
      await check(
        `AC09 cross-tenant: ${who} gets 404 from every gym read RPC on another gym`,
        async () => {
          const reads = [
            ['gym_account_v1', { p_gym: gymA, p_member: mA }],
            ['gym_dashboard_v1', { p_gym: gymA }],
            ['gym_staff_list_v1', { p_gym: gymA }],
            ['gym_jobs_v1', { p_gym: gymA }],
            ['gym_job_get_v1', { p_gym: gymA, p_job: randomUUID() }],
            ['gym_register_v1', { p_gym: gymA, p_query: {} }],
            ['gym_import_get_v1', { p_gym: gymA, p_batch: randomUUID() }],
            ['gym_request_preview_v1', { p_gym: gymA, p_request: randomUUID() }],
            ['gym_export_list_v1', { p_gym: gymA }],
            ['gym_export_get_v1', { p_gym: gymA, p_export: randomUUID() }],
            ['gym_export_file_v1', { p_gym: gymA, p_export: randomUUID(), p_file: 'gyms.csv' }],
            ['gym_offboard_preview_v1', { p_gym: gymA }],
            ['gym_poster_v1', { p_gym: gymA }],
            ['gym_visits_v1', { p_gym: gymA }],
            ['gym_my_visits_v1', { p_gym: gymA }],
            ['gym_visit_import_preview_v1', { p_gym: gymA, p_device: 'stub', p_rows: [] }],
            // G21.api
            ['gym_programme_templates_v1', { p_gym: gymA }],
            ['gym_programme_template_v1', { p_gym: gymA, p_template: randomUUID() }],
            ['gym_offers_v1', { p_gym: gymA }],
            [
              'gym_offer_preview_staff_v1',
              { p_gym: gymA, p_member: randomUUID(), p_template: randomUUID(), p_version: 1 },
            ],
          ];
          for (const [name, args] of reads) {
            const out = await h.rpc(name, args, user.token);
            assert.equal(out.status, 404, `${name}: ${brief(out)} ${message(out)}`);
          }
        },
      );
      await check(
        `AC09 cross-tenant: ${who} reads no row of another gym from any gym table`,
        async () => {
          for (const table of Object.keys(PERMISSIONS.tables)) {
            const out = await h.call(
              `/rest/v1/${table}?${table === 'gyms' ? 'id' : 'gym_id'}=eq.${gymA}&select=*`,
              { token: user.token },
            );
            assert.ok(
              !out.ok || (Array.isArray(out.data) && out.data.length === 0),
              `${table}: ${brief(out)}`,
            );
          }
        },
      );
    }
    await check(
      'AC09 cross-tenant: nothing in the gym changed after every foreign request',
      async () => {
        assert.deepEqual(await counts(gymA), before);
      },
    );
    await check(
      "AC09 cross-tenant: foreign child IDs under the caller's own gym answer 404, never 409 or a key collision",
      async () => {
        const visit = (await admin(`/rest/v1/gym_visits?gym_id=eq.${gymA}&select=id&limit=1`))
          .data[0].id;
        const planB = ledgerB.planId;
        const attempts = [
          gymCmd(h, ownerB, gymB, 'member.save', {
            memberId: mA,
            name: 'Takeover',
            ageStatus: 'adult',
            joinedOn: today(),
            noticeVersion: 'dev',
          }),
          gymCmd(h, ownerB, gymB, 'plan.save', {
            planId: ledger.planId,
            baseVersion: 1,
            code: 'X',
            name: 'Takeover',
            durationValue: 1,
            durationUnit: 'days',
            feePaise: 1,
          }),
          gymCmd(h, ownerB, gymB, 'membership.issue', {
            memberId: mB,
            expectedRevision: await revision(h, mB),
            planId: planB,
            planVersion: 1,
            membershipId: ledger.membershipId,
            startsOn: today(400),
          }),
          gymCmd(h, ownerB, gymB, 'payment.record', {
            memberId: mB,
            expectedRevision: await revision(h, mB),
            paymentId: ledger.paymentId,
            amountPaise: 1,
            method: 'cash',
            receivedAt: new Date().toISOString(),
          }),
          gymCmd(h, ownerB, gymB, 'visit.record', {
            memberId: mB,
            visitId: visit,
            occurredAt: new Date().toISOString(),
          }),
          gymCmd(h, ownerB, gymB, 'payment.refund', {
            memberId: mB,
            expectedRevision: await revision(h, mB),
            paymentId: ledger.paymentId,
            amountPaise: 1,
            principalStartPaise: 0,
            reason: 'x',
          }),
          gymCmd(h, ownerB, gymB, 'charge.waive', {
            memberId: mB,
            expectedRevision: await revision(h, mB),
            chargeId: ledger.chargeId,
            amountPaise: 1,
            reason: 'x',
          }),
          gymCmd(h, ownerB, gymA, 'gym.create', {
            code: 'TAKEOVER',
            name: 'Takeover',
            timezone: 'Asia/Kolkata',
          }),
          gymCmd(h, ownerB, gymB, 'member.archive', {
            memberId: mA,
            expectedRevision: 1,
            archived: true,
          }),
          freezeCmd(h, ownerB, gymB, 'request', {
            memberId: mB,
            freezeId: ledger.freezeId,
            membershipId: ledgerB.membershipId,
            startsOn: today(1),
            endsOn: today(2),
            reason: 'x',
          }),
          freezeCmd(h, ownerB, gymB, 'approve', { memberId: mA, freezeId: ledger.freezeId }),
        ];
        for (const out of await Promise.all(attempts)) {
          assert.equal(out.status, 404, `${brief(out)} ${message(out)}`);
          assert.doesNotMatch(
            JSON.stringify(out.data),
            /duplicate|constraint|already exists|violates/i,
          );
        }
        assert.deepEqual(await counts(gymA), before);
        const intact = (await admin(`/rest/v1/gym_members?id=eq.${mA}&select=name,archived,gym_id`))
          .data[0];
        assert.deepEqual(intact, { name: 'Linked member', archived: false, gym_id: gymA });
      },
    );
    await check(
      'AC09 cross-tenant: every gym table refuses client writes from staff of the gym and of another gym',
      async () => {
        for (const [who, user] of [
          ['owner', ownerA],
          ['other owner', ownerB],
        ]) {
          for (const table of Object.keys(PERMISSIONS.tables)) {
            for (const [method, path, body] of [
              ['POST', `/rest/v1/${table}`, {}],
              [
                'PATCH',
                `/rest/v1/${table}?${table === 'gyms' ? 'id' : 'gym_id'}=eq.${gymA}`,
                { revision: 99 },
              ],
              [
                'DELETE',
                `/rest/v1/${table}?${table === 'gyms' ? 'id' : 'gym_id'}=eq.${gymA}`,
                undefined,
              ],
            ]) {
              const out = await h.call(path, { method, token: user.token, body });
              assert.equal(out.ok, false, `${who} ${method} ${table}: ${brief(out)}`);
            }
          }
        }
        assert.deepEqual(await counts(gymA), before);
      },
    );
    await check('AC09 anonymous: every gym RPC refuses a caller with no session', async () => {
      const names = [
        ...Object.keys(PERMISSIONS.reads),
        ...surfaces,
        ...PERMISSIONS.anyActiveAccount,
        ...PERMISSIONS.serviceRoleOnly,
        // G19.api: the poster, check-in and visit routes also refuse a caller with no session.
        'gym_poster_command_v1',
        'gym_poster_v1',
        'gym_checkin_v1',
        'gym_visits_v1',
        'gym_my_visits_v1',
        'gym_visit_import_preview_v1',
        // G20.api: the retention routes and the two service-role sweeps also refuse a caller with no session.
        'gym_alert_command_v1',
        'gym_alert_precision_v1',
        'gym_calls_v1',
        'gym_coverage_v1',
        'gym_renewal_reminders_v1',
        'gym_alert_sweep_v1',
        'gym_renewal_sweep_v1',
        // G21.api: the offer routes also refuse a caller with no session.
        'gym_programme_command_v1',
        'gym_programme_templates_v1',
        'gym_programme_template_v1',
        'gym_offers_v1',
        'gym_offer_preview_staff_v1',
        // G22.api: the challenge, streak and referral routes also refuse a caller with no session.
        'gym_challenge_command_v1',
        'gym_challenge_member_v1',
        'gym_challenge_standings_v1',
        'gym_challenges_v1',
        'gym_my_referrals_v1',
        'gym_my_streak_v1',
        'gym_referral_command_v1',
        'gym_referrals_v1',
      ];
      for (const name of names) {
        const out = await h.rpc(name, rpcArgs(name));
        assert.ok([401, 403].includes(out.status), `${name}: ${brief(out)}`);
      }
      for (const table of Object.keys(PERMISSIONS.tables)) {
        const out = await h.call(`/rest/v1/${table}?select=*`);
        assert.ok(!out.ok || out.data.length === 0, `${table} (anon): ${brief(out)}`);
      }
    });
    await check('AC09 signed-in callers cannot call the service-role worker RPCs', async () => {
      for (const name of PERMISSIONS.serviceRoleOnly) {
        for (const user of [ownerA, outsider]) {
          const out = await h.rpc(name, rpcArgs(name), user.token);
          assert.ok([401, 403].includes(out.status), `${name}: ${brief(out)}`);
        }
      }
    });

    // ---- Box 1: no staff role reads or writes private health data (AC09, PRD 16.1) ----
    await check(
      'AC09 privacy control: the member reads their own personal rows in every seeded table',
      async () => {
        for (const table of SEEDED) {
          const out = await h.call(`/rest/v1/${table}?owner_id=eq.${member.id}&select=id`, {
            token: member.token,
          });
          assert.ok(out.ok && out.data.length >= 1, `${table}: ${brief(out)}`);
        }
      },
    );
    for (const [role, user] of Object.entries(staff)) {
      await check(
        `AC09 privacy: ${role} of the member's own gym reads no personal row of the member`,
        async () => {
          for (const table of PERSONAL) {
            for (const filter of [`owner_id=eq.${member.id}`, '']) {
              const out = await h.call(`/rest/v1/${table}?select=*${filter ? `&${filter}` : ''}`, {
                token: user.token,
              });
              assert.equal(out.ok, true, `${table}: ${brief(out)}`);
              assert.ok(
                out.data.every((row) => row.owner_id !== member.id),
                `${table} leaked a member row to ${role}`,
              );
            }
          }
          const profile = await h.call(`/rest/v1/profiles?id=eq.${member.id}&select=id`, {
            token: user.token,
          });
          assert.deepEqual(profile.data, []);
        },
      );
      await check(
        `AC09 privacy: ${role} cannot write, change or delete the member's personal rows`,
        async () => {
          const forged = await h.call('/rest/v1/body_entries', {
            method: 'POST',
            token: user.token,
            body: {
              id: randomUUID(),
              owner_id: member.id,
              measured_at: new Date().toISOString(),
              local_date: today(),
              timezone: 'Asia/Kolkata',
              weight_kg: 1,
            },
          });
          assert.equal(
            forged.ok,
            false,
            'a staff member must not write a measurement for a member',
          );
          const goal = await h.call(`/rest/v1/goals?owner_id=eq.${member.id}`, {
            method: 'PATCH',
            token: user.token,
            body: { name: 'Changed by staff' },
          });
          assert.ok(!goal.ok || goal.data.length === 0);
          for (const table of ['body_entries', 'goals', 'nutrition_targets']) {
            const gone = await h.call(`/rest/v1/${table}?owner_id=eq.${member.id}`, {
              method: 'DELETE',
              token: user.token,
            });
            assert.ok(!gone.ok || gone.data.length === 0, `${table}: ${brief(gone)}`);
          }
          const operation = personal.operation('session.finish', 2, {
            status: 'completed',
            endedAt: new Date().toISOString(),
            notes: '',
          });
          const out = await h.rpc('apply_operation_v1', { p_operation: operation }, user.token);
          assert.equal(out.ok, false, "staff cannot apply an operation to a member's session");
          const own = await h.call(
            `/rest/v1/workout_sessions?id=eq.${personal.sid}&select=status,name`,
            { token: member.token },
          );
          assert.deepEqual(own.data, [{ status: 'in_progress', name: 'Fixture workout' }]);
          const entries = await h.call(
            `/rest/v1/body_entries?owner_id=eq.${member.id}&select=weight_kg`,
            { token: member.token },
          );
          assert.deepEqual(entries.data, [{ weight_kg: 80 }]);
          const goals = await h.call(`/rest/v1/goals?owner_id=eq.${member.id}&select=name`, {
            token: member.token,
          });
          assert.deepEqual(goals.data, [{ name: 'Fixture goal' }]);
        },
      );
      await check(
        `AC09 privacy: ${role}'s own personal rows stay invisible to the other staff of the gym`,
        async () => {
          const mine = await h.call(MEMBER_COMMAND_PATH, {
            method: 'POST',
            token: user.token,
            body: memberCommand('body_entries', {
              id: randomUUID(),
              owner_id: user.id,
              measured_at: new Date().toISOString(),
              local_date: today(),
              timezone: 'Asia/Kolkata',
              weight_kg: 70,
            }),
          });
          assert.equal(mine.ok, true, brief(mine));
          for (const other of Object.values(staff).filter((u) => u !== user)) {
            const out = await h.call(`/rest/v1/body_entries?owner_id=eq.${user.id}`, {
              token: other.token,
            });
            assert.deepEqual(out.data, []);
          }
          await admin(`/rest/v1/body_entries?owner_id=eq.${user.id}`, { method: 'DELETE' });
        },
      );
    }
    for (const [role, user] of Object.entries(staff)) {
      await check(
        `AC09 privacy: a legacy sharing or assignment flag in a gym request is refused for ${role}`,
        async () => {
          const flagged = [
            { shareHealth: true },
            { healthSharing: { enabled: true } },
            { trainerId: randomUUID() },
            { assignedTrainer: randomUUID() },
            { nested: { deeper: [{ trainerAssignment: 'x' }] } },
          ];
          for (const flag of flagged) {
            const out = await gymCmd(h, user, gymA, 'member.save', {
              memberId: mA,
              expectedRevision: await revision(h, mA),
              name: 'Flagged',
              ageStatus: 'adult',
              joinedOn: today(-3),
              noticeVersion: 'dev',
              ...flag,
            });
            assert.equal(out.status, 403, `${JSON.stringify(flag)}: ${brief(out)}`);
            assert.equal(
              (
                await freezeCmd(
                  h,
                  user,
                  gymA,
                  'request',
                  {
                    memberId: mA,
                    freezeId: randomUUID(),
                    membershipId: ledger.membershipId,
                    startsOn: today(1),
                    endsOn: today(2),
                    reason: 'x',
                    ...flag,
                  },
                  { preview: false },
                )
              ).status,
              403,
            );
          }
          const name = (await admin(`/rest/v1/gym_members?id=eq.${mA}&select=name`)).data[0].name;
          assert.equal(name, 'Linked member');
        },
      );
      await check(
        `AC09 privacy: ${role} has no gym operation that reads or writes health data`,
        async () => {
          for (const kind of [
            'health.read',
            'session.read',
            'body.read',
            'measurement.write',
            'trainer.assign',
            'member.health',
            'goal.read',
            'food.read',
          ]) {
            const out = await gymCmd(h, user, gymA, kind, {
              memberId: mA,
              expectedRevision: await revision(h, mA),
            });
            assert.equal(out.ok, false, kind);
            assert.ok([400, 403].includes(out.status), `${kind}: ${brief(out)}`);
            assert.doesNotMatch(
              JSON.stringify(out.data ?? ''),
              /weight_kg|workout|calories|goal_type/,
            );
          }
        },
      );
    }
    await check(
      'AC09 privacy: the account read model returns only gym-owned keys, for every role that may read it',
      async () => {
        const memberAllowed = [
          'adjustments',
          'allocations',
          'balance',
          'charges',
          'freezes',
          'member',
          'memberships',
          'payments',
          'principal',
          'receipts',
          'visits',
        ];
        // Staff also see the register's own requests and the credit label (PRD 12.2, 13.4); a linked member sees neither.
        const staffAllowed = [...memberAllowed, 'creditLabel', 'requests'].sort();
        const memberKeys = [
          'age_status',
          'archived',
          'email',
          'external_id',
          'gym_id',
          'id',
          'joined_on',
          'linked_user_id',
          'created_at',
          'name',
          'notes',
          'notice_version',
          'number',
          'phone',
          'revision',
          'tags',
          'updated_at',
        ];
        // Staff-only notes, tags and the external ID never reach a linked member through the account read (003 section 6, QA-1 F-2).
        const staffOnly = ['notes', 'tags', 'external_id'];
        for (const [role, user] of Object.entries(roleUsers)) {
          const out = ok(
            await h.rpc('gym_account_v1', { p_gym: gymA, p_member: mA }, user.token),
            `account as ${role}`,
          );
          assert.deepEqual(
            Object.keys(out).sort(),
            role === 'member' ? memberAllowed : staffAllowed,
            role,
          );
          assert.deepEqual(
            Object.keys(out.member).sort(),
            memberKeys.filter((k) => role !== 'member' || !staffOnly.includes(k)).sort(),
            role,
          );
        }
      },
    );
    await check(
      'AC09 privacy: no policy outside the gym tables, and none on storage objects, mentions a gym role or gym table',
      async () => {
        const db = localDatabase({
          projectDir: options.projectDir ?? REPO_ROOT,
          expectedApiUrl: options.expectedApiUrl ?? LOCAL_API_URL,
        });
        const out = db.psql([
          '-At',
          '-c',
          "select polrelid::regclass::text||'.'||polname from pg_policy where polrelid::regclass::text !~ '^(public\\.)?gyms?(_|$)' and (coalesce(pg_get_expr(polqual,polrelid),'')||coalesce(pg_get_expr(polwithcheck,polrelid),'')) ~* '(gym_role|gym_scope|gym_record_access|gym_members|gym_roles|gym_staff|private\\.gym)'",
        ]);
        assert.equal(out.status, 0, psqlFailure(out));
        assert.equal(out.stdout.trim(), '');
        const functions = db.psql([
          '-At',
          '-c',
          "select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and p.proname ~ '^(gym_|freeze_|job_|assert_gym|guard_gym)' and p.prosrc ~* 'public\\.(body_entries|goals|workout_sessions|performed_sets|workout_revisions|meal_items|nutrition_targets|schedule_occurrences|programme_schedules|programmes|mutation_outcomes|foods|exercises|consent_events)\\y'",
        ]);
        assert.equal(functions.status, 0, psqlFailure(functions));
        // G21.api: two functions are named in the allow-list, each for a reason that verify-gym-offer-privacy.mjs and its mutation
        // checks pin down. gym_template_rx reads only catalogue exercises (owner_id is null), never a member's rows; gym_offer_accept
        // is the MEMBER's own acceptance, writing the one private copy into that member's own programmes, and no staff route reaches it.
        // Pinned by full signature: another function of the same name (an overload) is not exempt.
        const G21_ALLOWED = new Set([
          'private.gym_template_rx(jsonb)',
          'private.gym_offer_accept(uuid)',
        ]);
        const unexpected = functions.stdout
          .split('\n')
          .map((line) => line.trim())
          .filter((line) => line && !G21_ALLOWED.has(line));
        assert.deepEqual(unexpected, [], 'a gym function reads a personal table');
        // The exemption is per table as well as per name: each may touch its one table, and none of the others.
        const PERSONAL = [
          'body_entries',
          'goals',
          'workout_sessions',
          'performed_sets',
          'workout_revisions',
          'meal_items',
          'nutrition_targets',
          'schedule_occurrences',
          'programme_schedules',
          'programmes',
          'mutation_outcomes',
          'foods',
          'exercises',
          'consent_events',
        ];
        for (const [fn, own] of [
          ['gym_template_rx', 'exercises'],
          ['gym_offer_accept', 'programmes'],
        ]) {
          const others = PERSONAL.filter((table) => table !== own).join('|');
          const probe = db.psql([
            '-At',
            '-c',
            `select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname='${fn}' and p.prosrc ~* 'public\\.(${others})\\y'`,
          ]);
          assert.equal(probe.status, 0, psqlFailure(probe));
          assert.equal(probe.stdout.trim(), '0', `${fn} reads a personal table other than ${own}`);
        }
        const profiles = db.psql([
          '-At',
          '-c',
          "select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and p.proname ~ '^(gym_|freeze_|job_|assert_gym|guard_gym)' and p.prosrc ~* 'public\\.profiles\\y' order by 1",
        ]);
        assert.equal(profiles.status, 0, psqlFailure(profiles));
        assert.deepEqual(
          profiles.stdout.trim().split('\n'),
          [
            'gym_invite_claim',
            'gym_join_account_ok',
            'gym_join_request',
            'gym_role_of',
            'gym_staff_list',
          ],
          // G18.join: gym_join_request reads only the caller's own birth date and time zone (the same adult check). gym_join_account_ok is
          // called by the confirmation and returns one boolean (active, adult, confirmed) about the requester: no name, date or other field leaves it.
          // gym_invite_claim runs as the claiming member and reads only that caller's own date of birth and time zone (the adult check, AC23); no staff-callable route reaches it.
          "only the staff list (display names), the worker role check (account status) and the member's own claim (their own birth date, for the adult check) read profiles",
        );
      },
    );
    await check(
      'AC09 retired trainer role: the staff API answers 422 and the table refuses the value',
      async () => {
        for (const role of ['trainer', 'owner', 'platform_operator', '', null]) {
          const out = await adminCmd(h, ownerA, gymA, 'staff.invite', {
            inviteId: randomUUID(),
            email: `trainer-${randomUUID()}@example.invalid`,
            role,
          });
          assert.equal(out.status, 422, `${role}: ${brief(out)} ${message(out)}`);
        }
        assert.match(
          message(
            await adminCmd(h, ownerA, gymA, 'staff.invite', {
              inviteId: randomUUID(),
              email: 'trainer@example.invalid',
              role: 'trainer',
            }),
          ),
          /trainer role is retired/,
        );
        for (const role of ['trainer', 'platform_operator', 'admin']) {
          const direct = await admin('/rest/v1/gym_roles', {
            method: 'POST',
            body: { gym_id: gymA, user_id: outsider.id, role },
          });
          assert.equal(direct.ok, false, role);
          const invited = await admin('/rest/v1/gym_staff_invites', {
            method: 'POST',
            body: {
              id: randomUUID(),
              gym_id: gymA,
              email: 'x@example.invalid',
              role,
              invited_by: ownerA.id,
              expires_at: new Date(Date.now() + 1000).toISOString(),
            },
          });
          assert.equal(invited.ok, false, role);
        }
        const rows = await admin(`/rest/v1/gym_roles?gym_id=eq.${gymA}&select=role`);
        assert.ok(rows.data.every((row) => PERMISSIONS.roleValues.includes(row.role)));
      },
    );
    await check(
      'AC09 the gym tables and RPCs in the catalog are all in the permission fixture',
      async () => {
        const db = localDatabase({
          projectDir: options.projectDir ?? REPO_ROOT,
          expectedApiUrl: options.expectedApiUrl ?? LOCAL_API_URL,
        });
        const tables = db.psql([
          '-At',
          '-c',
          "select table_name from information_schema.tables where table_schema='public' and table_name ~ '^gyms?(_.*)?$' order by 1",
        ]);
        assert.equal(tables.status, 0, psqlFailure(tables));
        assert.deepEqual(
          tables.stdout.trim().split('\n').sort(),
          Object.keys(PERMISSIONS.tables).sort(),
        );
        const functions = db.psql([
          '-At',
          '-c',
          "select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname ~ '^(gym_|freeze_|job_)' order by 1",
        ]);
        assert.equal(functions.status, 0, psqlFailure(functions));
        const listed = [
          ...Object.keys(PERMISSIONS.commands),
          ...Object.keys(PERMISSIONS.reads),
          ...PERMISSIONS.anyActiveAccount,
          ...PERMISSIONS.serviceRoleOnly,
        ].filter((name, i, all) => all.indexOf(name) === i);
        // Covered by their own per-role checks: the invite and message routes in verify-gym-link.mjs and verify-gym-messages.mjs (G18.api).
        const extra = [
          'gym_account_v1',
          'gym_dashboard_v1',
          'gym_staff_list_v1',
          'gym_invite_command_v1',
          'gym_invite_preview_staff_v1',
          // G18.join: per-role, tenant and privacy checks are in verify-gym-join.mjs.
          'gym_join_requests_v1',
          'gym_join_command_v1',
          'gym_invites_v1',
          'gym_messages_v1',
          // G19.api: covered by their own per-role, tenant and privacy checks in verify-gym-visits.mjs and verify-gym-visit-history.mjs.
          'gym_poster_command_v1',
          'gym_poster_v1',
          'gym_checkin_v1',
          'gym_visits_v1',
          'gym_my_visits_v1',
          'gym_visit_import_preview_v1',
          // G20.api: covered by their own per-role, tenant and privacy checks in verify-gym-retention.mjs, verify-gym-renewals.mjs and verify-gym-retention-privacy.mjs.
          'gym_alert_command_v1',
          'gym_alert_precision_v1',
          'gym_alert_sweep_v1',
          'gym_calls_v1',
          'gym_coverage_v1',
          'gym_renewal_reminders_v1',
          'gym_renewal_sweep_v1',
          // G21.api: covered by their own per-role, tenant and privacy checks in verify-gym-offers.mjs and verify-gym-offer-privacy.mjs.
          'gym_programme_command_v1',
          'gym_programme_templates_v1',
          'gym_programme_template_v1',
          'gym_offers_v1',
          'gym_offer_preview_staff_v1',
          'gym_offer_accept_v1',
          'gym_offer_decline_v1',
          // G22.api: covered by their own per-role, tenant and privacy checks in verify-gym-challenges.mjs, verify-gym-streaks.mjs, verify-gym-referrals.mjs and verify-gym-challenge-privacy.mjs.
          'gym_challenge_command_v1',
          'gym_challenge_member_v1',
          'gym_challenge_standings_v1',
          'gym_challenges_v1',
          'gym_my_referrals_v1',
          'gym_my_streak_v1',
          'gym_referral_command_v1',
          'gym_referrals_v1',
        ];
        assert.deepEqual(
          functions.stdout.trim().split('\n').sort(),
          [...new Set([...listed, ...extra])].sort(),
        );
      },
    );

    // ---- Box 3: every gym RPC and table answers each role as the fixture says ----
    for (const surface of surfaces) {
      for (const [kind, allowed] of Object.entries(PERMISSIONS.commands[surface])) {
        for (const [role, user] of Object.entries(roleUsers)) {
          const expected = allowed.includes(role) ? 'passed' : 'forbidden';
          await check(
            `per-role: ${surface} ${kind} as ${role} is ${expected === 'passed' ? 'allowed' : 'refused with 403'}`,
            async () => {
              const ctx = await context(gymA, mA, ledger);
              const out = await send(h, user, surface, kind, ctx);
              assert.equal(gate(out), expected, `${brief(out)} ${message(out)}`);
            },
          );
        }
      }
    }
    for (const [name, allowed] of Object.entries(PERMISSIONS.reads)) {
      for (const [role, user] of Object.entries(roleUsers)) {
        const expected = allowed.includes(role) ? 'passed' : 'forbidden';
        await check(
          `per-role: ${name} as ${role} is ${expected === 'passed' ? 'allowed' : 'refused with 403'}`,
          async () => {
            const args = {
              gym_account_v1: { p_gym: gymA, p_member: mA },
              gym_job_get_v1: { p_gym: gymA, p_job: randomUUID() },
              gym_register_v1: { p_gym: gymA, p_query: {} },
              gym_import_get_v1: { p_gym: gymA, p_batch: randomUUID() },
              gym_request_preview_v1: { p_gym: gymA, p_request: randomUUID() },
              gym_export_get_v1: { p_gym: gymA, p_export: randomUUID() },
              gym_export_file_v1: { p_gym: gymA, p_export: randomUUID(), p_file: 'gyms.csv' },
            }[name] ?? { p_gym: gymA };
            const out = await h.rpc(name, args, user.token);
            assert.equal(gate(out), expected, `${brief(out)} ${message(out)}`);
          },
        );
      }
    }
    await check(
      'per-role: a linked member reads their own account and gets 404 for another member of the same gym',
      async () => {
        assert.equal(
          (await h.rpc('gym_account_v1', { p_gym: gymA, p_member: mA }, member.token)).ok,
          true,
        );
        assert.equal(
          (await h.rpc('gym_account_v1', { p_gym: gymA, p_member: mA2 }, member.token)).status,
          404,
        );
      },
    );
    for (const [role, fields] of Object.entries(PERMISSIONS.dashboardFields)) {
      await check(
        `per-role: gym_dashboard_v1 as ${role} carries exactly ${fields.length} fields (front desk gets no money total)`,
        async () => {
          const out = ok(
            await h.rpc('gym_dashboard_v1', { p_gym: gymA }, staff[role].token),
            'dashboard',
          );
          assert.deepEqual(Object.keys(out).sort(), fields);
        },
      );
    }
    for (const user of Object.values(roleUsers)) {
      await check(
        `per-role: gym_workspaces_v1, gym_my_invites_v1 answer ${user === member ? 'the linked member' : 'staff'} with only their own gyms`,
        async () => {
          const list = ok(await h.rpc('gym_workspaces_v1', {}, user.token), 'workspaces');
          assert.deepEqual(
            list.map((w) => w.gymId),
            [gymA],
          );
          assert.deepEqual(ok(await h.rpc('gym_my_invites_v1', {}, user.token), 'my invites'), []);
        },
      );
    }
    await check(
      'AC09 privacy: a legacy health, sharing, trainer, photo or measurement flag in a gym administration request is refused, at any depth',
      async () => {
        const gymBefore = (await admin(`/rest/v1/gyms?id=eq.${gymA}&select=revision,name`)).data[0];
        const auditBefore = (await admin(`/rest/v1/gym_audit?gym_id=eq.${gymA}&select=id`)).data
          .length;
        const deep = (flag) => [0, 1, 2, 3, 4, 5, 6].reduce((inner) => ({ n: inner }), flag);
        const flags = [
          { shareHealth: true },
          { trainerAssignment: 'x' },
          { photoUrl: 'x' },
          { measurements: {} },
          { bodyEntry: {} },
          { nested: { shareHealth: true } },
          { nested: deep({ shareHealth: true }) },
        ];
        for (const flag of flags) {
          const update = await adminCmd(h, staff.owner, gymA, 'gym.update', {
            expectedRevision: gymBefore.revision,
            ...flag,
          });
          assert.equal(update.status, 403, `gym.update ${JSON.stringify(flag)}: ${brief(update)}`);
          const invite = await adminCmd(h, staff.owner, gymA, 'staff.invite', {
            inviteId: randomUUID(),
            email: `flag-${randomUUID().slice(0, 8)}@example.invalid`,
            role: 'front_desk',
            ...flag,
          });
          assert.equal(
            invite.status,
            403,
            `staff.invite ${JSON.stringify(flag)}: ${brief(invite)}`,
          );
        }
        const tooDeep = await adminCmd(h, staff.owner, gymA, 'gym.update', {
          expectedRevision: gymBefore.revision,
          ...deep({ a: { b: { c: 1 } } }),
        });
        assert.equal(
          tooDeep.status,
          422,
          `a request nested beyond the limit fails closed: ${brief(tooDeep)}`,
        );
        const after = (await admin(`/rest/v1/gyms?id=eq.${gymA}&select=revision,name`)).data[0];
        assert.deepEqual(after, gymBefore);
        assert.equal(
          (await admin(`/rest/v1/gym_audit?gym_id=eq.${gymA}&select=id`)).data.length,
          auditBefore,
        );
        // Only keys are matched: a value that merely contains the words is fine.
        const fine = await adminCmd(h, staff.owner, gymA, 'gym.update', {
          expectedRevision: gymBefore.revision,
          name: 'Trainer Tom health check',
        });
        assert.equal(fine.ok, true, brief(fine));
        const restored = await adminCmd(h, staff.owner, gymA, 'gym.update', {
          expectedRevision: gymBefore.revision + 1,
          name: gymBefore.name,
        });
        assert.equal(restored.ok, true, brief(restored));
      },
    );
    const expectedRows = async (table, role, user) => {
      const rule = PERMISSIONS.tables[table][role];
      const path = `/rest/v1/${table}?select=*&${table === 'gyms' ? 'id' : 'gym_id'}=eq.${gymA}`;
      const all = (await admin(path)).data;
      const ids = (rows) => rows.map((row) => identity(table, row)).sort();
      const want =
        rule === 'all'
          ? all
          : rule === 'operational'
            ? all.filter((row) => !/^staff\.|^gym\.update$/.test(row.kind))
            : rule === 'none'
              ? []
              : all.filter((row) =>
                  table === 'gym_roles'
                    ? row.user_id === user.id
                    : table === 'gym_members'
                      ? row.id === mA
                      : row.member_id === mA,
                );
      return { rule, all, want: ids(want), got: await h.call(path, { token: user.token }), ids };
    };
    for (const table of Object.keys(PERMISSIONS.tables)) {
      for (const [role, user] of Object.entries(roleUsers)) {
        await check(
          `per-role: ${table} rows visible to ${role} are ${PERMISSIONS.tables[table][role]}`,
          async () => {
            const { rule, all, want, got, ids } = await expectedRows(table, role, user);
            if (rule === 'none') {
              assert.ok(!got.ok || got.data.length === 0, `${table}: ${brief(got)}`);
              assert.ok(
                all.length >= 1,
                `${table}: the fixture has no row, so emptiness proves nothing`,
              );
            } else {
              assert.ok(got.ok, brief(got));
              assert.deepEqual(ids(got.data), want);
              assert.ok(want.length >= 1, `the fixture has no ${table} row to compare`);
              if (rule === 'operational')
                assert.ok(
                  want.length < all.length,
                  `${table}: the fixture needs a staff-administration row the role must not see`,
                );
              if (rule === 'own' && table !== 'gym_roles')
                assert.ok(
                  want.length < all.length,
                  `${table}: the fixture needs another member's row`,
                );
            }
          },
        );
      }
    }
    assert.ok(ledger2 && personal);
  } finally {
    const problems = await purgeGyms(h, gyms, options);
    if (problems.length) throw new Error(`Fixture cleanup needs attention: ${problems.join('; ')}`);
  }
}

export const main = (options) => runSuite('gym tenancy', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
