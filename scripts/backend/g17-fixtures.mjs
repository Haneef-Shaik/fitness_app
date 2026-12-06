import { randomUUID } from 'node:crypto';
import { adminCmd, gymCmd, ok, revision, today } from './gym-fixtures.mjs';

// Helpers for the G17.api suites (register, import, finance, lifecycle). Everything is synthetic: example.invalid accounts,
// made-up names and numbers, and amounts that are not money. Gyms are purged by `purgeGyms`.

export { adminCmd, gymCmd, ok, revision, today };

export const importCmd = (h, user, gymId, kind, payload, id = randomUUID()) =>
  h.rpc('gym_import_command_v1', { p_command: { id, gymId, kind, payload } }, user.token);
export const lifecycleCmd = (h, user, gymId, kind, payload, id = randomUUID()) =>
  h.rpc('gym_lifecycle_command_v1', { p_command: { id, gymId, kind, payload } }, user.token);
export const register = (h, user, gymId, query = {}) =>
  h.rpc('gym_register_v1', { p_gym: gymId, p_query: query }, user.token);

/** A synthetic Indian mobile number that is unique within a run: 9 then nine digits derived from the counter. */
let phoneSerial = 100000000 + Math.floor(Math.random() * 800000000);
export const nextPhone = () => `+919${String(++phoneSerial).slice(-9)}`;

/** The template columns for n synthetic rows, row numbers starting at 2 as in a spreadsheet with a header. */
export function importRows(n, { prefix = 'Import fixture', extra = () => ({}) } = {}) {
  return Array.from({ length: n }, (_, i) => ({
    row: i + 2,
    external_member_id: `EXT-${prefix.replaceAll(' ', '')}-${i + 1}`,
    name: `${prefix} ${i + 1}`,
    phone: nextPhone(),
    email: '',
    age_status: 'adult',
    joined_on: today(-30),
    plan_code: '',
    starts_on: '',
    ends_on: '',
    opening_due: '',
    tags: '',
    ...extra(i),
  }));
}

export async function preview(h, user, gymId, rows, options = {}) {
  const batchId = options.batchId ?? randomUUID();
  const out = await importCmd(
    h,
    user,
    gymId,
    'import.preview',
    { batchId, mode: options.mode ?? 'create', fileName: options.fileName ?? 'fixture.csv', rows },
    options.id,
  );
  return { batchId, out };
}
export async function commit(h, user, gymId, batchId, previewHash, selectedRows, options = {}) {
  return importCmd(
    h,
    user,
    gymId,
    'import.commit',
    {
      batchId,
      previewHash,
      selectedRows,
      noticeVersion: 'dev',
      ...(options.reviewedDuplicates ? { reviewedDuplicates: options.reviewedDuplicates } : {}),
    },
    options.id,
  );
}
/** Imports n clean rows as the given staff member and returns the saved member IDs in row order. */
export async function importMembers(h, user, gymId, n, options = {}) {
  const rows = importRows(n, options);
  const { batchId, out } = await preview(h, user, gymId, rows);
  const previewed = ok(out, 'import.preview');
  const saved = ok(
    await commit(
      h,
      user,
      gymId,
      batchId,
      previewed.previewHash,
      rows.map((r) => r.row),
    ),
    'import.commit',
  );
  return { rows, batchId, saved, ids: saved.rows.map((r) => r.memberId) };
}

export async function savePlan(h, owner, gymId, fields = {}) {
  const planId = randomUUID();
  ok(
    await gymCmd(h, owner, gymId, 'plan.save', {
      planId,
      baseVersion: 0,
      code: fields.code ?? 'MONTH',
      name: fields.name ?? 'One month',
      durationValue: fields.durationValue ?? 1,
      durationUnit: fields.durationUnit ?? 'months',
      feePaise: fields.feePaise ?? 100000,
      freezeDays: fields.freezeDays ?? 7,
    }),
    'plan.save',
  );
  return planId;
}
export async function issueTerm(h, owner, gymId, memberId, planId, startsOn, options = {}) {
  const membershipId = randomUUID();
  const out = await gymCmd(h, owner, gymId, 'membership.issue', {
    memberId,
    expectedRevision: await revision(h, memberId),
    planId,
    planVersion: options.planVersion ?? 1,
    membershipId,
    startsOn,
    ...(options.renewalOf ? { renewalOf: options.renewalOf } : {}),
  });
  return { membershipId, out };
}
export async function payAmount(h, user, gymId, memberId, amountPaise, options = {}) {
  const paymentId = options.paymentId ?? randomUUID();
  const out = await gymCmd(
    h,
    user,
    gymId,
    'payment.record',
    {
      memberId,
      expectedRevision: await revision(h, memberId),
      paymentId,
      amountPaise,
      method: options.method ?? 'cash',
      receivedAt: options.receivedAt ?? new Date().toISOString(),
      reference: options.reference ?? '',
      note: 'Disposable fixture, not actual money',
    },
    options.id,
  );
  return { paymentId, out };
}
export const balanceOf = async (h, user, gymId, memberId) =>
  ok(await h.rpc('gym_account_v1', { p_gym: gymId, p_member: memberId }, user.token), 'account')
    .balance;

/** The shape zod's `z.uuid()` accepts (RFC 4122 versions 1 to 8, variant 10xx); the app's deep-link check uses the same one. */
export const RFC4122_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/**
 * Every `id` of every gym table (public and private: any base table with a uuid `id` and a `gym_id`) for the given gyms that is not
 * a valid RFC 4122 UUID, as `schema.table:id`. `sql` runs one statement and returns its trimmed -At output. Tables are found by
 * catalog, so one added later is covered without a list to update. `seen` is how many ids it looked at, so an empty sweep cannot pass.
 */
export function gymIdsOutsideRfc4122(sql, gymIds) {
  const tables = sql(
    `select c.table_schema||'.'||c.table_name from information_schema.columns c
       join information_schema.columns g on g.table_schema=c.table_schema and g.table_name=c.table_name and g.column_name='gym_id'
       join information_schema.tables t on t.table_schema=c.table_schema and t.table_name=c.table_name and t.table_type='BASE TABLE'
      where c.column_name='id' and c.data_type='uuid' and c.table_schema in ('public','private') order by 1`,
  )
    .split('\n')
    .filter(Boolean);
  if (!tables.length) throw new Error('No gym tables found to sweep');
  const gyms = gymIds.map((g) => `'${g}'`).join(',');
  const all = tables
    .map((t) => `select '${t}' t, id::text id from ${t} where gym_id in (${gyms})`)
    .join(' union all ');
  const lines = sql(
    `select 'bad:'||t||':'||id from (${all}) a where id !~ '${RFC4122_UUID.source}' union all select 'seen:'||count(*) from (${all}) b`,
  )
    .split('\n')
    .filter(Boolean);
  return {
    bad: lines.filter((l) => l.startsWith('bad:')).map((l) => l.slice(4)),
    seen: Number(lines.find((l) => l.startsWith('seen:')).slice(5)),
    tables,
  };
}
