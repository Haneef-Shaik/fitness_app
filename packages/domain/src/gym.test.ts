import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  GYM_ASSIGNABLE_ROLES,
  GYM_COMMAND_KINDS,
  GYM_JOB_KINDS,
  GYM_RETIRED_ROLES,
  GYM_STAFF_ROLES,
  assignableRoleSchema,
  gymAdminCommandSchema,
  gymCanRun,
  gymCommandSchema,
  gymDashboardSchema,
  gymInviteSchema,
  gymJobCommandSchema,
  gymJobEnqueueResultSchema,
  gymJobViewSchema,
  gymMyInvitesSchema,
  gymPermissions,
  normaliseGymEmail,
  gymScopeSchema,
  gymStaffListSchema,
  gymWorkspacesSchema,
  staffRoleSchema,
} from './gym.ts';

// The permission table is shared with the backend suites: scripts/backend/verify-gym-tenancy.mjs reads the same JSON file and
// checks the server against it, so a drift between the app's table, the fixture and the database fails a test.

const fixture = JSON.parse(
  readFileSync(new URL('../fixtures/gym-permissions.v1.json', import.meta.url), 'utf8'),
) as {
  roles: string[];
  roleValues: string[];
  assignableRoles: string[];
  retiredRoles: string[];
  commands: Record<string, Record<string, string[]>>;
  dashboardFields: Record<string, string[]>;
};

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const at = '2026-12-10T09:00:00+05:30';
const base = { id: uuid(1), gymId: uuid(2) };

test('the role lists match the fixture and the retired trainer role is refused everywhere', () => {
  assert.deepEqual([...GYM_STAFF_ROLES], fixture.roleValues);
  assert.deepEqual([...GYM_ASSIGNABLE_ROLES], fixture.assignableRoles);
  assert.deepEqual([...GYM_RETIRED_ROLES], fixture.retiredRoles);
  assert.deepEqual([...GYM_STAFF_ROLES, 'member'], fixture.roles);
  for (const retired of GYM_RETIRED_ROLES) {
    assert.equal(staffRoleSchema.safeParse(retired).success, false);
    assert.equal(assignableRoleSchema.safeParse(retired).success, false);
    assert.equal(gymScopeSchema.safeParse(retired).success, false);
    assert.equal(
      gymAdminCommandSchema.safeParse({
        ...base,
        kind: 'staff.invite',
        payload: { inviteId: uuid(3), email: 'a@example.invalid', role: retired },
      }).success,
      false,
    );
  }
  assert.equal(assignableRoleSchema.safeParse('owner').success, false);
  assert.equal(gymScopeSchema.safeParse('member').success, true);
});

test('gymPermissions equals the fixture for every command surface the app can call', () => {
  assert.deepEqual(Object.keys(gymPermissions).sort(), Object.keys(fixture.commands).sort());
  for (const [surface, kinds] of Object.entries(gymPermissions)) {
    assert.deepEqual(kinds, fixture.commands[surface], surface);
  }
});

test('gymCanRun follows the table and refuses unknown kinds and unknown roles', () => {
  for (const [surface, kinds] of Object.entries(fixture.commands)) {
    assert.ok(surface in gymPermissions, `${surface} is in the app's table`);
    for (const [kind, allowed] of Object.entries(kinds)) {
      for (const role of fixture.roles as ('owner' | 'manager' | 'front_desk' | 'member')[]) {
        assert.equal(
          gymCanRun(surface as keyof typeof gymPermissions, kind, role),
          allowed.includes(role),
          `${surface} ${kind} ${role}`,
        );
      }
    }
  }
  assert.equal(gymCanRun('gym_command_v1', 'member.unknown', 'owner'), false);
  assert.equal(gymCanRun('gym_admin_command_v1', 'staff.revoke', 'manager'), false);
  assert.equal(gymCanRun('gym_admin_command_v1', 'staff.revoke', 'owner'), true);
});

