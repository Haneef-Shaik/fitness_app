import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  GYM_IMPORT_COLUMNS,
  GYM_REGISTER_PAGE_MAX,
  gymExportManifestSchema,
  gymFinanceGroupSchema,
  gymImportCommandSchema,
  gymImportCommitResultSchema,
  gymImportPreviewSchema,
  gymLifecycleCommandSchema,
  gymOffboardImpactSchema,
  gymRegisterPageSchema,
  gymRegisterQuerySchema,
  gymRegisterRowSchema,
  gymRequestApproveSchema,
  gymRequestDeclineSchema,
  gymRequestPrepareSchema,
  neutraliseFormula,
  nextRegisterQuery,
} from './gymRegister.ts';

const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ok = (schema: { safeParse(v: unknown): { success: boolean } }, value: unknown) =>
  schema.safeParse(value).success;
const row = {
  id: u(1),
  number: 1,
  name: 'Fixture',
  phone: null,
  email: null,
  ageStatus: 'adult',
  joinedOn: '2026-12-01',
  tags: [],
  archived: false,
  linkState: 'unlinked',
  externalId: null,
  revision: 1,
  status: 'none',
  validThrough: null,
  dueAmountPaise: 0,
  overdueAmountPaise: 0,
  creditAmountPaise: 0,
  pendingRequest: false,
};

test('register queries: page size 1 to 100, known filters only, dates and cursor checked', () => {
  assert.equal(ok(gymRegisterQuerySchema, {}), true);
  assert.equal(
    ok(gymRegisterQuerySchema, {
      limit: GYM_REGISTER_PAGE_MAX,
      after: 50,
      status: 'lapsed',
      due: 'overdue',
    }),
    true,
  );
  const bad = [
    { limit: 0 },
    { limit: 101 },
    { limit: 2.5 },
    { colour: 'red' },
    { health: true },
    { status: 'weird' },
    { joinedFrom: '2026-1-1' },
    { after: -1 },
    { q: 'x'.repeat(101) },
  ];
  for (const value of bad)
    assert.equal(ok(gymRegisterQuerySchema, value), false, JSON.stringify(value));
});

test('a register row has exactly the listed keys, so no staff note and no account ID can ride along', () => {
  assert.equal(ok(gymRegisterRowSchema, row), true);
  assert.equal(ok(gymRegisterRowSchema, { ...row, notes: 'staff only' }), false);
  assert.equal(ok(gymRegisterRowSchema, { ...row, linked_user_id: u(9) }), false);
  assert.equal(ok(gymRegisterRowSchema, { ...row, dueAmountPaise: 1.5 }), false);
  assert.equal(Object.keys(row).length, 18);
});

test('paging: the next query carries the cursor and the list ends when it is null', () => {
  const first = gymRegisterPageSchema.parse({
    rows: [row],
    limit: 50,
    nextCursor: 1,
    today: '2026-12-06',
  });
  assert.deepEqual(nextRegisterQuery({ q: 'a' }, first), { q: 'a', after: 1 });
  const last = gymRegisterPageSchema.parse({
    rows: [],
    limit: 50,
    nextCursor: null,
    today: '2026-12-06',
  });
  assert.equal(nextRegisterQuery({}, last), null);
});

test('import commands: 1 to 2,000 rows, template columns only, selected rows named', () => {
  const importRow = { row: 2, name: 'Fixture', phone: '+919000000001' };
  const preview = {
    kind: 'import.preview',
    payload: { batchId: u(2), mode: 'create', rows: [importRow] },
  };
  const withRows = (rows: unknown[]) => ({ ...preview, payload: { ...preview.payload, rows } });
  assert.equal(ok(gymImportCommandSchema, preview), true);
  const many = Array.from({ length: 2001 }, (_, i) => ({ row: i + 2, name: 'x' }));
  assert.equal(
    ok(gymImportCommandSchema, withRows(many.slice(0, 2000))),
    true,
    'exactly 2,000 rows are accepted',
  );
  assert.equal(ok(gymImportCommandSchema, withRows(many)), false);
  assert.equal(ok(gymImportCommandSchema, withRows([])), false);
  assert.equal(
    ok(gymImportCommandSchema, withRows([{ row: 2, name: 'x', notes: 'extra' }])),
    false,
  );
  assert.equal(GYM_IMPORT_COLUMNS.length, 11);
  const commit = {
    kind: 'import.commit',
    payload: { batchId: u(2), previewHash: 'abc', selectedRows: [2, 3], noticeVersion: 'dev' },
  };
  assert.equal(ok(gymImportCommandSchema, commit), true);
  assert.equal(
    ok(gymImportCommandSchema, {
      ...commit,
      payload: { batchId: u(2), previewHash: 'abc', selectedRows: [2] },
    }),
    false,
    'the notice version is required',
  );
  assert.equal(
    ok(gymImportCommandSchema, { ...commit, payload: { ...commit.payload, selectedRows: [] } }),
    false,
  );
});

test('import results parse: a preview with a row error and a duplicate, and a commit report', () => {
  const preview = gymImportPreviewSchema.parse({
    batchId: u(2),
    status: 'previewed',
    mode: 'create',
    summary: { rows: 2, valid: 0, errors: 1, duplicates: 1, updates: 0 },
    previewHash: 'h',
    rows: [
      {
        row: 2,
        status: 'error',
        errors: ['PHONE_INVALID'],
        warnings: [],
        normalized: {},
        duplicate: null,
      },
      {
        row: 3,
        status: 'duplicate',
        errors: [],
        warnings: [],
        normalized: {},
        duplicate: { reason: 'phone', memberId: u(3) },
        outcome: null,
      },
    ],
  });
  assert.equal(preview.rows.length, 2);
  assert.equal(
    ok(gymImportCommitResultSchema, {
      batchId: u(2),
      status: 'committed',
      saved: 1,
      updated: 0,
      skipped: 1,
      errors: 0,
      rows: [{ row: '2', outcome: 'saved', memberId: u(4), errors: null }],
    }),
    true,
  );
});

