import assert from 'node:assert/strict';
import { memberCommand, MEMBER_COMMAND_PATH } from './member-writes.mjs';
import { createHash, randomUUID } from 'node:crypto';
import { LOCAL_API_URL, REPO_ROOT, invokedDirectly, localDatabase } from './local-stack.mjs';
import { brief, runSuite } from './identity-harness.mjs';
import {
  activeAccount,
  adminCmd,
  createGym,
  freezeCmd,
  gate,
  grantRole,
  jobCmd,
  linkMember,
  message,
  noticeVersions,
  purgeGyms,
  seedLedger,
} from './gym-fixtures.mjs';
import {
  gymCmd,
  gymIdsOutsideRfc4122,
  importMembers,
  lifecycleCmd,
  nextPhone,
  ok,
  RFC4122_UUID,
  savePlan,
  today,
} from './g17-fixtures.mjs';

// G17.api box 3 (PRD 13.5, 22.3; AC30 gym part, AC33; AC21 export denial): the owner's gym export carries every gym table as
// CSV with a manifest and neutralised formulas, is time-limited and audited, and holds nothing of a member's private records.
// Offboarding previews its impact, needs a current export, makes the gym read-only and stops queued jobs; closing unlinks the
// register. Two linked members keep their personal histories throughout. Ledger rows leave only by the retention schedule.
// Every account, gym and row is synthetic.

const EXPORT_TABLES = [
  'gym_allocations',
  'gym_audit',
  'gym_charge_adjustments',
  'gym_charges',
  'gym_commands',
  'gym_correction_groups',
  'gym_freezes',
  'gym_import_batches',
  'gym_memberships',
  'gym_members',
  'gym_payments',
  'gym_plans',
  'gym_principal_events',
  'gym_receipt_counters',
  'gym_receipts',
  'gym_requests',
  'gym_roles',
  'gym_staff_invites',
  'gym_visits',
  'gyms',
];
const LEDGER = [
  'gym_allocations',
  'gym_principal_events',
  'gym_receipts',
  'gym_charge_adjustments',
  'gym_payments',
  'gym_receipt_counters',
  'gym_charges',
  'gym_correction_groups',
];