test('admin commands accept the shapes the server accepts', () => {
  const good = [
    {
      kind: 'staff.invite',
      payload: { inviteId: uuid(3), email: 'desk@example.invalid', role: 'front_desk' },
    },
    { kind: 'staff.invite_revoke', payload: { inviteId: uuid(3) } },
    {
      kind: 'staff.change_role',
      payload: { userId: uuid(4), role: 'manager', expectedRevision: 2 },
    },
    { kind: 'staff.revoke', payload: { userId: uuid(4), expectedRevision: 1 } },
    { kind: 'staff.transfer_owner', payload: { toUserId: uuid(4) } },
    { kind: 'gym.update', payload: { expectedRevision: 3 } },
    {
      kind: 'gym.update',
      payload: {
        expectedRevision: 3,
        name: 'Iron Works',
        address: 'Road 1',
        contact: '+91',
        timezone: 'Asia/Kolkata',
        openingDays: [1, 2, 3],
        coverageMode: 'complete',
      },
    },
  ];
  for (const command of good) {
    const parsed = gymAdminCommandSchema.safeParse({ ...base, ...command });
    assert.equal(parsed.success, true, JSON.stringify(command));
  }
  assert.equal(normaliseGymEmail(' Desk@Example.Invalid '), 'desk@example.invalid');
});

test('admin commands refuse what the server refuses, and unknown fields', () => {
  const bad: [string, unknown][] = [
    ['staff.invite', { inviteId: uuid(3), email: 'not-an-email', role: 'manager' }],
    ['staff.invite', { inviteId: uuid(3), email: 'a@example.invalid', role: 'owner' }],
    ['staff.invite', { inviteId: 'x', email: 'a@example.invalid', role: 'manager' }],
    [
      'staff.invite',
      { inviteId: uuid(3), email: `${'a'.repeat(250)}@example.invalid`, role: 'manager' },
    ],
    ['staff.change_role', { userId: uuid(4), role: 'owner', expectedRevision: 1 }],
    ['staff.change_role', { userId: uuid(4), role: 'manager' }],
    ['staff.revoke', { userId: uuid(4), expectedRevision: 0 }],
    ['staff.revoke', { userId: uuid(4), expectedRevision: 1, consent: true }],
    ['staff.transfer_owner', {}],
    ['gym.update', { name: 'No revision' }],
    ['gym.update', { expectedRevision: 1, name: '   ' }],
    ['gym.update', { expectedRevision: 1, name: 'x'.repeat(101) }],
    ['gym.update', { expectedRevision: 1, timezone: 'Mars/Base' }],
    ['gym.update', { expectedRevision: 1, openingDays: [7] }],
    ['gym.update', { expectedRevision: 1, coverageMode: 'half' }],
    ['staff.unknown', {}],
  ];
  for (const [kind, payload] of bad) {
    assert.equal(
      gymAdminCommandSchema.safeParse({ ...base, kind, payload }).success,
      false,
      `${kind} ${JSON.stringify(payload)}`,
    );
  }
  assert.equal(
    gymAdminCommandSchema.safeParse({
      ...base,
      kind: 'gym.update',
      payload: { expectedRevision: 1 },
      extra: 1,
    }).success,
    false,
  );
});

test('job commands accept the five kinds with a flat payload and refuse the rest', () => {
  for (const kind of GYM_JOB_KINDS) {
    assert.equal(
      gymJobCommandSchema.safeParse({
        ...base,
        kind,
        payload: { dedupeKey: 'run-1', limit: 10, dryRun: true, note: null },
      }).success,
      true,
      kind,
    );
  }
  assert.equal(
    gymJobCommandSchema.safeParse({ ...base, kind: 'gym.import', payload: {} }).success,
    true,
  );
  for (const bad of [
    { ...base, kind: 'member.export', payload: {} },
    { ...base, kind: 'gym.export', payload: { dedupeKey: '' } },
    { ...base, kind: 'gym.export', payload: { nested: { a: 1 } } },
    { ...base, kind: 'gym.export', payload: { big: 'x'.repeat(2001) } },
    { ...base, kind: 'gym.export' },
    { ...base, kind: 'gym.export', payload: {}, extra: true },
  ]) {
    assert.equal(
      gymJobCommandSchema.safeParse(bad).success,
      false,
      JSON.stringify(bad).slice(0, 80),
    );
  }
});