test('front-desk requests and correction groups have the shapes the server takes', () => {
  const base = { requestId: u(5), memberId: u(1), reason: 'Paid at the desk' };
  const issue = {
    ...base,
    type: 'membership.issue',
    planId: u(6),
    planVersion: 1,
    startsOn: '2026-12-07',
  };
  assert.equal(ok(gymRequestPrepareSchema, issue), true);
  assert.equal(
    ok(gymRequestPrepareSchema, { ...issue, type: 'membership.renew', renewalOf: u(7) }),
    true,
  );
  const cancel = {
    ...base,
    type: 'membership.cancel',
    membershipId: u(7),
    effectiveOn: '2026-12-07',
  };
  assert.equal(ok(gymRequestPrepareSchema, cancel), true);
  assert.equal(
    ok(gymRequestPrepareSchema, { ...base, type: 'membership.issue', startsOn: '2026-12-07' }),
    false,
  );
  assert.equal(ok(gymRequestPrepareSchema, { ...cancel, reason: '  ' }), false);
  assert.equal(
    ok(gymRequestApproveSchema, { requestId: u(5), expectedRevision: 1, previewHash: 'h' }),
    true,
  );
  assert.equal(ok(gymRequestApproveSchema, { requestId: u(5), expectedRevision: 1 }), false);
  assert.equal(
    ok(gymRequestDeclineSchema, { requestId: u(5), expectedRevision: 1, reason: 'No' }),
    true,
  );
  const group = {
    groupId: u(8),
    reason: 'Wrong member',
    members: [
      { memberId: u(1), expectedRevision: 2 },
      { memberId: u(9), expectedRevision: 1 },
    ],
    steps: [
      {
        id: u(10),
        kind: 'payment.reverse',
        payload: { memberId: u(1), paymentId: u(11), amountPaise: 100000 },
      },
      { id: u(12), kind: 'payment.record', payload: { memberId: u(9), amountPaise: 100000 } },
    ],
  };
  assert.equal(ok(gymFinanceGroupSchema, group), true);
  assert.equal(ok(gymFinanceGroupSchema, { ...group, steps: [] }), false);
  assert.equal(
    ok(gymFinanceGroupSchema, {
      ...group,
      steps: [{ id: u(10), kind: 'member.save', payload: { memberId: u(1) } }],
    }),
    false,
  );
  assert.equal(ok(gymFinanceGroupSchema, { ...group, members: [] }), false);
});

test('lifecycle commands, export manifest and offboarding impact', () => {
  assert.equal(ok(gymLifecycleCommandSchema, { kind: 'export.request', payload: {} }), true);
  assert.equal(
    ok(gymLifecycleCommandSchema, { kind: 'export.request', payload: { trainer: 'x' } }),
    false,
  );
  assert.equal(
    ok(gymLifecycleCommandSchema, { kind: 'close.confirm', payload: { confirm: 'yes' } }),
    false,
  );
  assert.equal(
    ok(gymLifecycleCommandSchema, { kind: 'close.confirm', payload: { confirm: 'close' } }),
    true,
  );
  assert.equal(
    ok(gymLifecycleCommandSchema, {
      kind: 'offboard.confirm',
      payload: { previewHash: 'h', exportId: u(1) },
    }),
    true,
  );
  assert.equal(
    ok(gymLifecycleCommandSchema, {
      kind: 'erasure.request',
      payload: { memberId: u(1), reason: 'Asked' },
    }),
    true,
  );
  const manifest = {
    schemaVersion: 1,
    format: 'csv',
    encoding: 'UTF-8',
    newline: 'CRLF',
    generatedAt: '2026-12-06T00:00:00Z',
    gymId: u(1),
    gymCode: 'G1',
    timezone: 'Asia/Kolkata',
    currency: 'INR',
    moneyUnit: 'paise',
    dataFingerprint: 'f',
    files: [
      {
        name: 'gyms.csv',
        table: 'gyms',
        rows: 1,
        columns: ['id'],
        bytes: 10,
        sha256: 'a'.repeat(64),
      },
    ],
    notes: [],
  };
  assert.equal(ok(gymExportManifestSchema, manifest), true);
  assert.equal(ok(gymExportManifestSchema, { ...manifest, moneyUnit: 'rupees' }), false);
  const impact = {
    gymId: u(1),
    name: 'Gym',
    state: 'open',
    members: 1,
    linkedMembers: 0,
    activeMemberships: 0,
    receipts: 0,
    totalDuePaise: 0,
    queuedJobs: 0,
    pendingStaffInvites: 0,
    pendingRequests: 0,
    exportCurrent: false,
    exportId: null,
    ledgerRetention: { provisional: true, months: 12, rule: 'r' },
    personalHistory: 'kept',
    willHappen: [],
    previewHash: 'a'.repeat(32),
  };
  assert.equal(ok(gymOffboardImpactSchema, impact), true);
  assert.equal(ok(gymOffboardImpactSchema, { ...impact, personalHistory: 'erased' }), false);
});

test('spreadsheet formulas are neutralised and other text is untouched', () => {
  for (const text of ['=SUM(A1)', '+1', '-2+3', '@cmd', '\tx', '\rx'])
    assert.equal(neutraliseFormula(text), `'${text}`);
  for (const text of ['Asha', '', '5 =', "'quoted"]) assert.equal(neutraliseFormula(text), text);
});