/** A small RFC 4180 reader for the checks: quoted cells, doubled quotes, embedded commas and line breaks. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\r' && text[i + 1] === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i += 1;
    } else cell += c;
  }
  assert.equal(quoted, false, 'unterminated quote');
  assert.equal(cell === '' && row.length === 0, true, 'the file ends with a line break');
  return rows;
}
const sha = (text) => createHash('sha256').update(text, 'utf8').digest('hex');

export async function suite({ h, check, options }) {
  const notices = await noticeVersions(h);
  const gyms = [];
  const db = localDatabase({
    projectDir: options.projectDir ?? REPO_ROOT,
    expectedApiUrl: options.expectedApiUrl ?? LOCAL_API_URL,
  });
  const sql = (text) => {
    const out = db.psql(['-At', '-c', text]);
    assert.equal(out.status, 0, out.stderr);
    return out.stdout.trim();
  };
  const restore = [];
  try {
    const make = (label) => activeAccount(h, label, notices);
    const [owner, manager, desk, member, member2, outsider, ownerB] = await Promise.all(
      ['owner', 'manager', 'desk', 'member', 'member2', 'outsider', 'ownerB'].map(make),
    );
    const gym = await createGym(h, owner, gyms);
    const gymB = await createGym(h, ownerB, gyms);
    await grantRole(h, gym, manager, 'manager');
    await grantRole(h, gym, desk, 'front_desk');
    const leaver = await make('leaver');
    await grantRole(h, gym, leaver, 'manager');
    // Runs a statement the way the lifecycle functions do (as the database owner, marked for this gym, in one transaction).
    const lifecycle = (statement) =>
      sql(
        `insert into private.gym_lifecycle_marks(gym_id,xid) values('${gym}',pg_current_xact_id()); ${statement}; delete from private.gym_lifecycle_marks where xid=pg_current_xact_id()`,
      );
    const admin = (path, o = {}) => h.call(path, { admin: true, ...o });
    const count = (table, gymId = gym) =>
      Number(sql(`select count(*) from public.${table} where gym_id='${gymId}'`));
    const ledgerCounts = () => Object.fromEntries(LEDGER.map((t) => [t, count(t)]));
    const planId = await savePlan(h, owner, gym, {
      code: 'MONTH',
      name: 'One month',
      feePaise: 100000,
    });
    const { ids } = await importMembers(h, owner, gym, 12, { prefix: 'Life' });
    // A name that would run as a spreadsheet formula, one with a comma, a quote and a line break.
    const formulaId = ids[0];
    const trickyId = ids[1];
    await admin(`/rest/v1/gym_members?id=eq.${formulaId}`, {
      method: 'PATCH',
      body: { name: '=HYPERLINK("http://example.invalid","x")' },
    });
    await admin(`/rest/v1/gym_members?id=eq.${trickyId}`, {
      method: 'PATCH',
      body: { name: 'Comma, "Quote"\nLine' },
    });
    const ledger = await seedLedger(h, gym, owner, ids[2], planId);
    // A finance correction group is a ledger record too: it must stay with the ledger and leave with it.
    sql(
      `insert into public.gym_correction_groups(id,gym_id,reason,links,actor_id) values(gen_random_uuid(),'${gym}','fixture group','[]'::jsonb,'${owner.id}')`,
    );
    await linkMember(h, ids[3], member);
    await linkMember(h, ids[4], member2);
    const otherMemberId = randomUUID();
    ok(
      await gymCmd(h, ownerB, gymB, 'member.save', {
        memberId: otherMemberId,
        name: 'Other gym member',
        ageStatus: 'adult',
        joinedOn: today(-3),
        noticeVersion: 'dev',
      }),
      'other gym member',
    );
    // PL-1: the other gym is open and holds a ledger of its own (a plan, membership, payment, receipt, allocation and a
    // correction group). The retention run for this gym must leave every one of its rows where they are.
    await seedLedger(h, gymB, ownerB, otherMemberId);
    sql(
      `insert into public.gym_correction_groups(id,gym_id,reason,links,actor_id) values(gen_random_uuid(),'${gymB}','fixture group','[]'::jsonb,'${ownerB.id}')`,
    );
    const otherLedger = Object.fromEntries(LEDGER.map((t) => [t, count(t, gymB)]));
    assert.ok(
      LEDGER.filter((t) => t !== 'gym_principal_events').every((t) => otherLedger[t] > 0),
      `the other gym's ledger is seeded in every table the retention run removes: ${JSON.stringify(otherLedger)}`,
    );

    // Personal histories of the two linked members, made with their own tokens (the control the lifecycle must leave alone).
    const weight = { [member.id]: 81.37, [member2.id]: 64.21 };
    const goalName = {
      [member.id]: `Private goal ${randomUUID()}`,
      [member2.id]: `Private goal ${randomUUID()}`,
    };
    for (const user of [member, member2]) {
      ok(
        await h.call(MEMBER_COMMAND_PATH, {
          method: 'POST',
          token: user.token,
          body: memberCommand('body_entries', {
            id: randomUUID(),
            owner_id: user.id,
            measured_at: new Date().toISOString(),
            local_date: today(),
            timezone: 'Asia/Kolkata',
            weight_kg: weight[user.id],
          }),
        }),
        'body entry',
      );
      ok(
        await h.call(MEMBER_COMMAND_PATH, {
          method: 'POST',
          token: user.token,
          body: memberCommand('goals', {
            id: randomUUID(),
            owner_id: user.id,
            name: goalName[user.id],
            goal_type: 'loss',
            metric: 'weight',
            baseline: 80,
            baseline_cutoff: new Date().toISOString(),
            start_date: today(),
            target: 75,
          }),
        }),
        'goal',
      );
    }
    const personal = async () => {
      const out = {};
      for (const user of [member, member2]) {
        const body = await h.call(`/rest/v1/body_entries?owner_id=eq.${user.id}&select=weight_kg`, {
          token: user.token,
        });
        const goals = await h.call(`/rest/v1/goals?owner_id=eq.${user.id}&select=name`, {
          token: user.token,
        });
        out[user.id] = JSON.stringify([body.data, goals.data]);
      }
      return out;
    };
    let personalBefore = await personal();
    // A command sent before offboarding: its replay must still return the stored result afterwards.
    const early = {
      id: randomUUID(),
      body: { memberId: ids[3], visitId: randomUUID(), occurredAt: new Date().toISOString() },
    };
    const earlyResult = ok(
      await gymCmd(h, desk, gym, 'visit.record', early.body, early.id),
      'a command sent before offboarding',
    );
    for (const user of [member, member2])
      assert.match(personalBefore[user.id], new RegExp(String(weight[user.id])));

    const requestExport = (user = owner, id = randomUUID()) =>
      lifecycleCmd(h, user, gym, 'export.request', {}, id);
    let exportId;
    let manifest;
    const files = {};

    await check(
      'only the owner exports: manager, front desk, a linked member, a stranger and another gym get nothing (AC21 export denial)',
      async () => {
        for (const [who, user] of [
          ['manager', manager],
          ['front desk', desk],
          ['linked member', member],
        ]) {
          const out = await requestExport(user);
          assert.equal(out.status, 403, `${who}: ${brief(out)}`);
        }
        assert.equal(gate(await requestExport(outsider)), 'not_found');
        assert.equal(gate(await requestExport(ownerB)), 'not_found');
        assert.equal(count('gym_audit') > 0, true);
        assert.equal(
          Number(sql(`select count(*) from private.gym_exports where gym_id='${gym}'`)),
          0,
          'no bundle was built for a refused request',
        );
        assert.equal(
          (await lifecycleCmd(h, owner, gym, 'export.everything', {})).status,
          400,
          'unknown operation refused',
        );
        assert.equal(
          (await lifecycleCmd(h, owner, gym, 'export.request', { trainer: 'x' })).status,
          403,
          'a health or sharing key is refused',
        );
        for (const [fn, args] of [
          ['gym_export_list_v1', { p_gym: gym }],
          ['gym_export_get_v1', { p_gym: gym, p_export: randomUUID() }],
          ['gym_export_file_v1', { p_gym: gym, p_export: randomUUID(), p_file: 'gyms.csv' }],
          ['gym_offboard_preview_v1', { p_gym: gym }],
        ]) {
          for (const user of [manager, desk, member])
            assert.equal((await h.rpc(fn, args, user.token)).status, 403, `${fn} for a non-owner`);
          assert.equal(gate(await h.rpc(fn, args, outsider.token)), 'not_found', fn);
          const anon = await h.call(`/rest/v1/rpc/${fn}`, { method: 'POST', body: args });
          assert.ok([401, 403].includes(anon.status), `${fn} anon ${anon.status}`);
        }
      },
    );
    await check(
      'the export holds every gym table as CSV plus a receipt index and a manifest whose counts and hashes match',
      async () => {
        const operation = randomUUID();
        const made = ok(await requestExport(owner, operation), 'export.request');
        exportId = made.exportId;
        assert.equal(made.status, 'ready');
        const replay = ok(await requestExport(owner, operation), 'replay');
        assert.deepEqual(replay, made, 'the same operation ID returns the same bundle');
        assert.equal(
          Number(sql(`select count(*) from private.gym_exports where gym_id='${gym}'`)),
          1,
        );
        const view = ok(
          await h.rpc('gym_export_get_v1', { p_gym: gym, p_export: exportId }, owner.token),
          'get',
        );
        manifest = view.manifest;
        assert.equal(manifest.schemaVersion, 1);
        assert.equal(manifest.moneyUnit, 'paise');
        assert.equal(manifest.gymId, gym);
        assert.deepEqual(
          manifest.files.map((f) => f.name).sort(),
          [...EXPORT_TABLES.map((t) => `${t}.csv`), 'receipts_index.csv'].sort(),
        );
        assert.ok(
          new Date(view.expiresAt) - new Date(view.createdAt) === 48 * 3600 * 1000,
          'valid for 48 hours',
        );
        for (const f of manifest.files) {
          const got = ok(
            await h.rpc(
              'gym_export_file_v1',
              { p_gym: gym, p_export: exportId, p_file: f.name },
              owner.token,
            ),
            f.name,
          );
          files[f.name] = got.content;
          assert.equal(got.sha256, f.sha256, `${f.name} hash`);
          assert.equal(sha(got.content), f.sha256);
          assert.equal(Buffer.byteLength(got.content, 'utf8'), f.bytes);
          assert.match(got.contentType, /^text\/csv/);
          const parsed = parseCsv(got.content);
          assert.deepEqual(parsed[0], f.columns, `${f.name} header`);
          assert.equal(parsed.length - 1, f.rows, `${f.name} rows`);
          if (f.table && !['gym_audit', 'gym_commands'].includes(f.table))
            assert.equal(
              f.rows,
              f.table === 'gyms' ? 1 : count(f.table),
              `${f.name} matches the database`,
            );
          if (['gym_audit', 'gym_commands'].includes(f.table))
            assert.ok(
              f.rows >= 1 && f.rows <= count(f.table),
              `${f.name} holds the history up to the request`,
            );
        }
        assert.equal(
          files['receipts_index.csv'].split('\r\n').length - 2,
          count('gym_receipts'),
          'one index line per receipt',
        );
        assert.ok(count('gym_receipts') >= 2, 'the fixture has payment and refund receipts');
      },
    );
    await check(
      'G17.api-fix1 the export ID derived from the operation ID is a valid RFC 4122 UUID, as is every other ID in the gym',
      async () => {
        assert.match(exportId, RFC4122_UUID, 'the export ID');
        // Still derived from the request's operation ID, as before, so the same request names the same export.
        assert.equal(
          sql(
            `select count(*) from public.gym_commands c where c.gym_id='${gym}' and c.kind='export.request' and private.derived_uuid(c.id::text||':export')='${exportId}'`,
          ),
          '1',
          'the export ID is derived from the operation ID',
        );
        const swept = gymIdsOutsideRfc4122(sql, [gym]);
        assert.ok(swept.seen > 20, `the sweep looked at ${swept.seen} IDs`);
        assert.ok(swept.tables.includes('private.gym_exports'));
        assert.deepEqual(swept.bad, [], `IDs outside RFC 4122: ${swept.bad.slice(0, 3)}`);
      },
    );
    await check(
      'spreadsheet formulas are neutralised, CSV quoting round-trips, and money stays a plain integer',
      async () => {
        const members = parseCsv(files['gym_members.csv']);
        const nameAt = members[0].indexOf('name');
        const phoneAt = members[0].indexOf('phone');
        const names = members.slice(1).map((r) => r[nameAt]);
        assert.ok(
          names.includes('\'=HYPERLINK("http://example.invalid","x")'),
          'the formula name has a leading apostrophe',
        );
        assert.ok(names.includes('Comma, "Quote"\nLine'), 'comma, quote and line break survive');
        const phones = members
          .slice(1)
          .map((r) => r[phoneAt])
          .filter(Boolean);
        assert.ok(
          phones.length > 0 && phones.every((p) => /^\+91[6-9]\d{9}$/.test(p)),
          'a validated phone number stays as stored, with its plus',
        );
        const adj = parseCsv(files['gym_charge_adjustments.csv']);
        const deltas = adj.slice(1).map((r) => r[adj[0].indexOf('delta_paise')]);
        assert.ok(deltas.includes('-20000'), `a negative waiver stays a plain number: ${deltas}`);
        const pay = parseCsv(files['gym_payments.csv']);
        assert.ok(pay.slice(1).some((r) => r[pay[0].indexOf('amount_paise')] === '120000'));
        for (const [name, text] of Object.entries(files))
          for (const row of parseCsv(text).slice(1))
            for (const cell of row)
              if (!/^\+91[6-9]\d{9}$/.test(cell))
                assert.doesNotMatch(cell, /^[=+@\t\r]/, `${name}: ${cell}`);
      },
    );
    await check(
      'the export carries no personal fitness record, no member account ID and no other gym',
      async () => {
        const everything = Object.values(files).join('\n');
        for (const user of [member, member2]) {
          assert.equal(everything.includes(user.id), false, 'no linked account ID');
          assert.equal(everything.includes(String(weight[user.id])), false, 'no body weight');
          assert.equal(everything.includes(goalName[user.id]), false, 'no goal');
        }
        assert.equal(parseCsv(files['gym_members.csv'])[0].includes('linked_user_id'), false);
        assert.equal(everything.includes('Other gym member'), false);
        assert.equal(everything.includes(gymB), false);
        assert.doesNotMatch(everything, /legal_hold/);
      },
    );
    await check(
      'downloads are audited, listed without file bodies, scoped to the owner, and gone after 48 hours',
      async () => {
        const audited = Number(
          sql(
            `select count(*) from public.gym_audit where gym_id='${gym}' and kind='export.download'`,
          ),
        );
        assert.equal(audited, manifest.files.length, 'one audit row per file downloaded');
        assert.equal(
          Number(sql(`select count(*) from private.gym_export_downloads where gym_id='${gym}'`)),
          manifest.files.length,
        );
        const list = ok(await h.rpc('gym_export_list_v1', { p_gym: gym }, owner.token), 'list');
        assert.equal(list.length, 1);
        assert.equal('manifest' in list[0], false);
        const crossed = await h.rpc(
          'gym_export_get_v1',
          { p_gym: gymB, p_export: exportId },
          ownerB.token,
        );
        assert.equal(crossed.status, 404, 'an export is not reachable through another gym');
        assert.match(message(crossed), /Export not found/);
        assert.equal(
          (
            await h.rpc(
              'gym_export_file_v1',
              { p_gym: gym, p_export: exportId, p_file: '../gyms.csv' },
              owner.token,
            )
          ).status,
          404,
        );
        assert.equal(
          (
            await h.rpc(
              'gym_export_file_v1',
              { p_gym: gym, p_export: exportId, p_file: 'manifest.json' },
              owner.token,
            )
          ).status,
          404,
        );
        sql(
          `update private.gym_exports set created_at=now()-interval '47 hours 59 minutes',expires_at=now()+interval '1 minute' where id='${exportId}'`,
        );
        assert.ok(
          ok(
            await h.rpc(
              'gym_export_file_v1',
              { p_gym: gym, p_export: exportId, p_file: 'gyms.csv' },
              owner.token,
            ),
            'a minute before the link ends',
          ).content.length > 5,
        );
        sql(
          `update private.gym_exports set created_at=now()-interval '3 days',expires_at=now()-interval '1 day' where id='${exportId}'`,
        );
        const gone = await h.rpc(
          'gym_export_file_v1',
          { p_gym: gym, p_export: exportId, p_file: 'gyms.csv' },
          owner.token,
        );
        assert.equal(gone.status, 410, brief(gone));
        assert.equal(
          ok(
            await h.rpc('gym_export_get_v1', { p_gym: gym, p_export: exportId }, owner.token),
            'expired view',
          ).status,
          'expired',
        );
        // The expired body is emptied by the service-role purge, without waiting for anyone to ask for a new export.
        assert.equal(
          sql(`select (purged_at is null)::text from private.gym_exports where id='${exportId}'`),
          'true',
          'the expired body is still stored until the purge runs',
        );
        for (const user of [owner, manager])
          assert.ok(
            [401, 403].includes((await h.rpc('gym_exports_purge_v1', {}, user.token)).status),
            'the purge is service-role only',
          );
        const purged = await admin('/rest/v1/rpc/gym_exports_purge_v1', {
          method: 'POST',
          body: {},
        });
        assert.ok(Number(purged.data) >= 1, `the purge emptied the expired body: ${brief(purged)}`);
        assert.equal(
          sql(
            `select (purged_at is not null)::text||':'||files::text from private.gym_exports where id='${exportId}'`,
          ),
          'true:{}',
        );
        const fresh = ok(await requestExport(), 'regenerate');
        assert.notEqual(fresh.exportId, exportId, 'an export can be regenerated');
        assert.equal(
          sql(
            `select (purged_at is not null)::text||':'||files::text from private.gym_exports where id='${exportId}'`,
          ),
          'true:{}',
          'an expired bundle is purged on the next request',
        );
        exportId = fresh.exportId;
      },
    );
    await check(
      'a gym erasure request is logged for review and erases nothing; ledger rows stay under the schedule',
      async () => {
        const before = ledgerCounts();
        const memberRows = count('gym_members');
        const operation = randomUUID();
        const logged = ok(
          await lifecycleCmd(
            h,
            owner,
            gym,
            'erasure.request',
            { memberId: ids[2], reason: 'Member asked for removal' },
            operation,
          ),
          'erasure.request',
        );
        assert.equal(logged.status, 'logged');
        assert.equal(logged.erased, false);
        assert.equal(logged.reviewRequired, true);
        assert.equal(logged.ledgerRetained, true);
        assert.deepEqual(
          ok(
            await lifecycleCmd(
              h,
              owner,
              gym,
              'erasure.request',
              { memberId: ids[2], reason: 'Member asked for removal' },
              operation,
            ),
          ),
          logged,
          'replay',
        );
        assert.equal(
          Number(sql(`select count(*) from private.gym_erasure_requests where gym_id='${gym}'`)),
          1,
        );
        assert.deepEqual(ledgerCounts(), before);
        assert.equal(count('gym_members'), memberRows);
        assert.equal(
          (
            await lifecycleCmd(h, owner, gym, 'erasure.request', {
              memberId: randomUUID(),
              reason: 'x',
            })
          ).status,
          404,
          "a member of this gym; another gym's member answers 404, not 422",
        );
        assert.equal(
          (await lifecycleCmd(h, owner, gym, 'erasure.request', { memberId: ids[5], reason: '  ' }))
            .status,
          422,
          'a reason',
        );
        assert.equal(
          (
            await lifecycleCmd(h, manager, gym, 'erasure.request', {
              memberId: ids[5],
              reason: 'x',
            })
          ).status,
          403,
        );
        assert.equal(
          ok(
            await lifecycleCmd(h, owner, gym, 'erasure.request', {
              memberId: ids[5],
              reason: 'No ledger yet',
            }),
            'no ledger',
          ).ledgerRetained,
          false,
        );
      },
    );

    // Queued work that offboarding must stop, and one export job that must stay.
    const queued = {};
    await check(
      'the offboarding preview shows the impact, and the confirmation refuses without a current export or a matching preview',
      async () => {
        queued.message = ok(
          await jobCmd(h, owner, gym, 'gym.message', { template: 'reminder', dedupeKey: 'life-1' }),
          'message job',
        ).id;
        queued.import = ok(
          await jobCmd(h, desk, gym, 'gym.import', { batch: randomUUID() }),
          'import job',
        ).id;
        queued.export = ok(await jobCmd(h, owner, gym, 'gym.export', {}), 'export job').id;
        const preview = ok(
          await h.rpc('gym_offboard_preview_v1', { p_gym: gym }, owner.token),
          'preview',
        );
        assert.equal(preview.state, 'open');
        assert.equal(preview.members, 12);
        assert.equal(preview.linkedMembers, 2);
        assert.equal(preview.queuedJobs, 2, 'the message and import jobs; the export job stays');
        assert.equal(preview.exportCurrent, true);
        assert.equal(preview.personalHistory, 'kept');
        assert.equal(preview.ledgerRetention.provisional, true);
        assert.match(preview.previewHash, /^[0-9a-f]{32}$/);
        const confirm = (body, user = owner) =>
          lifecycleCmd(h, user, gym, 'offboard.confirm', body);
        assert.equal(
          (await confirm({ previewHash: preview.previewHash, exportId }, manager)).status,
          403,
          'owner only',
        );
        assert.equal((await confirm({ exportId })).status, 409, 'a preview hash is required');
        assert.equal(
          (await confirm({ previewHash: 'a'.repeat(32), exportId })).status,
          409,
          'a stale preview',
        );
        assert.equal(
          (await confirm({ previewHash: preview.previewHash })).status,
          422,
          'an export is required',
        );
        assert.equal(
          (await confirm({ previewHash: preview.previewHash, exportId: randomUUID() })).status,
          422,
          'a ready export of this gym',
        );
        // A change after the export makes the export out of date.
        ok(
          await gymCmd(h, owner, gym, 'member.save', {
            memberId: randomUUID(),
            name: 'Late joiner',
            ageStatus: 'adult',
            joinedOn: today(),
            noticeVersion: 'dev',
          }),
          'late member',
        );
        const stale = ok(
          await h.rpc('gym_offboard_preview_v1', { p_gym: gym }, owner.token),
          'preview after a change',
        );
        assert.equal(stale.exportCurrent, false);
        assert.equal(
          (await confirm({ previewHash: stale.previewHash, exportId })).status,
          409,
          'an export older than the latest change',
        );
        assert.equal(
          sql(`select offboarded_at is null from public.gyms where id='${gym}'`),
          't',
          'nothing changed',
        );
        assert.equal(
          (await lifecycleCmd(h, owner, gym, 'close.confirm', { confirm: 'close' })).status,
          409,
          'offboard before closing',
        );
      },
    );
    let offboarded;
    await check(
      'offboarding makes the gym read-only, cancels queued reminders and imports, keeps the export job, and leaves personal histories alone',
      async () => {
        const fresh = ok(await requestExport(), 'export of the latest state');
        const preview = ok(
          await h.rpc('gym_offboard_preview_v1', { p_gym: gym }, owner.token),
          'preview',
        );
        assert.equal(preview.exportCurrent, true);
        assert.equal(preview.exportId, fresh.exportId);
        const operation = randomUUID();
        offboarded = ok(
          await lifecycleCmd(
            h,
            owner,
            gym,
            'offboard.confirm',
            { previewHash: preview.previewHash, exportId: fresh.exportId },
            operation,
          ),
          'offboard',
        );
        exportId = fresh.exportId;
        assert.equal(offboarded.status, 'offboarded');
        assert.equal(offboarded.cancelledJobs, 2);
        assert.equal(offboarded.linkedMembersKept, 2);
        assert.deepEqual(
          ok(
            await lifecycleCmd(
              h,
              owner,
              gym,
              'offboard.confirm',
              { previewHash: preview.previewHash, exportId: fresh.exportId },
              operation,
            ),
          ),
          offboarded,
          'replay',
        );
        assert.equal(
          (
            await lifecycleCmd(h, owner, gym, 'offboard.confirm', {
              previewHash: preview.previewHash,
              exportId: fresh.exportId,
            })
          ).status,
          409,
          'already offboarded',
        );
        const status = (id) =>
          sql(
            `select status||':'||coalesce(last_error_code,'') from private.jobs where id='${id}'`,
          );
        assert.equal(status(queued.message), 'cancelled:GYM_OFFBOARDED');
        assert.equal(status(queued.import), 'cancelled:GYM_OFFBOARDED');
        assert.equal(status(queued.export), 'queued:', 'the export job stays');
        assert.deepEqual(await personal(), personalBefore, 'both personal histories are unchanged');
        assert.equal(
          Number(
            sql(
              `select count(*) from public.gym_members where gym_id='${gym}' and linked_user_id is not null`,
            ),
          ),
          2,
          'offboarding alone does not unlink',
        );
        assert.ok(
          sql(
            `select count(*) from public.gym_audit where gym_id='${gym}' and kind='offboard.confirm'`,
          ) === '1',
        );
      },
    );
    await check(
      'an offboarded gym refuses every write with 423 and queues no new work, yet reads and exports still work',
      async () => {
        const refused = async (what, out) =>
          assert.equal(out.status, 423, `${what}: ${brief(out)} ${message(out)}`);
        await refused(
          'member.save',
          await gymCmd(h, owner, gym, 'member.save', {
            memberId: randomUUID(),
            name: 'After',
            ageStatus: 'adult',
            joinedOn: today(),
            noticeVersion: 'dev',
          }),
        );
        await refused(
          'payment.record',
          await gymCmd(h, owner, gym, 'payment.record', {
            memberId: ids[2],
            expectedRevision: 1,
            paymentId: randomUUID(),
            amountPaise: 100,
            method: 'cash',
            receivedAt: new Date().toISOString(),
            reference: '',
          }),
        );
        await refused(
          'plan.save',
          await gymCmd(h, owner, gym, 'plan.save', {
            planId: randomUUID(),
            baseVersion: 0,
            code: 'LATE',
            name: 'Late',
            durationValue: 1,
            durationUnit: 'months',
            feePaise: 100,
            freezeDays: 0,
          }),
        );
        await refused(
          'visit.record',
          await gymCmd(h, desk, gym, 'visit.record', {
            memberId: ids[3],
            visitId: randomUUID(),
            occurredAt: new Date().toISOString(),
          }),
        );
        await refused(
          'import',
          await h.rpc(
            'gym_import_command_v1',
            {
              p_command: {
                id: randomUUID(),
                gymId: gym,
                kind: 'import.preview',
                payload: { batchId: randomUUID(), mode: 'create', rows: [] },
              },
            },
            owner.token,
          ),
        );
        await refused(
          'gym.update',
          await adminCmd(h, owner, gym, 'gym.update', {
            name: 'Renamed',
            expectedRevision: Number(sql(`select revision from public.gyms where id='${gym}'`)),
          }),
        );
        await refused(
          'staff.invite',
          await adminCmd(h, owner, gym, 'staff.invite', {
            inviteId: randomUUID(),
            email: 'late@example.invalid',
            role: 'front_desk',
          }),
        );
        await refused(
          'freeze request',
          await freezeCmd(h, owner, gym, 'request', {
            memberId: ids[2],
            freezeId: randomUUID(),
            membershipId: ledger.membershipId,
            startsOn: today(8),
            endsOn: today(9),
            reason: 'Late',
          }),
        );
        await refused(
          'new message job',
          await jobCmd(h, owner, gym, 'gym.message', { template: 'reminder', dedupeKey: 'late' }),
        );
        for (const [table, patch] of [
          ['gym_members', { notes: 'late' }],
          ['gym_plans', { name: 'late' }],
          ['gym_roles', { revoked_at: new Date().toISOString() }],
        ]) {
          const out = await admin(`/rest/v1/${table}?gym_id=eq.${gym}`, {
            method: 'PATCH',
            body: patch,
          });
          assert.ok(!out.ok, `${table} is read-only even for the service role: ${brief(out)}`);
        }
        assert.equal(
          ok(
            await jobCmd(h, owner, gym, 'gym.export', { dedupeKey: 'after' }),
            'an export job can still be queued',
          ).kind,
          'gym.export',
        );
        assert.equal(
          ok(
            await jobCmd(h, owner, gym, 'gym.retention', { dedupeKey: 'retention-after' }),
            'the retention job can still be queued',
          ).kind,
          'gym.retention',
        );
        assert.deepEqual(
          ok(
            await gymCmd(h, desk, gym, 'visit.record', early.body, early.id),
            'replay of a command sent before offboarding',
          ),
          earlyResult,
          'a replay returns the stored result, not 423',
        );
        assert.equal(
          (
            await gymCmd(
              h,
              desk,
              gym,
              'visit.record',
              { ...early.body, visitId: randomUUID() },
              early.id,
            )
          ).ok,
          false,
          'the same ID with another body is still refused',
        );
        assert.equal(
          ok(await h.rpc('gym_register_v1', { p_gym: gym, p_query: {} }, owner.token), 'register')
            .rows.length > 0,
          true,
        );
        assert.equal(
          ok(
            await h.rpc('gym_account_v1', { p_gym: gym, p_member: ids[2] }, owner.token),
            'account',
          ).member.id,
          ids[2],
        );
        const again = ok(await requestExport(), 'a new export while read-only');
        assert.ok(
          ok(
            await h.rpc(
              'gym_export_file_v1',
              { p_gym: gym, p_export: again.exportId, p_file: 'gym_payments.csv' },
              owner.token,
            ),
            'download',
          ).content.length > 10,
        );
        assert.equal(
          ok(await h.rpc('gym_offboard_preview_v1', { p_gym: gym }, owner.token), 'preview').state,
          'read_only',
        );
        assert.deepEqual(await personal(), personalBefore);
      },
    );

    await check(
      'an offboarded gym still lets the owner revoke staff access, but grants, promotions and ownership transfers stay refused; a hand-set lifecycle setting bypasses nothing',
      async () => {
        const roleRevision = (user) =>
          Number(
            sql(
              `select revision from public.gym_roles where gym_id='${gym}' and user_id='${user.id}'`,
            ),
          );
        const register = (user) =>
          h.rpc('gym_register_v1', { p_gym: gym, p_query: {} }, user.token);
        assert.equal((await register(leaver)).ok, true, 'a manager reads the register');
        const promote = await adminCmd(h, owner, gym, 'staff.change_role', {
          userId: desk.id,
          role: 'manager',
          expectedRevision: roleRevision(desk),
        });
        assert.equal(promote.status, 423, `promotion: ${brief(promote)}`);
        const transfer = await adminCmd(h, owner, gym, 'staff.transfer_owner', {
          toUserId: manager.id,
        });
        assert.ok([403, 423].includes(transfer.status), `transfer: ${brief(transfer)}`);
        assert.equal(
          sql(`select role from public.gym_roles where gym_id='${gym}' and user_id='${owner.id}'`),
          'owner',
        );
        const revoked = await adminCmd(h, owner, gym, 'staff.revoke', {
          userId: leaver.id,
          expectedRevision: roleRevision(leaver),
        });
        assert.equal(revoked.ok, true, `revoke: ${brief(revoked)} ${message(revoked)}`);
        assert.equal(
          (await register(leaver)).status,
          404,
          'the revoked manager no longer reads the register',
        );
        assert.equal(
          sql(
            `select (revoked_at is not null)::text from public.gym_roles where gym_id='${gym}' and user_id='${leaver.id}'`,
          ),
          'true',
        );
        // A revoke is the only role change that passes: the role itself cannot change in the same write.
        const sneaky = db.psql(
          ['-q'],
          `begin;\nupdate public.gym_roles set role='manager',revoked_at=now() where gym_id='${gym}' and user_id='${desk.id}';\nrollback;\n`,
        );
        assert.match(
          `${sneaky.stderr}`,
          /offboarded and read-only/,
          'a revoke that also widens a role is refused',
        );
        // The old bypass was a setting any session could set. It must open nothing now.
        for (const statement of [
          `update public.gym_plans set name='bypass' where gym_id='${gym}'`,
          `update public.gyms set name='bypass' where id='${gym}'`,
        ]) {
          const attempt = db.psql(
            ['-q'],
            `begin;\nselect set_config('fitlog.gym_lifecycle','${gym}',true);\n${statement};\nrollback;\n`,
          );
          assert.match(`${attempt.stderr}`, /offboarded and read-only/, statement);
        }
      },
    );

    await check(
      'the gym row does not show who offboarded it or any legal hold to front desk or a linked member',
      async () => {
        for (const user of [desk, member]) {
          const out = await h.call(`/rest/v1/gyms?id=eq.${gym}&select=*`, { token: user.token });
          assert.equal(out.data.length, 1, 'the gym is readable by this role');
          for (const key of Object.keys(out.data[0]))
            assert.doesNotMatch(key, /legal_hold|offboarded_by/, key);
          assert.equal(JSON.stringify(out.data).includes('Fixture hold'), false);
        }
        for (const table of ['gym_lifecycle_state', 'gym_exports', 'retention_schedule']) {
          assert.ok(
            !(await h.call(`/rest/v1/${table}?select=*`, { token: owner.token })).ok,
            `${table} is not exposed`,
          );
        }
      },
    );

    const before = {};
    await check(
      'closing unlinks the register and ends staff access, while both members keep their accounts and personal histories and the ledger stays',
      async () => {
        Object.assign(before, ledgerCounts(), { members: count('gym_members') });
        assert.equal(
          (await lifecycleCmd(h, owner, gym, 'close.confirm', {})).status,
          422,
          'an explicit confirmation',
        );
        assert.equal(
          (await lifecycleCmd(h, manager, gym, 'close.confirm', { confirm: 'close' })).status,
          403,
        );
        const closed = ok(
          await lifecycleCmd(h, owner, gym, 'close.confirm', { confirm: 'close' }),
          'close',
        );
        assert.equal(closed.status, 'closed');
        assert.equal(closed.unlinkedMembers, 2);
        assert.equal(closed.ledgerRetention.provisional, true);
        assert.equal(closed.ledgerRetention.months, null, 'no period is set while DEC-04 is open');
        assert.equal(closed.ledgerRetention.removableAfter, null, 'so nothing becomes removable');
        assert.equal(
          Number(
            sql(
              `select count(*) from public.gym_members where gym_id='${gym}' and linked_user_id is not null`,
            ),
          ),
          0,
        );
        assert.equal(count('gym_members'), before.members, 'register rows stay');
        assert.deepEqual(ledgerCounts(), Object.fromEntries(LEDGER.map((t) => [t, before[t]])));
        assert.equal(
          gate(await h.rpc('gym_register_v1', { p_gym: gym, p_query: {} }, owner.token)),
          'not_found',
          'staff access ended',
        );
        assert.equal(
          gate(await h.rpc('gym_account_v1', { p_gym: gym, p_member: ids[3] }, member.token)),
          'not_found',
          'the member no longer sees the gym',
        );
        assert.equal(
          gate(await lifecycleCmd(h, owner, gym, 'export.request', {})),
          'not_found',
          'a closed gym builds no new export',
        );
        assert.deepEqual(
          await personal(),
          personalBefore,
          'both personal histories survive closure',
        );
        const stillHere = await h.call(`/rest/v1/body_entries?owner_id=eq.${member.id}&select=id`, {
          token: member.token,
        });
        assert.equal(stillHere.data.length, 1);
        ok(
          await h.call(MEMBER_COMMAND_PATH, {
            method: 'POST',
            token: member2.token,
            body: memberCommand('body_entries', {
              id: randomUUID(),
              owner_id: member2.id,
              measured_at: new Date().toISOString(),
              local_date: today(),
              timezone: 'Asia/Kolkata',
              weight_kg: 64.5,
            }),
          }),
          'the member can still write their own record',
        );
        personalBefore = await personal();
      },
    );
    await check(
      'the owner can still download the unexpired export after closure; a stranger and the closed gym staff cannot',
      async () => {
        const got = ok(
          await h.rpc(
            'gym_export_file_v1',
            { p_gym: gym, p_export: exportId, p_file: 'gym_receipts.csv' },
            owner.token,
          ),
          'download after closure',
        );
        assert.ok(got.content.length > 10);
        assert.equal(
          gate(
            await h.rpc(
              'gym_export_file_v1',
              { p_gym: gym, p_export: exportId, p_file: 'gym_receipts.csv' },
              outsider.token,
            ),
          ),
          'not_found',
        );
        assert.equal(
          gate(
            await h.rpc(
              'gym_export_file_v1',
              { p_gym: gym, p_export: exportId, p_file: 'gym_receipts.csv' },
              manager.token,
            ),
          ),
          'not_found',
          'staff access ended with the closure',
        );
      },
    );

    await check(
      'expired export bodies are emptied by the retention run and the sweep, even with no retention period or under a legal hold',
      async () => {
        const run = () =>
          admin('/rest/v1/rpc/gym_retention_run_v1', { method: 'POST', body: { p_gym: gym } });
        const state = (id) =>
          sql(
            `select (purged_at is not null)::text||':'||files::text from private.gym_exports where id='${id}'`,
          );
        const spare = () =>
          sql(
            `insert into private.gym_exports(id,gym_id,requested_by,fingerprint,manifest,files,expires_at,created_at) select gen_random_uuid(),gym_id,requested_by,fingerprint,manifest,'{"x.csv":"synthetic"}'::jsonb,now()-interval '1 day',now()-interval '3 days' from private.gym_exports where id='${exportId}' returning id`,
          ).split('\n')[0];
        sql(
          `update private.gym_exports set created_at=now()-interval '3 days',expires_at=now()-interval '1 day' where id='${exportId}'`,
        );
        assert.notEqual(state(exportId), 'true:{}');
        const first = ok(await run(), 'run with no period');
        assert.equal(first.reason, 'kept_by_schedule');
        assert.equal(state(exportId), 'true:{}', 'the body is gone although no period is set');
        const held = spare();
        lifecycle(
          `insert into private.gym_lifecycle_state(gym_id,legal_hold_at,legal_hold_note) values('${gym}',now(),'Fixture hold') on conflict(gym_id) do update set legal_hold_at=excluded.legal_hold_at`,
        );
        assert.equal(ok(await run(), 'run on hold').reason, 'legal_hold');
        assert.equal(state(held), 'true:{}', 'the body is gone under a legal hold');
        lifecycle(
          `update private.gym_lifecycle_state set legal_hold_at=null where gym_id='${gym}'`,
        );
        const swept = spare();
        for (const user of [owner, manager])
          assert.ok(
            [401, 403].includes((await h.rpc('gym_retention_sweep_v1', {}, user.token)).status),
            'the sweep is service-role only',
          );
        const out = await admin('/rest/v1/rpc/gym_retention_sweep_v1', {
          method: 'POST',
          body: {},
        });
        assert.ok(out.data.exportBodiesPurged >= 1, `the sweep emptied the body: ${brief(out)}`);
        assert.equal(state(swept), 'true:{}');
        assert.equal(out.data.gymsFailed, 0, 'no closed gym failed its retention run');
      },
    );

    await check(
      'ledger rows follow the retention schedule: kept while the period runs, under legal hold and when the schedule keeps all; removed only after',
      async () => {
        const run = () =>
          admin('/rest/v1/rpc/gym_retention_run_v1', { method: 'POST', body: { p_gym: gym } });
        const keep = Object.fromEntries(LEDGER.map((t) => [t, before[t]]));
        // The seeded schedule sets no period (DEC-04 is open); a test sets its own explicit period and restores the original.
        const original = sql(
          `select coalesce(retain_months::text,'null') from private.retention_schedule where kind='gym_ledger'`,
        );
        assert.equal(
          original,
          'null',
          'the seeded retention period is null: every ledger row is kept',
        );
        restore.push(
          `update private.retention_schedule set retain_months=${original} where kind='gym_ledger'`,
        );
        for (const user of [owner, manager])
          assert.ok(
            [401, 403].includes(
              (await h.rpc('gym_retention_run_v1', { p_gym: gym }, user.token)).status,
            ),
            'the retention job is service-role only',
          );
        assert.ok(
          [401, 403].includes(
            (
              await h.call('/rest/v1/rpc/gym_retention_run_v1', {
                method: 'POST',
                body: { p_gym: gym },
              })
            ).status,
          ),
        );
        assert.equal(ok(await run(), 'run with no period').reason, 'kept_by_schedule');
        assert.deepEqual(ledgerCounts(), keep);
        sql(`update private.retention_schedule set retain_months=12 where kind='gym_ledger'`);
        // Closed just now: nothing may go.
        assert.equal(ok(await run(), 'run').reason, 'period_not_elapsed');
        assert.deepEqual(ledgerCounts(), keep);
        // The database refuses removal and change by any writer, the service role included.
        for (const table of ['gym_receipts', 'gym_payments', 'gym_charges', 'gym_allocations']) {
          const del = await admin(`/rest/v1/${table}?gym_id=eq.${gym}`, { method: 'DELETE' });
          assert.equal(del.ok, false, `${table} cannot be deleted inside the period`);
        }
        assert.equal(
          (
            await admin(`/rest/v1/gym_payments?gym_id=eq.${gym}`, {
              method: 'PATCH',
              body: { note: 'edit' },
            })
          ).ok,
          false,
          'a payment cannot be edited',
        );
        assert.deepEqual(ledgerCounts(), keep);
        // One minute short of the period: still kept. One minute past it, with a hold: still kept.
        lifecycle(
          `update public.gyms set closed_at=now()-interval '12 months'+interval '1 minute' where id='${gym}'`,
        );
        assert.equal(ok(await run(), 'run a minute early').reason, 'period_not_elapsed');
        assert.equal(
          (await admin(`/rest/v1/gym_receipts?gym_id=eq.${gym}`, { method: 'DELETE' })).ok,
          false,
          'the database also keeps the rows a minute before the period ends',
        );
        assert.deepEqual(ledgerCounts(), keep);
        lifecycle(
          `update public.gyms set closed_at=now()-interval '12 months'-interval '1 minute' where id='${gym}'; insert into private.gym_lifecycle_state(gym_id,legal_hold_at,legal_hold_note) values('${gym}',now(),'Fixture hold') on conflict(gym_id) do update set legal_hold_at=excluded.legal_hold_at,legal_hold_note=excluded.legal_hold_note`,
        );
        assert.equal(ok(await run(), 'run on hold').reason, 'legal_hold');
        assert.equal(
          (await admin(`/rest/v1/gym_receipts?gym_id=eq.${gym}`, { method: 'DELETE' })).ok,
          false,
          'a hold blocks direct deletion too',
        );
        assert.deepEqual(ledgerCounts(), keep);
        // Hold released, schedule keeps everything.
        sql(`update private.retention_schedule set retain_months=null where kind='gym_ledger'`);
        lifecycle(
          `update private.gym_lifecycle_state set legal_hold_at=null,legal_hold_note=null where gym_id='${gym}'`,
        );
        assert.equal(ok(await run(), 'run kept').reason, 'kept_by_schedule');
        assert.equal(
          (await admin(`/rest/v1/gym_charges?gym_id=eq.${gym}`, { method: 'DELETE' })).ok,
          false,
          'a null period keeps every row',
        );
        assert.deepEqual(ledgerCounts(), keep);
        // The schedule is 12 months again and the period has run: now the ledger goes, and only the ledger.
        sql(`update private.retention_schedule set retain_months=12 where kind='gym_ledger'`);
        const auditBefore = count('gym_audit');
        const removed = ok(await run(), 'run removed');
        assert.equal(removed.status, 'removed');
        for (const table of LEDGER)
          assert.equal(removed.removed[table], keep[table], `${table} removed count`);
        for (const table of LEDGER) assert.equal(count(table), 0, `${table} empty`);
        assert.deepEqual(
          Object.fromEntries(LEDGER.map((t) => [t, count(t, gymB)])),
          otherLedger,
          "the retention run removes only this gym's ledger: another gym's rows are all still there",
        );
        assert.equal(
          count('gym_members'),
          before.members,
          'register rows are not part of the ledger schedule',
        );
        assert.equal(
          count('gym_audit'),
          auditBefore + 1,
          'the run is audited and the audit trail is kept',
        );
        assert.deepEqual(
          await personal(),
          personalBefore,
          'personal histories are never part of it',
        );
        assert.equal(ok(await run(), 'second run').status, 'removed', 'a repeat run is harmless');
      },
    );
  } finally {
    for (const statement of restore) sql(statement);
    const problems = await purgeGyms(h, gyms, options);
    if (problems.length) throw new Error(`Fixture cleanup needs attention: ${problems.join('; ')}`);
  }
}

export const main = (options) => runSuite('gym lifecycle', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