test('job views and enqueue results parse what the RPCs return', () => {
  const view = {
    id: uuid(5),
    kind: 'gym.export',
    status: 'queued',
    attempts: 0,
    maxAttempts: 3,
    lastErrorCode: null,
    result: null,
    runAfter: at,
    createdAt: at,
    updatedAt: at,
  };
  assert.equal(gymJobViewSchema.safeParse(view).success, true);
  assert.equal(
    gymJobViewSchema.safeParse({
      ...view,
      status: 'needs_attention',
      lastErrorCode: 'REQUESTER_ROLE_REVOKED',
      result: { rows: 3 },
    }).success,
    true,
  );
  assert.equal(gymJobViewSchema.safeParse({ ...view, status: 'exploded' }).success, false);
  assert.equal(gymJobViewSchema.safeParse({ ...view, attempts: -1 }).success, false);
  assert.equal(
    gymJobEnqueueResultSchema.safeParse({
      id: uuid(5),
      kind: 'gym.message',
      status: 'queued',
      deduped: true,
    }).success,
    true,
  );
  assert.equal(
    gymJobEnqueueResultSchema.safeParse({ id: uuid(5), kind: 'gym.message', status: 'queued' })
      .success,
    false,
  );
});

test('workspaces, invitations, staff list and dashboard parse the read results', () => {
  const workspace = {
    gymId: uuid(2),
    name: 'Iron Works',
    code: 'IRON1',
    timezone: 'Asia/Kolkata',
    role: 'owner',
    linkedMemberId: null,
  };
  assert.equal(
    gymWorkspacesSchema.safeParse([
      workspace,
      { ...workspace, role: null, linkedMemberId: uuid(6) },
    ]).success,
    true,
  );
  assert.equal(gymWorkspacesSchema.safeParse([{ ...workspace, role: 'trainer' }]).success, false);
  assert.equal(gymWorkspacesSchema.safeParse([]).success, true);

  const invite = {
    id: uuid(3),
    gymId: uuid(2),
    gymName: 'Iron Works',
    role: 'front_desk',
    expiresAt: at,
  };
  assert.equal(gymInviteSchema.safeParse(invite).success, true);
  assert.equal(gymMyInvitesSchema.safeParse([invite]).success, true);
  assert.equal(gymMyInvitesSchema.safeParse([{ ...invite, role: 'owner' }]).success, false);

  const list = {
    staff: [
      {
        userId: uuid(4),
        displayName: null,
        role: 'manager',
        status: 'active',
        revision: 1,
        since: at,
      },
    ],
    invites: [{ id: uuid(3), email: 'a@example.invalid', role: 'front_desk', expiresAt: at }],
  };
  assert.equal(gymStaffListSchema.safeParse(list).success, true);
  assert.equal(
    gymStaffListSchema.safeParse({ ...list, staff: [{ ...list.staff[0], status: 'gone' }] })
      .success,
    false,
  );

  const frontDesk = { date: '2026-12-10', activeMembers: 4, visitsToday: 2 };
  assert.equal(gymDashboardSchema.safeParse(frontDesk).success, true);
  assert.equal(
    gymDashboardSchema.safeParse({
      ...frontDesk,
      collections: {},
      dueToday: [],
      overdue: [],
      totalDue: 0,
      recentPayments: [],
    }).success,
    true,
  );
  assert.equal(
    gymDashboardSchema.safeParse({ date: 'today', activeMembers: 4, visitsToday: 2 }).success,
    false,
  );
});

test('the front desk dashboard shape carries the three operational fields and refuses any money field', () => {
  const counts = { date: '2026-12-10', activeMembers: 4, visitsToday: 2 };
  const gymFrontDeskDashboardSchema = gymDashboardSchema
    .pick({ date: true, activeMembers: true, visitsToday: true })
    .strict();
  assert.equal(gymFrontDeskDashboardSchema.safeParse(counts).success, true);
  for (const money of ['collections', 'dueToday', 'overdue', 'totalDue', 'recentPayments'])
    assert.equal(
      gymFrontDeskDashboardSchema.safeParse({ ...counts, [money]: 0 }).success,
      false,
      money,
    );
});

test('the dashboard fixture lists exactly the fields a role may see, and front desk sees no money fields', () => {
  const shape = Object.keys(gymDashboardSchema.shape);
  for (const fields of Object.values(fixture.dashboardFields)) {
    for (const field of fields) assert.ok(shape.includes(field), field);
  }
  assert.deepEqual(fixture.dashboardFields.front_desk, ['activeMembers', 'date', 'visitsToday']);
});

