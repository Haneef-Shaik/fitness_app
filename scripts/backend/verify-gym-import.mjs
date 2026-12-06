import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { LOCAL_API_URL, REPO_ROOT, invokedDirectly, localDatabase } from './local-stack.mjs';
import { brief, runSuite } from './identity-harness.mjs';
import {
  activeAccount,
  createGym,
  gate,
  grantRole,
  linkMember,
  message,
  noticeVersions,
  purgeGyms,
} from './gym-fixtures.mjs';
import {
  commit,
  gymIdsOutsideRfc4122,
  importMembers,
  importRows,
  nextPhone,
  ok,
  preview,
  RFC4122_UUID,
  savePlan,
  today,
} from './g17-fixtures.mjs';

// G17.api box 1 (PRD 12.3; AC06): a preview of up to 2,000 rows shows row errors and duplicates, saves nothing, and an import
// commit saves only the selected rows, in one idempotent batch, with no invite, no payment and no receipt. Every account, gym
// and row is synthetic.

/** Node oracle for private.derived_uuid: md5 of the seed, version nibble 3, variant nibble 8 + (nibble & 3), nothing else changed. */
function jsDerive(seed) {
  const h = createHash('md5').update(seed).digest('hex');
  const variant = ((parseInt(h[16], 16) & 3) | 8).toString(16);
  const s = `${h.slice(0, 12)}3${h.slice(13, 16)}${variant}${h.slice(17)}`;
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}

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
  try {
    const make = (label) => activeAccount(h, label, notices);
    const [owner, manager, desk, member, outsider, ownerB] = await Promise.all(
      ['owner', 'manager', 'desk', 'member', 'outsider', 'ownerB'].map(make),
    );
    const gym = await createGym(h, owner, gyms);
    const gymB = await createGym(h, ownerB, gyms);
    await grantRole(h, gym, manager, 'manager');
    await grantRole(h, gym, desk, 'front_desk');
    const admin = (path, o = {}) => h.call(path, { admin: true, ...o });
    const count = async (table, gymId = gym) =>
      Number(sql(`select count(*) from public.${table} where gym_id='${gymId}'`));
    const planId = await savePlan(h, owner, gym, {
      code: 'MONTH',
      name: 'One month',
      feePaise: 100000,
    });
    await savePlan(h, owner, gym, {
      code: 'FIXED30',
      name: '30 days',
      durationValue: 30,
      durationUnit: 'days',
      feePaise: 60000,
    });

    // One existing member (for the duplicate-with-existing check) and the AC06 file: 150 valid rows plus invalid and duplicate ones.
    const existingPhone = nextPhone();
    const existing = (
      await importMembers(h, owner, gym, 1, {
        prefix: 'Existing',
        extra: () => ({ phone: existingPhone }),
      })
    ).ids[0];
    const valid = importRows(150, {
      prefix: 'Valid',
      extra: (i) =>
        i < 10
          ? {
              plan_code: 'MONTH',
              starts_on: '2026-12-01',
              opening_due: i === 0 ? '0.29' : i === 1 ? '12.5' : '250',
            }
          : i < 15
            ? {
                plan_code: 'FIXED30',
                starts_on: '2026-12-01',
                ends_on: '2026-12-31',
                tags: 'vip; morning',
              }
            : {},
    });
    const bad = (extra, label) => ({ ...importRows(1, { prefix: label })[0], ...extra });
    const invalid = [
      bad({ name: '' }, 'noname'),
      bad({ phone: '12345' }, 'badphone'),
      bad({ phone: '+919999' }, 'shortphone'),
      bad({ joined_on: '2026-02-30' }, 'baddate'),
      bad({ joined_on: '01/12/2026' }, 'slashdate'),
      bad({ age_status: 'minor' }, 'minor'),
      bad({ age_status: '' }, 'noage'),
      bad({ plan_code: 'NOSUCH', starts_on: '2026-12-01' }, 'noplan'),
      bad({ plan_code: 'MONTH' }, 'nostart'),
      bad({ plan_code: 'MONTH', starts_on: '2026-12-05', ends_on: '2026-12-01' }, 'endbefore'),
      bad({ opening_due: '1,000' }, 'comma'),
      bad({ opening_due: '12.345' }, 'threedp'),
      bad({ opening_due: '1e3' }, 'exp'),
      bad({ opening_due: '-5' }, 'negative'),
      bad({ phone: 9876543210 }, 'numberphone'),
      bad({ email: 'not-an-email' }, 'bademail'),
    ];
    const dups = [
      bad({ phone: existingPhone }, 'dupexisting'),
      bad({ phone: valid[20].phone }, 'dupinfile'),
      bad({ external_member_id: valid[21].external_member_id }, 'dupext'),
    ];
    const rows = [...valid, ...invalid, ...dups].map((r, i) => ({ ...r, row: i + 2 }));
    const membersBefore = await count('gym_members');
    let first;
    await check(
      'AC06 preview of a mixed file shows row errors and duplicates and saves nothing',
      async () => {
        const before = {
          members: membersBefore,
          charges: await count('gym_charges'),
          payments: await count('gym_payments'),
          memberships: await count('gym_memberships'),
        };
        const { batchId, out } = await preview(h, owner, gym, rows);
        first = { batchId, data: ok(out, 'preview') };
        assert.deepEqual(first.data.summary, {
          rows: rows.length,
          valid: 150,
          errors: invalid.length,
          duplicates: dups.length,
          updates: 0,
        });
        const byRow = new Map(first.data.rows.map((r) => [r.row, r]));
        const errorCodes = {
          noname: 'NAME_REQUIRED',
          badphone: 'PHONE_INVALID',
          shortphone: 'PHONE_INVALID',
          baddate: 'JOINED_ON_INVALID',
          slashdate: 'JOINED_ON_INVALID',
          minor: 'MINOR_DISABLED',
          noage: 'AGE_STATUS_REQUIRED',
          noplan: 'PLAN_UNKNOWN',
          nostart: 'STARTS_ON_REQUIRED',
          endbefore: 'ENDS_BEFORE_START',
          comma: 'OPENING_DUE_INVALID',
          threedp: 'OPENING_DUE_INVALID',
          exp: 'OPENING_DUE_INVALID',
          negative: 'OPENING_DUE_INVALID',
          numberphone: 'VALUE_NOT_TEXT',
          bademail: 'EMAIL_INVALID',
        };
        for (const [label, code] of Object.entries(errorCodes)) {
          const row = rows.find(
            (r) => r.name === `${label} 1` || (label === 'noname' && r.name === ''),
          );
          const result = byRow.get(row.row);
          assert.equal(result.status, 'error', label);
          assert.ok(result.errors.includes(code), `${label}: ${result.errors}`);
        }
        const dupRows = dups.map((d, i) => byRow.get(rows[150 + invalid.length + i].row));
        assert.deepEqual(
          dupRows.map((r) => r.status),
          ['duplicate', 'duplicate', 'duplicate'],
        );
        assert.equal(dupRows[0].duplicate.reason, 'phone');
        assert.equal(dupRows[0].duplicate.memberId, existing);
        assert.equal(dupRows[1].duplicate.reason, 'in_file');
        assert.equal(dupRows[2].duplicate.reason, 'in_file');
        // The original row numbers survive, exact paise are shown, and the end date a plan computes is shown with its "valid through".
        assert.deepEqual(byRow.get(2).normalized.openingDuePaise, 29);
        assert.equal(byRow.get(3).normalized.openingDuePaise, 1250);
        assert.equal(byRow.get(2).normalized.validThrough, '2026-12-31');
        assert.equal(byRow.get(2).normalized.endsOn, '2027-01-01');
        assert.equal(byRow.get(12).normalized.endsOn, '2026-12-31');
        assert.equal(byRow.get(12).normalized.validThrough, '2026-12-30');
        assert.deepEqual(byRow.get(12).normalized.tags, ['vip', 'morning']);
        // Nothing was created by a preview.
        assert.equal(await count('gym_members'), before.members);
        assert.equal(await count('gym_charges'), before.charges);
        assert.equal(await count('gym_payments'), before.payments);
        assert.equal(await count('gym_memberships'), before.memberships);
      },
    );
    await check(
      'AC06 a preview is replayed by its operation ID and a changed file under the same ID is refused',
      async () => {
        const id = randomUUID();
        const small = importRows(3, { prefix: 'Replay' });
        const one = await preview(h, owner, gym, small, { id });
        const again = await h.rpc(
          'gym_import_command_v1',
          {
            p_command: {
              id,
              gymId: gym,
              kind: 'import.preview',
              payload: {
                batchId: one.batchId,
                mode: 'create',
                fileName: 'fixture.csv',
                rows: small,
              },
            },
          },
          owner.token,
        );
        assert.deepEqual(ok(again), ok(one.out), 'identical replay returns the stored outcome');
        const changed = await h.rpc(
          'gym_import_command_v1',
          {
            p_command: {
              id,
              gymId: gym,
              kind: 'import.preview',
              payload: { batchId: one.batchId, mode: 'create', fileName: 'other.csv', rows: small },
            },
          },
          owner.token,
        );
        assert.equal(changed.status, 400, brief(changed));
        const reused = await preview(h, owner, gym, small, { batchId: one.batchId });
        assert.equal(reused.out.status, 409, 'a batch ID is used once');
      },
    );
    let committed;
    await check(
      'AC06 commit saves only the selected valid rows: no invite, no payment, no receipt, a labelled opening balance',
      async () => {
        const selected = [
          ...valid.slice(0, 40).map((_, i) => i + 2),
          ...valid.slice(100, 110).map((_, i) => i + 102),
        ];
        const charges0 = await count('gym_charges');
        const jobs0 = Number(sql(`select count(*) from private.jobs where gym_id='${gym}'`));
        const invites0 = await count('gym_staff_invites');
        const out = await commit(h, owner, gym, first.batchId, first.data.previewHash, selected);
        committed = { selected, data: ok(out, 'commit') };
        assert.equal(committed.data.saved, 50);
        assert.equal(committed.data.updated, 0);
        assert.equal(
          await count('gym_members'),
          membersBefore + 50,
          'exactly the selected rows were saved',
        );
        const names = (
          await admin(`/rest/v1/gym_members?gym_id=eq.${gym}&select=name&name=like.Valid*`)
        ).data.map((m) => m.name);
        assert.equal(names.length, 50);
        assert.ok(!names.includes('Valid 60'), 'an unselected valid row is skipped');
        // The report says what happened to every row of the file.
        const report = ok(
          await h.rpc('gym_import_get_v1', { p_gym: gym, p_batch: first.batchId }, owner.token),
          'report',
        );
        const outcomes = Object.fromEntries(report.rows.map((r) => [r.row, r.outcome]));
        assert.equal(Object.values(outcomes).filter((o) => o === 'saved').length, 50);
        assert.equal(Object.values(outcomes).filter((o) => o === 'error').length, invalid.length);
        assert.equal(
          outcomes[rows.length + 1],
          'skipped',
          'a duplicate that was not selected is skipped',
        );
        // Opening balance: one labelled charge per row with an amount, dated at the import, and no membership fee is invented.
        const opening = (
          await admin(
            `/rest/v1/gym_charges?gym_id=eq.${gym}&kind=eq.opening_balance&select=amount_paise,label,due_on,membership_id`,
          )
        ).data;
        assert.equal(opening.length, 10, 'rows 2 to 11 carry an opening due');
        assert.ok(
          opening.every(
            (c) =>
              c.label === 'Opening balance (imported)' &&
              c.membership_id === null &&
              c.due_on === today(),
          ),
        );
        assert.deepEqual(
          opening.map((c) => c.amount_paise).sort((a, b) => a - b),
          [29, 1250, 25000, 25000, 25000, 25000, 25000, 25000, 25000, 25000],
        );
        assert.equal(
          await count('gym_charges'),
          charges0 + 10,
          'no membership fee charge is created from an import',
        );
        assert.equal(await count('gym_payments'), 0, 'no payment is created');
        assert.equal(await count('gym_receipts'), 0, 'no receipt is created');
        assert.equal(
          Number(sql(`select count(*) from private.jobs where gym_id='${gym}'`)),
          jobs0,
          'no message or invite job is queued',
        );
        assert.equal(await count('gym_staff_invites'), invites0, 'no invitation is created');
        const memberships = (
          await admin(
            `/rest/v1/gym_memberships?gym_id=eq.${gym}&select=snapshot,starts_on,ends_on,original_ends_on,renewal_of`,
          )
        ).data;
        assert.equal(
          memberships.length,
          15,
          'imported terms are snapshots with the plan at import',
        );
        assert.equal(
          memberships.filter((m) => m.snapshot.code === 'MONTH' && m.snapshot.fee_paise === 100000)
            .length,
          10,
        );
        assert.equal(
          memberships.filter((m) => m.snapshot.code === 'FIXED30' && m.snapshot.fee_paise === 60000)
            .length,
          5,
        );
        assert.ok(
          memberships.every((m) => m.renewal_of === null && m.ends_on === m.original_ends_on),
        );
      },
    );
    await check(
      'AC06 imported members are numbered in row order and keep their external IDs',
      async () => {
        const list = (
          await admin(
            `/rest/v1/gym_members?gym_id=eq.${gym}&select=number,name,external_id&order=number&name=like.Valid*`,
          )
        ).data;
        assert.equal(list[0].name, 'Valid 1');
        assert.equal(list[0].external_id, 'EXT-Valid-1');
        assert.deepEqual(
          list.map((m) => m.number),
          [...list.map((m) => m.number)].sort((a, b) => a - b),
        );
        assert.equal(new Set(list.map((m) => m.number)).size, 50);
      },
    );
    await check(
      'AC06 a retry of the same commit is idempotent and a different selection or preview is refused',
      async () => {
        const members = await count('gym_members');
        const retry = await commit(
          h,
          owner,
          gym,
          first.batchId,
          first.data.previewHash,
          committed.selected,
        );
        assert.deepEqual(
          ok(retry),
          committed.data,
          'a new operation ID with the same selection returns the same result',
        );
        assert.equal(await count('gym_members'), members);
        const different = await commit(
          h,
          owner,
          gym,
          first.batchId,
          first.data.previewHash,
          committed.selected.slice(1),
        );
        assert.equal(different.status, 409, brief(different));
        assert.equal(await count('gym_members'), members);
      },
    );
    await check('AC06 rows with errors and unreviewed duplicates cannot be saved', async () => {
      const second = await preview(
        h,
        owner,
        gym,
        [
          ...importRows(3, { prefix: 'Mix' }),
          bad({ phone: '1' }, 'mixbad'),
          bad({ phone: existingPhone }, 'mixdup'),
        ].map((r, i) => ({ ...r, row: i + 2 })),
      );
      const p = ok(second.out);
      const members = await count('gym_members');
      const withError = await commit(h, owner, gym, second.batchId, p.previewHash, [2, 5]);
      assert.equal(withError.status, 422, brief(withError));
      assert.match(message(withError), /Rows with errors/);
      const withDup = await commit(h, owner, gym, second.batchId, p.previewHash, [2, 6]);
      assert.equal(withDup.status, 422);
      assert.match(message(withDup), /explicit review/);
      assert.equal(await count('gym_members'), members, 'a refused commit saves nothing');
      const empty = await commit(h, owner, gym, second.batchId, p.previewHash, []);
      assert.equal(empty.status, 422);
      const stale = await commit(h, owner, gym, second.batchId, 'stale-hash', [2]);
      assert.equal(stale.status, 409, brief(stale));
      // The owner may save a possible duplicate only by naming it; the register row it creates is a separate person row.
      const reviewed = ok(
        await commit(h, owner, gym, second.batchId, p.previewHash, [2, 6], {
          reviewedDuplicates: [6],
        }),
        'reviewed duplicate',
      );
      assert.equal(reviewed.saved, 2);
      const phones = (
        await admin(
          `/rest/v1/gym_members?gym_id=eq.${gym}&phone=eq.${encodeURIComponent(existingPhone)}&select=id,linked_user_id`,
        )
      ).data;
      assert.equal(phones.length, 2);
      assert.ok(
        phones.every((m) => m.linked_user_id === null),
        'a shared phone leaves linking unresolved',
      );
    });
    await check(
      'AC06 a reviewed duplicate that repeats an external ID, in the register or in the same file, saves without a second copy of the ID',
      async () => {
        const held = (
          await admin(
            `/rest/v1/gym_members?gym_id=eq.${gym}&external_id=not.is.null&select=external_id&limit=1`,
          )
        ).data[0].external_id;
        const fresh = `FRESH-${randomUUID().slice(0, 8)}`;
        const file = [
          bad({ external_member_id: held }, 'extheld'),
          bad({ external_member_id: fresh }, 'extnew1'),
          bad({ external_member_id: fresh }, 'extnew2'),
        ].map((r, i) => ({ ...r, row: i + 2 }));
        const prior = await count('gym_members');
        const p = await preview(h, owner, gym, file);
        const data = ok(p.out, 'preview');
        assert.equal(
          data.summary.errors,
          0,
          JSON.stringify(data.rows.map((r) => [r.row, r.status])),
        );
        const flagged = data.rows.filter((r) => r.status === 'duplicate').map((r) => r.row);
        assert.ok(flagged.includes(2), 'the register already holds this external ID');
        const saved = ok(
          await commit(h, owner, gym, p.batchId, data.previewHash, [2, 3, 4], {
            reviewedDuplicates: flagged,
          }),
          'commit',
        );
        assert.equal(saved.saved, 3, 'every selected row is saved; none is a server error');
        assert.equal(await count('gym_members'), prior + 3);
        assert.equal(
          (
            await admin(
              `/rest/v1/gym_members?gym_id=eq.${gym}&external_id=eq.${encodeURIComponent(held)}&select=id`,
            )
          ).data.length,
          1,
          'the register still has one member with the original external ID',
        );
        assert.ok(
          (await admin(`/rest/v1/gym_members?gym_id=eq.${gym}&external_id=eq.${fresh}&select=id`))
            .data.length <= 1,
          'a new external ID is held once',
        );
      },
    );
    await check(
      'AC06 a preview creates no job, no staff invite and no payment; a committed batch keeps no raw file cells',
      async () => {
        const q = (table) =>
          admin(`/rest/v1/${table}?gym_id=eq.${gym}&select=id`).then((r) => r.data.length);
        const before = {
          jobs: sql(`select count(*) from private.jobs where gym_id='${gym}'`),
          invites: await q('gym_staff_invites'),
          payments: await q('gym_payments'),
        };
        const p = await preview(
          h,
          owner,
          gym,
          importRows(5, { prefix: 'Quiet' }).map((r, i) => ({ ...r, row: i + 2 })),
        );
        const data = ok(p.out, 'preview');
        assert.deepEqual(
          {
            jobs: sql(`select count(*) from private.jobs where gym_id='${gym}'`),
            invites: await q('gym_staff_invites'),
            payments: await q('gym_payments'),
          },
          before,
          'a preview writes none of them',
        );
        ok(await commit(h, owner, gym, p.batchId, data.previewHash, [2, 3]), 'commit');
        assert.deepEqual(
          {
            jobs: sql(`select count(*) from private.jobs where gym_id='${gym}'`),
            invites: await q('gym_staff_invites'),
            payments: await q('gym_payments'),
          },
          before,
          'a commit writes none of them either',
        );
        assert.equal(
          sql(
            `select count(*) from public.gym_import_batches b,jsonb_array_elements(b.rows) r where b.id='${p.batchId}' and r ? 'raw'`,
          ),
          '0',
          'the raw cells are dropped after the commit',
        );
      },
    );
    await check(
      'AC06 the import accepts 2,000 rows inside the statement timeout and refuses 2,001',
      async () => {
        const big = importRows(2000, { prefix: 'Big' });
        const started = Date.now();
        const out = await preview(h, owner, gym, big);
        const p = ok(out.out, 'preview of 2,000 rows');
        assert.equal(p.summary.valid, 2000, JSON.stringify(p.summary));
        assert.ok(Date.now() - started < 8000, `the preview took ${Date.now() - started} ms`);
        const members = await count('gym_members');
        const saved = ok(
          await commit(
            h,
            owner,
            gym,
            out.batchId,
            p.previewHash,
            big.map((r) => r.row),
          ),
          'commit of 2,000 rows',
        );
        assert.equal(saved.saved, 2000, JSON.stringify({ ...saved, rows: undefined }));
        assert.equal(await count('gym_members'), members + 2000, 'member count after 2,000');
        const over = await preview(h, owner, gym, importRows(2001, { prefix: 'Over' }));
        assert.equal(over.out.status, 413, brief(over.out));
        assert.match(message(over.out), /2,000/);
        const huge = importRows(2000, {
          prefix: 'Huge',
          extra: () =>
            Object.fromEntries(
              [
                'external_member_id',
                'name',
                'phone',
                'email',
                'age_status',
                'joined_on',
                'plan_code',
                'starts_on',
                'ends_on',
                'opening_due',
                'tags',
              ].map((k) => [k, 'x'.repeat(500)]),
            ),
        });
        const tooLarge = await preview(h, owner, gym, huge);
        assert.equal(tooLarge.out.status, 413, `the 10 MB limit: ${brief(tooLarge.out)}`);
      },
    );
    await check(
      'AC06 file-level errors: an unknown column, a duplicate row number, an oversized cell and an empty file are refused whole',
      async () => {
        const row = importRows(1, { prefix: 'File' })[0];
        for (const [label, rowsIn, status] of [
          ['unknown column', [{ ...row, weight_kg: '80' }], 422],
          [
            'duplicate row number',
            [
              { ...row, row: 5 },
              { ...importRows(1, { prefix: 'File2' })[0], row: 5 },
            ],
            422,
          ],
          ['bad row number', [{ ...row, row: 0 }], 422],
          ['long cell', [{ ...row, name: 'n'.repeat(501) }], 422],
          ['empty file', [], 422],
          ['not an object', ['name'], 422],
        ]) {
          const out = await preview(h, owner, gym, rowsIn);
          assert.equal(out.out.status, status, `${label}: ${brief(out.out)}`);
        }
        const mode = await preview(h, owner, gym, [row], { mode: 'replace_all' });
        assert.equal(mode.out.status, 422, brief(mode.out));
      },
    );
    await check(
      'AC06 update of existing rows is a separate option, limited to non-financial fields, with a before and after',
      async () => {
        const seed = await importMembers(h, owner, gym, 2, { prefix: 'Upd' });
        const changed = seed.rows.map((r, i) => ({
          ...r,
          name: `${r.name} renamed`,
          tags: 'updated',
          plan_code: 'MONTH',
          starts_on: '2026-12-01',
          opening_due: '5000',
          phone: i === 0 ? r.phone : '',
        }));
        const plain = await preview(h, owner, gym, changed);
        assert.equal(
          ok(plain.out).summary.duplicates,
          2,
          'without the option the same people are duplicates, not updates',
        );
        const { batchId, out } = await preview(h, owner, gym, changed, { mode: 'create_update' });
        const p = ok(out);
        assert.equal(p.summary.updates, 2);
        assert.equal(p.rows[0].normalized.before.name, 'Upd 1');
        assert.equal(p.rows[0].normalized.name, 'Upd 1 renamed');
        assert.ok(p.rows[0].warnings.includes('FINANCIAL_COLUMNS_IGNORED'));
        const charges = await count('gym_charges');
        const saved = ok(
          await commit(h, owner, gym, batchId, p.previewHash, [2, 3]),
          'update commit',
        );
        assert.equal(saved.updated, 2);
        assert.equal(saved.saved, 0);
        const row = (
          await admin(`/rest/v1/gym_members?id=eq.${seed.ids[0]}&select=name,tags,phone,revision`)
        ).data[0];
        assert.equal(row.name, 'Upd 1 renamed');
        assert.deepEqual(row.tags, ['updated']);
        assert.equal(row.revision, 2);
        assert.equal(await count('gym_charges'), charges, 'an update never creates a charge');
        assert.equal(await count('gym_memberships'), 15, 'an update never creates a membership');
        // A member edited after the preview makes the update stale.
        const again = await preview(
          h,
          owner,
          gym,
          seed.rows.map((r) => ({ ...r, name: 'late' })),
          { mode: 'create_update' },
        );
        const q = ok(again.out);
        await admin(`/rest/v1/gym_members?id=eq.${seed.ids[1]}`, {
          method: 'PATCH',
          body: { revision: 9 },
        });
        const stale = await commit(h, owner, gym, again.batchId, q.previewHash, [2, 3]);
        assert.equal(stale.status, 409, brief(stale));
        assert.equal(
          (await admin(`/rest/v1/gym_members?id=eq.${seed.ids[0]}&select=name`)).data[0].name,
          'Upd 1 renamed',
          'a refused commit saves nothing',
        );
      },
    );
    await check(
      'AC06 front desk imports non-financial fields only and cannot review duplicates or update existing rows',
      async () => {
        const financial = importRows(2, {
          prefix: 'Desk',
          extra: (i) =>
            i === 0 ? { plan_code: 'MONTH', starts_on: '2026-12-01' } : { opening_due: '10' },
        });
        const out = ok((await preview(h, desk, gym, financial)).out);
        assert.equal(out.summary.errors, 2);
        assert.ok(
          out.rows.every((r) => r.errors.includes('FINANCIAL_COLUMNS_NEED_OWNER_OR_MANAGER')),
        );
        const clean = importRows(3, { prefix: 'DeskOk' });
        const { batchId, out: o2 } = await preview(h, desk, gym, clean);
        const p = ok(o2);
        const saved = ok(await commit(h, desk, gym, batchId, p.previewHash, [2, 3, 4]));
        assert.equal(saved.saved, 3);
        assert.equal(
          (await preview(h, desk, gym, clean, { mode: 'create_update' })).out.status,
          403,
        );
        const dup = await preview(h, desk, gym, [
          { ...clean[0], row: 2, external_member_id: 'other', phone: clean[0].phone },
        ]);
        const dp = ok(dup.out);
        assert.equal(dp.summary.duplicates, 1);
        const review = await commit(h, desk, gym, dup.batchId, dp.previewHash, [2], {
          reviewedDuplicates: [2],
        });
        assert.equal(review.status, 403, brief(review));
        // Another front-desk user's batch is not visible; the owner reads every batch.
        assert.equal(
          (await h.rpc('gym_import_get_v1', { p_gym: gym, p_batch: first.batchId }, desk.token))
            .status,
          404,
        );
        assert.equal(
          (await h.rpc('gym_import_get_v1', { p_gym: gym, p_batch: batchId }, desk.token)).ok,
          true,
        );
        assert.equal(
          (await h.rpc('gym_import_get_v1', { p_gym: gym, p_batch: batchId }, manager.token)).ok,
          true,
        );
      },
    );
    await check(
      'AC06 tenancy: a foreign gym answers 404, a linked member 403, and another gym cannot commit this batch',
      async () => {
        const rowsIn = importRows(1, { prefix: 'Tenant' });
        assert.equal(
          gate(
            await h.rpc(
              'gym_import_command_v1',
              {
                p_command: {
                  id: randomUUID(),
                  gymId: gym,
                  kind: 'import.preview',
                  payload: { batchId: randomUUID(), mode: 'create', rows: rowsIn },
                },
              },
              outsider.token,
            ),
          ),
          'not_found',
        );
        const memberId = (await importMembers(h, owner, gym, 1, { prefix: 'Linked' })).ids[0];
        await linkMember(h, memberId, member);
        const asMember = await h.rpc(
          'gym_import_command_v1',
          {
            p_command: {
              id: randomUUID(),
              gymId: gym,
              kind: 'import.preview',
              payload: { batchId: randomUUID(), mode: 'create', rows: rowsIn },
            },
          },
          member.token,
        );
        assert.equal(asMember.status, 403, brief(asMember));
        const fresh = await preview(h, owner, gym, importRows(1, { prefix: 'Tenant2' }));
        const p = ok(fresh.out);
        const cross = await h.rpc(
          'gym_import_command_v1',
          {
            p_command: {
              id: randomUUID(),
              gymId: gymB,
              kind: 'import.commit',
              payload: {
                batchId: fresh.batchId,
                previewHash: p.previewHash,
                selectedRows: [2],
                noticeVersion: 'dev',
              },
            },
          },
          ownerB.token,
        );
        assert.equal(cross.status, 404, brief(cross));
        assert.equal(
          (await h.rpc('gym_import_get_v1', { p_gym: gymB, p_batch: fresh.batchId }, ownerB.token))
            .status,
          404,
        );
        const reuse = await h.rpc(
          'gym_import_command_v1',
          {
            p_command: {
              id: randomUUID(),
              gymId: gymB,
              kind: 'import.preview',
              payload: { batchId: fresh.batchId, mode: 'create', rows: rowsIn },
            },
          },
          ownerB.token,
        );
        assert.equal(
          reuse.status,
          404,
          `a batch ID from another gym is not-found, never a conflict: ${brief(reuse)}`,
        );
        const anon = await h.call('/rest/v1/rpc/gym_import_command_v1', {
          method: 'POST',
          body: {
            p_command: { id: randomUUID(), gymId: gym, kind: 'import.preview', payload: {} },
          },
        });
        assert.ok([401, 403].includes(anon.status), brief(anon));
      },
    );
    await check(
      'AC06 privacy: no health flag or column is accepted, and an import writes no personal row',
      async () => {
        const rowsIn = importRows(1, { prefix: 'Priv' });
        const flagged = await h.rpc(
          'gym_import_command_v1',
          {
            p_command: {
              id: randomUUID(),
              gymId: gym,
              kind: 'import.preview',
              payload: { batchId: randomUUID(), mode: 'create', rows: rowsIn, trainerAccess: true },
            },
          },
          owner.token,
        );
        assert.equal(flagged.status, 403, brief(flagged));
        const health = await preview(h, owner, gym, [{ ...rowsIn[0], goal: 'lose weight' }]);
        assert.equal(health.out.status, 422, brief(health.out));
        assert.equal(
          Number(
            sql(
              `select count(*) from public.body_entries where owner_id in ('${owner.id}','${manager.id}','${desk.id}')`,
            ),
          ),
          0,
        );
      },
    );
    await check(
      'G17.api-fix1 every ID an import of 150 rows derives is a valid RFC 4122 UUID, and a second commit of the batch returns the same IDs and adds nothing',
      async () => {
        // Every row carries a plan and an opening balance, so the import derives a member, a membership and a charge ID per row.
        const file = importRows(150, {
          prefix: 'Derived',
          extra: () => ({ plan_code: 'MONTH', starts_on: '2026-12-01', opening_due: '10' }),
        });
        const { batchId, out } = await preview(h, owner, gym, file);
        const previewed = ok(out, 'preview');
        assert.equal(previewed.summary.valid, 150);
        const every = file.map((r) => r.row);
        const saved = ok(
          await commit(h, owner, gym, batchId, previewed.previewHash, every),
          'commit',
        );
        assert.equal(saved.saved, 150);
        const memberIds = saved.rows.map((r) => r.memberId);
        assert.equal(new Set(memberIds).size, 150);
        const outside = memberIds.filter((id) => !RFC4122_UUID.test(id));
        assert.deepEqual(
          outside,
          [],
          `${outside.length} of 150 member IDs fail the RFC 4122 pattern`,
        );
        // The memberships and opening charges the import derived, and every other ID in the gym's tables.
        const derivedRows = sql(
          `select (select count(*) from public.gym_memberships where gym_id='${gym}' and member_id=any('{${memberIds.join(',')}}')),
                  (select count(*) from public.gym_charges where gym_id='${gym}' and kind='opening_balance' and member_id=any('{${memberIds.join(',')}}'))`,
        );
        assert.equal(derivedRows, '150|150');
        // The derivation is unchanged: member, membership and opening-charge IDs come from the batch ID and the row number.
        const values = saved.rows.map((r) => `(${Number(r.row)},'${r.memberId}'::uuid)`).join(',');
        const exact = sql(
          `select count(*) filter (where v.id=private.derived_uuid('${batchId}:'||v.r))||'|'||
                  count(*) filter (where exists(select 1 from public.gym_memberships s where s.id=private.derived_uuid('${batchId}:m:'||v.r) and s.member_id=v.id))||'|'||
                  count(*) filter (where exists(select 1 from public.gym_charges c where c.id=private.derived_uuid('${batchId}:c:'||v.r) and c.member_id=v.id))
             from (values ${values}) v(r,id)`,
        );
        assert.equal(
          exact,
          '150|150|150',
          'IDs are the same function of the batch and row as before',
        );
        const swept = gymIdsOutsideRfc4122(sql, [gym]);
        assert.ok(swept.seen > 450, `the sweep looked at ${swept.seen} IDs`);
        assert.ok(swept.tables.includes('public.gym_members'));
        assert.deepEqual(swept.bad, [], `IDs outside RFC 4122: ${swept.bad.slice(0, 3)}`);
        // Same rows again: the stored result comes back (same IDs, same order), under a new operation ID too, and nothing is added.
        const members = await count('gym_members');
        const charges = await count('gym_charges');
        const memberships = await count('gym_memberships');
        const again = ok(
          await commit(h, owner, gym, batchId, previewed.previewHash, every),
          'second commit',
        );
        assert.deepEqual(again.rows, saved.rows, 'a second commit returns the same IDs');
        assert.equal(await count('gym_members'), members, 'a second commit saves nothing');
        assert.equal(await count('gym_charges'), charges, 'a second commit adds no charge');
        assert.equal(await count('gym_memberships'), memberships, 'a second commit adds no term');
      },
    );
    await check(
      'G17.api-fix1 a derived ID is a pure function of its seed: fixed vector, same seed in two statements, different seeds differ',
      async () => {
        const derive = (seed) => sql(`select private.derived_uuid('${seed}')`);
        // md5('abc') = 900150983cd24fb0d6963f7d28e17f72: version 3 and variant bits are set, every other bit is kept.
        assert.equal(derive('abc'), '90015098-3cd2-3fb0-9696-3f7d28e17f72');
        assert.equal(derive('abc'), derive('abc'));
        assert.notEqual(derive('abc'), derive('abd'));
        assert.match(derive(`${randomUUID()}:m:2`), RFC4122_UUID);
        assert.equal(sql(`select private.derived_uuid(null) is null`), 't');
        assert.equal(derive(''), jsDerive(''), 'an empty seed is a valid seed');
        // An independent oracle in Node over 1,000 seeds: every md5 nibble at the version and variant positions is covered, every
        // other hash digit is kept, and the outputs are distinct.
        const seeds = Array.from(
          { length: 1000 },
          (_, i) => `${randomUUID()}:${i % 7 === 0 ? 'm:' : ''}${i}`,
        );
        const expected = seeds.map(jsDerive);
        assert.equal(new Set(expected).size, 1000);
        const md5s = seeds.map((s) => createHash('md5').update(s).digest('hex'));
        assert.equal(
          new Set(md5s.map((h) => h[12])).size,
          16,
          'every version-position nibble occurs',
        );
        assert.equal(
          new Set(md5s.map((h) => h[16])).size,
          16,
          'every variant-position nibble occurs',
        );
        const matched = sql(
          `select count(*) filter (where private.derived_uuid(v.s)::text=v.e) from (values ${seeds
            .map((s, i) => `('${s}','${expected[i]}')`)
            .join(',')}) v(s,e)`,
        );
        assert.equal(matched, '1000', 'the SQL helper equals the Node oracle for 1,000 seeds');
      },
    );
    assert.ok(planId);
  } finally {
    const problems = await purgeGyms(h, gyms, options);
    if (problems.length) throw new Error(`Fixture cleanup needs attention: ${problems.join('; ')}`);
  }
}

export const main = (options) => runSuite('gym import', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
