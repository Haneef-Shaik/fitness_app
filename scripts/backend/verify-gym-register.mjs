import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { brief, runSuite } from './identity-harness.mjs';
import { invokedDirectly } from './local-stack.mjs';
import {
  activeAccount,
  createGym,
  freezeCmd,
  gate,
  grantRole,
  linkMember,
  message,
  noticeVersions,
  purgeGyms,
} from './gym-fixtures.mjs';
import {
  balanceOf,
  gymCmd,
  importMembers,
  issueTerm,
  ok,
  payAmount,
  register,
  revision,
  savePlan,
  today,
} from './g17-fixtures.mjs';

// G17.api box 4, the functional half (PRD 12.2; NF-02 shape): the register list searches, filters and pages by a keyset cursor
// (50 by default, 100 at most) in a deterministic order, never as a full download, never across tenants, and never with staff
// notes. The timing is measured by scripts/backend/perf-register.mjs on a 1,000-member tenant. Everything is synthetic.

export async function suite({ h, check, options }) {
  const notices = await noticeVersions(h);
  const gyms = [];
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
    const planId = await savePlan(h, owner, gym, {
      code: 'FIXED30',
      name: '30 days',
      durationValue: 30,
      durationUnit: 'days',
      feePaise: 50000,
      freezeDays: 7,
    });
    const { ids } = await importMembers(h, owner, gym, 130, { prefix: 'Reg' });
    await importMembers(h, ownerB, gymB, 5, { prefix: 'Other' });
    const rows = async (user, query) =>
      ok(await register(h, user, gym, query), `register ${JSON.stringify(query)}`);

    await check(
      'register scope: staff read it, a linked member and a stranger do not, and bad input is refused with nothing leaked',
      async () => {
        for (const user of [owner, manager, desk])
          assert.equal((await register(h, user, gym)).ok, true);
        await linkMember(h, ids[0], member);
        assert.equal((await register(h, member, gym)).status, 403, 'a linked member is not staff');
        assert.equal(gate(await register(h, outsider, gym)), 'not_found');
        assert.equal(
          gate(await h.rpc('gym_register_v1', { p_gym: randomUUID(), p_query: {} }, owner.token)),
          'not_found',
        );
        assert.equal(
          (await register(h, ownerB, gym)).status,
          404,
          "another gym's owner gets not-found",
        );
        const anon = await h.call('/rest/v1/rpc/gym_register_v1', {
          method: 'POST',
          body: { p_gym: gym, p_query: {} },
        });
        assert.ok([401, 403].includes(anon.status), brief(anon));
        for (const [label, query, status] of [
          ['health key', { health: true }, 403],
          ['trainer key', { trainer: 'x' }, 403],
          ['unknown filter', { colour: 'red' }, 422],
          ['page size 0', { limit: 0 }, 422],
          ['page size 101', { limit: 101 }, 422],
          ['page size text', { limit: '5' }, 422],
          ['page size fraction', { limit: 2.5 }, 422],
          ['cursor text', { after: 'x' }, 422],
          ['bad status', { status: 'weird' }, 422],
          ['bad due', { due: 'lots' }, 422],
          ['bad date', { joinedFrom: '2026-13-01' }, 422],
          ['text too long', { q: 'x'.repeat(101) }, 422],
          ['not an object', 'text', 422],
        ]) {
          const out = await h.rpc('gym_register_v1', { p_gym: gym, p_query: query }, owner.token);
          assert.equal(out.status, status, `${label}: ${brief(out)} ${message(out)}`);
        }
      },
    );
    await check(
      'the register pages by a keyset cursor: 50 by default, 100 at most, in member-number order, each member once',
      async () => {
        const first = await rows(owner, {});
        assert.equal(first.rows.length, 50);
        assert.equal(first.limit, 50);
        assert.ok(first.nextCursor);
        const seen = [];
        let page = first;
        let pages = 0;
        for (;;) {
          seen.push(...page.rows.map((r) => r.number));
          pages += 1;
          if (!page.nextCursor) break;
          page = await rows(owner, { after: page.nextCursor });
          assert.ok(pages < 10, 'the cursor must end');
        }
        assert.equal(seen.length, 130);
        assert.equal(new Set(seen).size, 130);
        assert.deepEqual(
          seen,
          [...seen].sort((a, b) => a - b),
        );
        assert.equal(pages, 3, '50 + 50 + 30');
        const hundred = await rows(owner, { limit: 100 });
        assert.equal(hundred.rows.length, 100);
        assert.deepEqual(
          (await rows(owner, { limit: 100 })).rows.map((r) => r.id),
          hundred.rows.map((r) => r.id),
          'the same query gives the same order',
        );
        const tail = await rows(owner, { after: hundred.nextCursor, limit: 100 });
        assert.equal(tail.rows.length, 30);
        assert.equal(tail.nextCursor, null);
        const beyond = await rows(owner, { after: 100000 });
        assert.deepEqual(beyond.rows, []);
        assert.equal(beyond.nextCursor, null);
      },
    );
    await check(
      'search by name, phone digits and member number; a wildcard in the text matches nothing special',
      async () => {
        const byName = await rows(desk, { q: 'reg 7' });
        assert.ok(
          byName.rows.length >= 1 && byName.rows.every((r) => /reg 7/i.test(r.name)),
          'case-insensitive name match',
        );
        const sample = (
          await admin(`/rest/v1/gym_members?id=eq.${ids[42]}&select=phone,number,name`)
        ).data[0];
        const byPhone = await rows(owner, { q: sample.phone.slice(-7) });
        assert.ok(
          byPhone.rows.some((r) => r.id === ids[42]),
          'phone digits find the member',
        );
        const byNumber = await rows(owner, { q: String(sample.number) });
        assert.ok(byNumber.rows.some((r) => r.id === ids[42]));
        assert.equal((await rows(owner, { q: '%' })).rows.length, 0, 'a percent sign is just text');
        assert.equal((await rows(owner, { q: '_' })).rows.length, 0, 'an underscore is just text');
        assert.equal((await rows(owner, { q: 'zzzz-no-such-person' })).rows.length, 0);
      },
    );
    // Members in every membership state, and one with dues and credit.
    const state = {};
    for (const [label, offset] of [
      ['active', -5],
      ['scheduled', 20],
      ['lapsed', -60],
      ['cancelled', -5],
      ['frozen', -5],
      ['paid', -2],
    ]) {
      state[label] = ids[100 + Object.keys(state).length];
      ok(
        (await issueTerm(h, owner, gym, state[label], planId, today(offset))).out,
        `issue ${label}`,
      );
    }
    const cancelTerm = (
      await admin(`/rest/v1/gym_memberships?member_id=eq.${state.cancelled}&select=id,revision`)
    ).data[0];
    ok(
      await gymCmd(h, owner, gym, 'membership.cancel', {
        memberId: state.cancelled,
        expectedRevision: await revision(h, state.cancelled),
        membershipId: cancelTerm.id,
        membershipRevision: cancelTerm.revision,
        effectiveDate: today(-1),
        reason: 'Fixture',
      }),
      'cancel',
    );
    const frozenTerm = (
      await admin(`/rest/v1/gym_memberships?member_id=eq.${state.frozen}&select=id`)
    ).data[0].id;
    const freezeId = randomUUID();
    ok(
      await freezeCmd(h, owner, gym, 'request', {
        memberId: state.frozen,
        freezeId,
        membershipId: frozenTerm,
        startsOn: today(-1),
        endsOn: today(3),
        reason: 'Fixture freeze',
      }),
      'freeze request',
    );
    const fp = ok(
      await freezeCmd(
        h,
        owner,
        gym,
        'approve',
        { memberId: state.frozen, freezeId, shiftRenewals: false },
        { preview: true },
      ),
      'freeze preview',
    );
    ok(
      await freezeCmd(h, owner, gym, 'approve', {
        memberId: state.frozen,
        freezeId,
        shiftRenewals: false,
        previewHash: fp.previewHash,
      }),
      'freeze approve',
    );
    ok((await payAmount(h, owner, gym, state.paid, 80000)).out, 'overpay');
    ok((await payAmount(h, owner, gym, state.active, 20000)).out, 'part pay');
    await check(
      'filters: membership status, due and overdue, tag, link, join date and archived each select exactly their members',
      async () => {
        const idsOf = async (query) =>
          (await rows(owner, { limit: 100, ...query })).rows.map((r) => r.id);
        for (const label of ['active', 'scheduled', 'lapsed', 'cancelled', 'frozen']) {
          const got = await idsOf({ status: label });
          assert.ok(got.includes(state[label]), `${label} member is listed under ${label}`);
          assert.ok(
            !Object.entries(state).some(
              ([other, id]) => other !== label && other !== 'paid' && got.includes(id),
            ),
            `${label} lists no other state`,
          );
        }
        assert.ok(
          (await idsOf({ status: 'active' })).includes(state.paid),
          'a paid-up active member',
        );
        assert.equal((await idsOf({ status: 'none' })).includes(state.active), false);
        assert.equal(
          (await idsOf({ status: 'none' })).length > 0,
          true,
          'members who never had a term are none',
        );
        const due = await idsOf({ due: 'any' });
        assert.ok(
          due.includes(state.active) && due.includes(state.scheduled) && due.includes(state.lapsed),
        );
        assert.ok(
          !due.includes(state.paid),
          'a member with credit and no due is not in the due list',
        );
        const overdue = await idsOf({ due: 'overdue' });
        assert.ok(
          overdue.includes(state.active) && overdue.includes(state.lapsed),
          'a charge due before today is overdue',
        );
        assert.ok(
          !overdue.includes(state.scheduled),
          'a charge due in the future is due but not overdue',
        );
        await admin(`/rest/v1/gym_members?id=eq.${state.active}`, {
          method: 'PATCH',
          body: { tags: ['vip', 'morning'] },
        });
        assert.deepEqual(await idsOf({ tag: 'vip' }), [state.active]);
        assert.deepEqual(await idsOf({ link: 'linked' }), [ids[0]]);
        assert.equal((await idsOf({ link: 'unlinked' })).includes(ids[0]), false);
        const joined = (await admin(`/rest/v1/gym_members?id=eq.${ids[3]}&select=joined_on`))
          .data[0].joined_on;
        assert.ok((await idsOf({ joinedFrom: joined, joinedTo: joined })).includes(ids[3]));
        assert.equal((await idsOf({ joinedFrom: today(1) })).length, 0);
        await admin(`/rest/v1/gym_members?id=eq.${ids[5]}`, {
          method: 'PATCH',
          body: { archived: true },
        });
        assert.equal(
          (await idsOf({})).includes(ids[5]),
          false,
          'archived members are hidden by default',
        );
        assert.deepEqual(await idsOf({ archived: 'archived' }), [ids[5]]);
        assert.equal((await idsOf({ archived: 'all' })).includes(ids[5]), true);
      },
    );
    await check(
      'each row shows exact money and dates, agrees with the account read, and carries no staff note or user ID',
      async () => {
        const firstPage = await rows(owner, { limit: 100 });
        const list = firstPage.rows.concat(
          (await rows(owner, { limit: 100, after: firstPage.nextCursor })).rows,
        );
        const byId = new Map(list.map((r) => [r.id, r]));
        for (const label of ['active', 'scheduled', 'lapsed', 'paid']) {
          const row = byId.get(state[label]);
          const bal = await balanceOf(h, owner, gym, state[label]);
          assert.equal(row.dueAmountPaise, bal.due, `${label} due`);
          assert.equal(row.creditAmountPaise, bal.credit, `${label} credit`);
        }
        assert.equal(byId.get(state.active).dueAmountPaise, 30000);
        assert.equal(byId.get(state.active).overdueAmountPaise, 30000);
        assert.equal(byId.get(state.paid).creditAmountPaise, 30000);
        assert.equal(byId.get(state.lapsed).status, 'lapsed');
        const ends = (
          await admin(`/rest/v1/gym_memberships?member_id=eq.${state.active}&select=ends_on`)
        ).data[0].ends_on;
        assert.equal(
          byId.get(state.active).validThrough,
          new Date(Date.parse(ends) - 86400000).toISOString().slice(0, 10),
          'valid through is the last included date',
        );
        await admin(`/rest/v1/gym_members?id=eq.${state.active}`, {
          method: 'PATCH',
          body: { notes: 'Staff-only administrative note' },
        });
        for (const user of [owner, manager, desk]) {
          const row = (await rows(user, { q: 'Reg 1' })).rows[0];
          assert.deepEqual(Object.keys(row).sort(), [
            'ageStatus',
            'archived',
            'creditAmountPaise',
            'dueAmountPaise',
            'email',
            'externalId',
            'id',
            'joinedOn',
            'linkState',
            'name',
            'number',
            'overdueAmountPaise',
            'pendingRequest',
            'phone',
            'revision',
            'status',
            'tags',
            'validThrough',
          ]);
        }
        assert.doesNotMatch(
          JSON.stringify(list),
          /Staff-only administrative note|linked_user_id|weight_kg/,
        );
      },
    );
    await check(
      'valid through stops at a scheduled cancellation and is the last included day',
      async () => {
        const m = ids[110];
        ok((await issueTerm(h, owner, gym, m, planId, today(-5))).out, 'issue');
        const term = (await admin(`/rest/v1/gym_memberships?member_id=eq.${m}&select=id,ends_on`))
          .data[0];
        const row = async () =>
          (await rows(owner, { q: 'Reg 111', limit: 100 })).rows.find((r) => r.id === m);
        assert.equal(
          (await row()).validThrough,
          new Date(Date.parse(term.ends_on) - 86400000).toISOString().slice(0, 10),
          'no cancellation: the term end',
        );
        ok(
          await admin(`/rest/v1/gym_memberships?id=eq.${term.id}`, {
            method: 'PATCH',
            body: { cancelled_on: today(3) },
          }),
          'schedule the cancellation',
        );
        assert.equal(
          (await row()).validThrough,
          today(2),
          'a cancellation three days ahead ends the access the day before it',
        );
      },
    );
    await check(
      "the register never shows another gym's members, and a member read of gym_account carries no staff-only notes, tags or requests",
      async () => {
        const all = (await rows(owner, { limit: 100, archived: 'all' })).rows.concat(
          (await rows(owner, { after: 100, limit: 100, archived: 'all' })).rows,
        );
        assert.ok(all.every((r) => !/^Other /.test(r.name)));
        const mine = ok(
          await h.rpc('gym_account_v1', { p_gym: gym, p_member: ids[0] }, member.token),
          'member account',
        );
        assert.equal('notes' in mine.member, false);
        assert.equal('tags' in mine.member, false);
        assert.equal('external_id' in mine.member, false, 'the external ID is staff-only');
        assert.equal('requests' in mine, false);
        const staff = ok(
          await h.rpc('gym_account_v1', { p_gym: gym, p_member: ids[0] }, desk.token),
          'staff account',
        );
        assert.equal('notes' in staff.member, true);
        assert.equal('external_id' in staff.member, true);
        assert.equal(Array.isArray(staff.requests), true);
      },
    );
  } finally {
    const problems = await purgeGyms(h, gyms, options);
    if (problems.length) throw new Error(`Fixture cleanup needs attention: ${problems.join('; ')}`);
  }
}

export const main = (options) => runSuite('gym register', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