// G17.owner (decision D16): gym_command_v1 carries the id of the account that queued the command. The same fixture drives
// scripts/backend/verify-gym-owner.mjs, which checks the server answers each vector as written.
const owner = JSON.parse(
  readFileSync(new URL('../fixtures/gym-command-owner.v1.json', import.meta.url), 'utf8'),
) as {
  vectors: { name: string; owner: string; schemaValid: boolean; expect: string }[];
  replay: { cases: { name: string; firstSentWith: string; resentWith: string; expect: string }[] };
  nonObjectCommands: { values: unknown[] };
};
const SIGNED_IN = uuid(70);
const ownerValue = (token: string): { present: boolean; value?: unknown } => {
  const values: Record<string, unknown> = {
    signedIn: SIGNED_IN,
    signedInUpper: SIGNED_IN.toUpperCase(),
    otherAccount: uuid(71),
    nilId: '00000000-0000-0000-0000-000000000000',
    null: null,
    number: 7,
    notAnId: 'not-an-id',
    empty: '',
    object: { id: SIGNED_IN },
    braced: `{${SIGNED_IN}}`,
    noDashes: SIGNED_IN.replaceAll('-', ''),
    trailingSpace: `${SIGNED_IN} `,
    trailingNewline: `${SIGNED_IN}\n`,
    array: [SIGNED_IN],
    boolean: true,
  };
  return token === 'absent' ? { present: false } : { present: true, value: values[token] };
};
const envelopeWith = (token: string, kind = 'payment.record') => {
  const { present, value } = ownerValue(token);
  return { ...base, kind, payload: { amountPaise: 100 }, ...(present ? { ownerId: value } : {}) };
};

test('the gym command envelope names the account that queued it, and the schema agrees with every fixture vector', () => {
  for (const vector of owner.vectors) {
    assert.equal(
      gymCommandSchema.safeParse(envelopeWith(vector.owner)).success,
      vector.schemaValid,
      vector.name,
    );
  }
  // The vectors cover each way an owner id can be wrong, and the two the server separates by name.
  assert.deepEqual([...new Set(owner.vectors.map((vector) => vector.expect))].sort(), [
    'applied',
    'invalid',
    'mismatch',
    'missing',
  ]);
});

test('the gym command envelope refuses unknown fields, unknown kinds and a payload that is not an object', () => {
  const good = envelopeWith('signedIn');
  assert.equal(gymCommandSchema.safeParse(good).success, true);
  assert.equal(gymCommandSchema.safeParse({ ...good, consent: true }).success, false);
  assert.equal(gymCommandSchema.safeParse({ ...good, kind: 'member.unknown' }).success, false);
  assert.equal(gymCommandSchema.safeParse({ ...good, payload: [] }).success, false);
  assert.equal(gymCommandSchema.safeParse({ ...good, payload: null }).success, false);
  assert.equal(gymCommandSchema.safeParse({ ...good, id: 'x' }).success, false);
  assert.equal(gymCommandSchema.safeParse({ ...good, gymId: undefined }).success, false);
});

test('every kind gym_command_v1 serves is in the envelope, and nothing else is', () => {
  assert.deepEqual(
    [...GYM_COMMAND_KINDS].sort(),
    [...Object.keys(fixture.commands.gym_command_v1!), 'gym.create'].sort(),
  );
  for (const kind of GYM_COMMAND_KINDS)
    assert.equal(gymCommandSchema.safeParse(envelopeWith('signedIn', kind)).success, true, kind);
});

test('the replay cases only name owner values and outcomes the fixture defines', () => {
  const tokens = new Set([...owner.vectors.map((vector) => vector.owner), 'absent']);
  for (const replayCase of owner.replay.cases) {
    assert.ok(tokens.has(replayCase.firstSentWith), replayCase.name);
    assert.ok(tokens.has(replayCase.resentWith), replayCase.name);
    assert.ok(['replayed', 'mismatch', 'missing'].includes(replayCase.expect), replayCase.name);
  }
});

test('a command that is not an object is never a valid envelope', () => {
  for (const value of owner.nonObjectCommands.values)
    assert.equal(gymCommandSchema.safeParse(value).success, false, JSON.stringify(value));
});
