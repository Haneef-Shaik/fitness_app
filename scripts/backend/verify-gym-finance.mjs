import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { LOCAL_API_URL, REPO_ROOT, invokedDirectly, localDatabase } from './local-stack.mjs';
import { brief, runSuite } from './identity-harness.mjs';
import {
  activeAccount,
  addMember,
  createGym,
  grantRole,
  linkMember,
  message,
  noticeVersions,
  purgeGyms,
} from './gym-fixtures.mjs';
import {
  balanceOf,
  gymCmd,
  gymIdsOutsideRfc4122,
  importMembers,
  issueTerm,
  ok,
  payAmount,
  RFC4122_UUID,
  revision,
  savePlan,
  today,
} from './g17-fixtures.mjs';

// G17.api box 2 (PRD 12.1, 13.3, 13.4; AC11, AC20, AC21 finance part, AC35, AC43): every worked §13.3 fixture exact in paise, an
// erroneous receipt reversed and kept, 50 parallel payments with gap-free receipts and replays, a concurrent refund and reversal
// that returns 409, atomic correction groups, and a front-desk renewal that only an owner or manager can issue. Every account,
// gym and amount is synthetic; no amount here is money.

export const VECTORS = JSON.parse(
  readFileSync(
    new URL('../../packages/domain/fixtures/finance-13-3.v1.json', import.meta.url),
    'utf8',
  ),
);

export async function suite({ h, check, options }) {
  const notices = await noticeVersions(h);
  const gyms = [];
  const db = localDatabase({
    projectDir: options.projectDir ?? REPO_ROOT,
    expectedApiUrl: options.expectedApiUrl ?? LOCAL_API_URL,
  });
  const sql = (text, input) => {
    const out = db.psql(input ? ['-q'] : ['-At', '-c', text], input);
    assert.equal(out.status, 0, out.stderr);
    return (out.stdout ?? '').trim();
  };
  const admin = (path, o = {}) => h.call(path, { admin: true, ...o });
  try {
    const make = (label) => activeAccount(h, label, notices);
    const [owner, manager, desk, outsider] = await Promise.all(
      ['owner', 'manager', 'desk', 'outsider'].map(make),
    );
    const account = (gym, memberId, user = owner) =>
      h.rpc('gym_account_v1', { p_gym: gym, p_member: memberId }, user.token);
    const dashboard = async (gym) =>
      ok(await h.rpc('gym_dashboard_v1', { p_gym: gym }, owner.token), 'dashboard');

    // ---- AC35: every §13.3 fixture, written once in packages/domain/fixtures/finance-13-3.v1.json and run against the commands.
    const runVector = async (v) => {
      const gym = await createGym(h, owner, gyms);
      await grantRole(h, gym, manager, 'manager');
      await grantRole(h, gym, desk, 'front_desk');
      const planId = await savePlan(h, owner, gym, { feePaise: 100000 });
      const members = {};
      for (const name of Object.keys(v.charges)) {
        members[name] = await addMember(h, gym, owner, `Vector ${v.id} ${name}`);
        ok((await issueTerm(h, owner, gym, members[name], planId, today(-3))).out, 'issue');
        const charge = (
          await admin(`/rest/v1/gym_charges?member_id=eq.${members[name]}&select=amount_paise`)
        ).data[0];
        assert.equal(
          charge.amount_paise,
          v.charges[name],
          `${v.id}: the charge is ${v.charges[name]} paise`,
        );
      }
      const payments = {};
      const receipts = {};
      const stepOf = async (s) => {
        const memberId = members[s.member ?? 'A'];
        if (s.op === 'payment') {
          const paymentId = randomUUID();
          return {
            kind: 'payment.record',
            as: s.as,
            memberId,
            payload: {
              memberId,
              paymentId,
              amountPaise: s.amount,
              method: 'cash',
              receivedAt: new Date().toISOString(),
              reference: '',
              note: 'Disposable fixture, not actual money',
            },
          };
        }
        if (s.op === 'waive') {
          const charge = (await admin(`/rest/v1/gym_charges?member_id=eq.${memberId}&select=id`))
            .data[0];
          return {
            kind: 'charge.waive',
            memberId,
            payload: {
              memberId,
              chargeId: charge.id,
              amountPaise: s.amount,
              reason: 'Fixture charge credit',
            },
          };
        }
        return {
          kind: s.op === 'reverse' ? 'payment.reverse' : 'payment.refund',
          memberId,
          payload: {
            memberId,
            paymentId: payments[s.payment],
            amountPaise: s.amount,
            principalStartPaise: s.start,
            reason: 'Fixture correction',
            method: 'cash',
            reference: 'FIX',
            occurredAt: new Date().toISOString(),
          },
        };
      };
      for (const s of v.steps) {
        if (s.op === 'group') {
          const inner = [];
          for (const g of s.steps) inner.push({ ...(await stepOf(g)), id: randomUUID() });
          const out = await gymCmd(h, owner, gym, 'finance.group', {
            groupId: randomUUID(),
            reason: 'Fixture correction group',
            members: await Promise.all(
              s.members.map(async (name) => ({
                memberId: members[name],
                expectedRevision: await revision(h, members[name]),
              })),
            ),
            steps: inner.map(({ id, kind, payload }) => ({ id, kind, payload })),
          });
          const data = ok(out, `${v.id} group`);
          inner.forEach((step, i) => {
            if (step.as) {
              payments[step.as] = step.payload.paymentId;
              receipts[step.as] = data.steps[i].receipt;
            }
          });
          continue;
        }
        const step = await stepOf(s);
        const out = await gymCmd(h, owner, gym, step.kind, {
          ...step.payload,
          expectedRevision: await revision(h, step.memberId),
        });
        if (s.expectStatus) {
          assert.equal(out.status, s.expectStatus, `${v.id}: ${brief(out)} ${message(out)}`);
          assert.match(message(out), /already refunded or reversed/);
          continue;
        }
        const data = ok(out, `${v.id} ${s.op}`);
        if (s.as) {
          payments[s.as] = step.payload.paymentId;
          receipts[s.as] = data.receipt;
          if (s.afterDue)
            assert.equal(data.balance.due, s.afterDue.A, `${v.id}: due after the entered payment`);
        }
      }
      for (const [name, want] of Object.entries(v.expect.members)) {
        const got = await balanceOf(h, owner, gym, members[name]);
        for (const [k, n] of Object.entries(want))
          assert.equal(got[k], n, `${v.id} member ${name} ${k}: got ${got[k]}, the PRD says ${n}`);
        assert.equal(
          got.net,
          got.charges - got.principal,
          `${v.id}: net is charges minus principal`,
        );
        assert.ok(got.credit >= 0 && got.due >= 0, `${v.id}: dues and credit are never negative`);
      }
      assert.equal(
        (await dashboard(gym)).collections,
        v.expect.collections,
        `${v.id}: collections`,
      );
      if (v.expect.receipts) {
        const rows = (await account(gym, members.A)).data.receipts.concat(
          members.B ? (await account(gym, members.B)).data.receipts : [],
        );
        for (const [as, status] of Object.entries(v.expect.receipts)) {
          const row = rows.find((r) => r.number === receipts[as]);
          assert.ok(row, `${v.id}: receipt ${receipts[as]} is kept`);
          assert.equal(row.status, status, `${v.id}: receipt ${as} is ${status}`);
        }
      }
      return { gym, members, payments, receipts };
    };
    for (const v of VECTORS.vectors)
      await check(`AC35 §13.3 fixture ${v.id}: ${v.title}`, async () => {
        await runVector(v);
      });

    // ---- AC11: an erroneous receipt is reversed and kept, nothing is refunded.
    await check(
      'AC11 an erroneous ₹400 receipt against a ₹1,000 charge: due ₹600, the receipt is immutable, the reversal restores ₹1,000 and is linked, no refund is claimed',
      async () => {
        const v = VECTORS.vectors[0];
        const { gym, members, payments, receipts } = await runVector(v);
        const view = (await account(gym, members.A)).data;
        const receipt = view.receipts.find((r) => r.number === receipts.p1);
        assert.equal(receipt.status, 'reversed');
        assert.equal(receipt.snapshot.amountPaise, 40000);
        assert.equal(
          receipt.snapshot.balance.due,
          60000,
          'the immutable receipt still shows the due at issue',
        );
        const events = view.principal;
        assert.equal(events.length, 1);
        assert.equal(events[0].event_type, 'reversal');
        assert.equal(
          events[0].payment_id,
          payments.p1,
          'the reversal stays linked to the payment it corrects',
        );
        assert.equal(
          view.receipts.filter((r) => r.kind === 'refund').length,
          0,
          'no actual refund is claimed',
        );
        assert.equal(view.balance.due, 100000);
        for (const [path, method, body] of [
          [
            `/rest/v1/gym_receipts?number=eq.${encodeURIComponent(receipts.p1)}`,
            'PATCH',
            { number: 'X/1/1' },
          ],
          [`/rest/v1/gym_receipts?payment_id=eq.${payments.p1}`, 'DELETE'],
          [`/rest/v1/gym_payments?id=eq.${payments.p1}`, 'PATCH', { amount_paise: 1 }],
          [`/rest/v1/gym_payments?id=eq.${payments.p1}`, 'DELETE'],
          [
            `/rest/v1/gym_principal_events?payment_id=eq.${payments.p1}`,
            'PATCH',
            { amount_paise: 1 },
          ],
          [`/rest/v1/gym_principal_events?payment_id=eq.${payments.p1}`, 'DELETE'],
        ]) {
          const out = await admin(path, { method, body });
          assert.equal(
            out.ok,
            false,
            `${method} ${path} must be refused even for the service role: ${brief(out)}`,
          );
        }
      },
    );

    // ---- Untested kinds named in docs/23 rule 3: member.archive, membership.cancel, credit.apply, a successful payment.reverse.
    await check(
      'member.archive, membership.cancel and credit.apply work and keep the ledger; front desk may archive but not cancel',
      async () => {
        const gym = await createGym(h, owner, gyms);
        await grantRole(h, gym, desk, 'front_desk');
        const planId = await savePlan(h, owner, gym, { feePaise: 50000 });
        const m = await addMember(h, gym, owner, 'Archive fixture');
        const term = await issueTerm(h, owner, gym, m, planId, today(-1));
        ok(term.out);
        ok((await payAmount(h, desk, gym, m, 70000)).out);
        assert.equal((await balanceOf(h, owner, gym, m)).credit, 20000);
        const second = await issueTerm(
          h,
          owner,
          gym,
          m,
          planId,
          (await account(gym, m)).data.memberships[0].ends_on,
          { renewalOf: term.membershipId },
        );
        ok(second.out);
        assert.equal(
          (await balanceOf(h, owner, gym, m)).due,
          50000,
          'a renewal adds a fee; credit is not applied silently',
        );
        const applied = ok(
          await gymCmd(h, desk, gym, 'credit.apply', {
            memberId: m,
            expectedRevision: await revision(h, m),
          }),
          'credit.apply',
        );
        assert.equal(applied.credit, 0);
        assert.equal(applied.due, 30000);
        assert.equal(applied.principal, 70000);
        const ms = (await account(gym, m)).data.memberships.find(
          (x) => x.id === second.membershipId,
        );
        const cancelBody = {
          memberId: m,
          membershipId: second.membershipId,
          membershipRevision: ms.revision,
          effectiveDate: today(5),
          reason: 'Moved away',
        };
        assert.equal(
          (
            await gymCmd(h, desk, gym, 'membership.cancel', {
              ...cancelBody,
              expectedRevision: await revision(h, m),
            })
          ).status,
          403,
        );
        assert.equal(
          (
            await gymCmd(h, owner, gym, 'membership.cancel', {
              ...cancelBody,
              reason: '',
              expectedRevision: await revision(h, m),
            })
          ).status,
          400,
          'a reason is required',
        );
        ok(
          await gymCmd(h, owner, gym, 'membership.cancel', {
            ...cancelBody,
            expectedRevision: await revision(h, m),
          }),
          'membership.cancel',
        );
        const view = (await account(gym, m)).data;
        assert.equal(
          view.memberships.find((x) => x.id === second.membershipId).cancel_reason,
          'Moved away',
        );
        assert.equal(view.charges.length, 2, 'cancelling keeps every fee and payment');
        assert.equal(
          (await balanceOf(h, owner, gym, m)).due,
          30000,
          'a cancellation is not a hidden refund or waiver',
        );
        ok(
          await gymCmd(h, desk, gym, 'member.archive', {
            memberId: m,
            expectedRevision: await revision(h, m),
            archived: true,
          }),
          'archive',
        );
        assert.equal(
          (await admin(`/rest/v1/gym_members?id=eq.${m}&select=archived`)).data[0].archived,
          true,
        );
        assert.equal(
          (await admin(`/rest/v1/gym_charges?member_id=eq.${m}&select=id`)).data.length,
          2,
          'archiving keeps the ledger',
        );
        assert.equal(
          (await issueTerm(h, owner, gym, m, planId, today(40))).out.status,
          400,
          'an archived member cannot be sold a term',
        );
        ok(
          await gymCmd(h, desk, gym, 'member.archive', {
            memberId: m,
            expectedRevision: await revision(h, m),
            archived: false,
          }),
          'restore',
        );
        assert.equal(
          (await balanceOf(h, owner, gym, m)).due,
          30000,
          'restoring does not renew anything',
        );
      },
    );

    // ---- AC11/AC35 permissions: front desk cannot reverse, refund, waive, correct or approve.
    await check(
      'AC21 finance part: front desk is refused every correction, group, waiver and approval, and a manager may do them',
      async () => {
        const gym = await createGym(h, owner, gyms);
        await grantRole(h, gym, desk, 'front_desk');
        await grantRole(h, gym, manager, 'manager');
        const planId = await savePlan(h, owner, gym);
        const m = await addMember(h, gym, owner, 'Permission fixture');
        ok((await issueTerm(h, owner, gym, m, planId, today(-2))).out);
        const paid = await payAmount(h, desk, gym, m, 100000);
        ok(paid.out);
        const charge = (await admin(`/rest/v1/gym_charges?member_id=eq.${m}&select=id`)).data[0];
        const portion = {
          memberId: m,
          paymentId: paid.paymentId,
          amountPaise: 1000,
          principalStartPaise: 0,
          reason: 'stub',
          method: 'cash',
          reference: 'X',
          occurredAt: new Date().toISOString(),
        };
        for (const [kind, body] of [
          ['payment.reverse', portion],
          ['payment.refund', portion],
          ['charge.waive', { memberId: m, chargeId: charge.id, amountPaise: 1000, reason: 'stub' }],
          [
            'finance.group',
            {
              groupId: randomUUID(),
              reason: 'stub',
              members: [{ memberId: m, expectedRevision: 1 }],
              steps: [],
            },
          ],
          ['request.approve', { requestId: randomUUID(), expectedRevision: 1, previewHash: 'x' }],
          ['request.reject', { requestId: randomUUID(), expectedRevision: 1, reason: 'x' }],
        ]) {
          const out = await gymCmd(
            h,
            desk,
            gym,
            kind,
            kind.startsWith('request') || kind === 'finance.group'
              ? body
              : { ...body, expectedRevision: await revision(h, m) },
          );
          assert.equal(out.status, 403, `${kind}: ${brief(out)} ${message(out)}`);
        }
        assert.equal(
          (
            await h.rpc(
              'gym_request_preview_v1',
              { p_gym: gym, p_request: randomUUID() },
              desk.token,
            )
          ).status,
          403,
        );
        const asManager = await gymCmd(h, manager, gym, 'payment.reverse', {
          ...portion,
          expectedRevision: await revision(h, m),
        });
        assert.equal(asManager.ok, true, brief(asManager));
        assert.equal(
          (
            await gymCmd(h, outsider, gym, 'finance.group', {
              groupId: randomUUID(),
              reason: 'x',
              members: [],
              steps: [],
            })
          ).status,
          404,
        );
        assert.equal(
          (
            await gymCmd(h, desk, gym, 'payment.record', {
              memberId: m,
              expectedRevision: await revision(h, m),
              paymentId: randomUUID(),
              amountPaise: 100,
              method: 'cash',
              receivedAt: new Date().toISOString(),
              reference: 'DUPREF',
            })
          ).ok,
          true,
        );
        const dup = {
          memberId: m,
          paymentId: randomUUID(),
          amountPaise: 100,
          method: 'cash',
          receivedAt: new Date().toISOString(),
          reference: 'DUPREF',
        };
        const unreviewed = await gymCmd(h, desk, gym, 'payment.record', {
          ...dup,
          expectedRevision: await revision(h, m),
        });
        assert.equal(
          unreviewed.status,
          409,
          `a duplicate reference needs review: ${brief(unreviewed)}`,
        );
        // G17.api-fix1 (M4): the app tells the two 409s apart by a stable code in the error body, not by message text.
        assert.equal(unreviewed.data.hint, 'duplicate_reference', brief(unreviewed));
        assert.equal(unreviewed.data.code, 'PT409', 'the existing code field is unchanged');
        assert.match(unreviewed.data.message, /duplicate payment reference/, 'the message stays');
        const stale = await gymCmd(h, desk, gym, 'payment.record', {
          ...dup,
          paymentId: randomUUID(),
          reference: 'FRESHREF',
          expectedRevision: (await revision(h, m)) - 1,
        });
        assert.equal(stale.status, 409, brief(stale));
        assert.equal(stale.data.hint, 'stale_revision', brief(stale));
        const selfReviewed = await gymCmd(h, desk, gym, 'payment.record', {
          ...dup,
          reviewDuplicateReference: true,
          expectedRevision: await revision(h, m),
        });
        assert.equal(
          selfReviewed.status,
          403,
          'front desk cannot review its own duplicate reference',
        );
        const reviewed = await gymCmd(h, manager, gym, 'payment.record', {
          ...dup,
          reviewDuplicateReference: true,
          expectedRevision: await revision(h, m),
        });
        assert.equal(reviewed.ok, true, brief(reviewed));
      },
    );

    // ---- AC35: concurrent refund and reversal of the same principal.
    await check(
      'AC35 a concurrent refund and reversal of the same principal: exactly one commits, the other is 409, and the ledger counts it once',
      async () => {
        const gym = await createGym(h, owner, gyms);
        const planId = await savePlan(h, owner, gym);
        const m = await addMember(h, gym, owner, 'Concurrent fixture');
        ok((await issueTerm(h, owner, gym, m, planId, today(-2))).out);
        const paid = await payAmount(h, owner, gym, m, 100000);
        ok(paid.out);
        for (let round = 0; round < 3; round++) {
          const start = round * 10000;
          const rev = await revision(h, m);
          const base = {
            memberId: m,
            paymentId: paid.paymentId,
            amountPaise: 10000,
            principalStartPaise: start,
            reason: 'race',
            method: 'cash',
            reference: `R${round}`,
            occurredAt: new Date().toISOString(),
            expectedRevision: rev,
          };
          const [a, b] = await Promise.all([
            gymCmd(h, owner, gym, 'payment.refund', base),
            gymCmd(h, owner, gym, 'payment.reverse', base),
          ]);
          assert.deepEqual(
            [a.ok, b.ok].sort(),
            [false, true],
            `round ${round}: ${brief(a)} / ${brief(b)}`,
          );
          const loser = a.ok ? b : a;
          assert.equal(loser.status, 409, `the loser answers 409, not 500: ${brief(loser)}`);
          assert.equal(
            (await admin(`/rest/v1/gym_principal_events?payment_id=eq.${paid.paymentId}&select=id`))
              .data.length,
            round + 1,
          );
        }
        const b = await balanceOf(h, owner, gym, m);
        assert.equal(b.principal, 70000);
        assert.equal(b.principal, b.allocated + b.credit);
        assert.equal((await dashboard(gym)).collections, 70000);
        const parallelSame = await Promise.all(
          [1, 2, 3].map(async () =>
            gymCmd(h, owner, gym, 'payment.reverse', {
              memberId: m,
              paymentId: paid.paymentId,
              amountPaise: 5000,
              principalStartPaise: 90000,
              reason: 'same portion',
              expectedRevision: await revision(h, m),
            }),
          ),
        );
        assert.equal(
          parallelSame.filter((r) => r.ok).length,
          1,
          'three callers, one portion: one wins',
        );
        assert.ok(parallelSame.filter((r) => !r.ok).every((r) => r.status === 409));
      },
    );

    // ---- AC35: atomic correction groups.
    await check(
      'a correction group is atomic: a failing step leaves no step, no group and no receipt number consumed',
      async () => {
        const gym = await createGym(h, owner, gyms);
        const planId = await savePlan(h, owner, gym);
        const [a, b] = [
          await addMember(h, gym, owner, 'Group A'),
          await addMember(h, gym, owner, 'Group B'),
        ];
        ok((await issueTerm(h, owner, gym, a, planId, today(-2))).out);
        const first = await payAmount(h, owner, gym, a, 100000);
        ok(first.out);
        const counterBefore = sql(
          `select last from public.gym_receipt_counters where gym_id='${gym}' and kind='payment'`,
        );
        const stepIds = [randomUUID(), randomUUID()];
        const group = (groupId, steps, members) =>
          gymCmd(h, owner, gym, 'finance.group', {
            groupId,
            reason: 'atomic check',
            members,
            steps,
          });
        const members = async () => [
          { memberId: a, expectedRevision: await revision(h, a) },
          { memberId: b, expectedRevision: await revision(h, b) },
        ];
        const reverse = {
          memberId: a,
          paymentId: first.paymentId,
          amountPaise: 100000,
          principalStartPaise: 0,
          reason: 'wrong member',
          method: 'cash',
          reference: 'g',
          occurredAt: new Date().toISOString(),
        };
        const failing = await group(
          randomUUID(),
          [
            { id: stepIds[0], kind: 'payment.reverse', payload: reverse },
            { id: stepIds[1], kind: 'payment.refund', payload: { ...reverse, amountPaise: 1 } },
          ],
          await members(),
        );
        assert.equal(
          failing.status,
          409,
          `the second step overlaps the first: ${brief(failing)} ${message(failing)}`,
        );
        assert.equal(
          (await admin(`/rest/v1/gym_principal_events?payment_id=eq.${first.paymentId}&select=id`))
            .data.length,
          0,
          'step one was rolled back',
        );
        assert.equal(
          (await admin(`/rest/v1/gym_commands?id=in.(${stepIds.join(',')})&select=id`)).data.length,
          0,
        );
        assert.equal(
          (await admin(`/rest/v1/gym_correction_groups?gym_id=eq.${gym}&select=id`)).data.length,
          0,
        );
        const secondPay = {
          id: randomUUID(),
          kind: 'payment.record',
          payload: {
            memberId: b,
            paymentId: randomUUID(),
            amountPaise: 100000,
            method: 'cash',
            receivedAt: new Date().toISOString(),
            reference: '',
          },
        };
        const failingRecord = await group(
          randomUUID(),
          [
            {
              id: randomUUID(),
              kind: 'payment.record',
              payload: { ...secondPay.payload, paymentId: randomUUID() },
            },
            {
              id: randomUUID(),
              kind: 'payment.reverse',
              payload: { ...reverse, amountPaise: 999999999 },
            },
          ],
          await members(),
        );
        assert.equal(failingRecord.ok, false);
        assert.equal(
          sql(
            `select last from public.gym_receipt_counters where gym_id='${gym}' and kind='payment'`,
          ),
          counterBefore,
          'a rolled-back group consumes no receipt number',
        );
        const groupId = randomUUID();
        const good = [{ id: stepIds[0], kind: 'payment.reverse', payload: reverse }, secondPay];
        const stale = await group(groupId, good, [
          { memberId: a, expectedRevision: 999 },
          { memberId: b, expectedRevision: await revision(h, b) },
        ]);
        assert.equal(stale.status, 409, 'a stale member revision refuses the whole group');
        const opId = randomUUID();
        const bound = await members();
        const send = () =>
          gymCmd(
            h,
            owner,
            gym,
            'finance.group',
            { groupId, reason: 'atomic check', members: bound, steps: good },
            opId,
          );
        const done = ok(await send(), 'group');
        assert.equal(done.steps.length, 2);
        assert.deepEqual(
          ok(await send()),
          done,
          'a replay of the group returns the stored outcome',
        );
        assert.equal(
          (await group(groupId, good, await members())).status,
          409,
          'a group ID is used once',
        );
        assert.equal(
          (await admin(`/rest/v1/gym_correction_groups?id=eq.${groupId}&select=links,reason`))
            .data[0].links.length,
          2,
        );
        assert.equal(
          Number(
            sql(
              `select last from public.gym_receipt_counters where gym_id='${gym}' and kind='payment'`,
            ),
          ),
          Number(counterBefore) + 1,
        );
        // Shape checks: too many steps, a step for a member outside the group, a reused step ID, another gym's payment.
        const seven = Array.from({ length: 7 }, () => ({
          id: randomUUID(),
          kind: 'credit.apply',
          payload: { memberId: a },
        }));
        {
          const o = await group(randomUUID(), seven, await members());
          assert.equal(o.status, 422, `seven steps: ${brief(o)} ${message(o)}`);
        }
        {
          const o = await group(
            randomUUID(),
            [{ id: randomUUID(), kind: 'credit.apply', payload: { memberId: randomUUID() } }],
            await members(),
          );
          assert.equal(o.status, 422, `a member outside the group: ${brief(o)} ${message(o)}`);
        }
        {
          const o = await group(
            randomUUID(),
            [{ id: stepIds[0], kind: 'credit.apply', payload: { memberId: a } }],
            await members(),
          );
          assert.equal(o.status, 409, `a reused step id: ${brief(o)} ${message(o)}`);
        }
        {
          const o = await group(
            randomUUID(),
            [{ id: randomUUID(), kind: 'member.archive', payload: { memberId: a } }],
            await members(),
          );
          assert.equal(o.status, 422, `a non-finance step: ${brief(o)} ${message(o)}`);
        }
        const other = await createGym(h, owner, gyms);
        const foreignMember = await addMember(h, other, owner, 'Foreign');
        assert.equal(
          (
            await group(
              randomUUID(),
              [{ id: randomUUID(), kind: 'credit.apply', payload: { memberId: foreignMember } }],
              [{ memberId: foreignMember, expectedRevision: 1 }],
            )
          ).status,
          404,
          "another gym's member is not-found in this gym",
        );
      },
    );

    // ---- AC20: 50 parallel payments, a rolled-back attempt, replays.
    await check(
      'AC20 50 parallel payments give unique gap-free receipt numbers; a rolled-back attempt consumes none; replays return the same receipt and write nothing',
      async () => {
        const gym = await createGym(h, owner, gyms);
        const { ids } = await importMembers(h, owner, gym, 50, { prefix: 'Parallel' });
        const year = new Date().getUTCFullYear();
        const sent = ids.map((memberId, i) => ({
          memberId,
          id: randomUUID(),
          paymentId: randomUUID(),
          body: {
            memberId,
            expectedRevision: 1,
            paymentId: null,
            amountPaise: 100 + i,
            method: 'cash',
            receivedAt: new Date().toISOString(),
            reference: `P${i}`,
            note: 'Disposable concurrency fixture, not actual money',
          },
        }));
        sent.forEach((s) => (s.body.paymentId = s.paymentId));
        const results = await Promise.all(
          sent.map((s) => gymCmd(h, owner, gym, 'payment.record', s.body, s.id)),
        );
        const first = results.map((r) => ok(r, 'parallel payment'));
        const numbers = first.map((r) => r.receipt);
        assert.equal(new Set(numbers).size, 50, 'every receipt number is unique');
        const code = (await admin(`/rest/v1/gyms?id=eq.${gym}&select=code`)).data[0].code;
        assert.deepEqual(
          numbers.map((n) => Number(n.split('/').at(-1))).sort((x, y) => x - y),
          Array.from({ length: 50 }, (_, i) => i + 1),
          'gap-free from 000001',
        );
        assert.ok(
          numbers.every(
            (n) =>
              new RegExp(`^${code}/\\d{4}/\\d{6}$`).test(n) && Number(n.split('/')[1]) >= year - 1,
          ),
        );
        // One attempted transaction is rolled back after it took the next number.
        const token = owner.token.split('.')[1];
        const claims = Buffer.from(token, 'base64url').toString('utf8');
        const attempt = {
          id: randomUUID(),
          gymId: gym,
          ownerId: owner.id,
          kind: 'payment.record',
          payload: {
            memberId: ids[0],
            expectedRevision: 2,
            paymentId: randomUUID(),
            amountPaise: 777,
            method: 'cash',
            receivedAt: new Date().toISOString(),
            reference: '',
          },
        };
        const out = sql(
          '',
          `begin;\nselect set_config('request.jwt.claims', $c$${claims}$c$, true);\nset local role authenticated;\nselect (public.gym_command_v1($j$${JSON.stringify(attempt)}$j$::jsonb))->>'receipt';\nrollback;\n`,
        );
        assert.match(
          out,
          new RegExp(`${code}/\\d{4}/000051`),
          `the attempt took number 51 inside its own transaction: ${out}`,
        );
        assert.equal(
          sql(
            `select last from public.gym_receipt_counters where gym_id='${gym}' and kind='payment'`,
          ),
          '50',
          'the rollback gave the number back',
        );
        const next = ok(
          await gymCmd(h, owner, gym, 'payment.record', {
            ...sent[0].body,
            expectedRevision: 2,
            paymentId: randomUUID(),
            reference: 'after',
          }),
          'payment after the rollback',
        );
        assert.ok(
          next.receipt.endsWith('/000051'),
          `the next committed receipt is 51: ${next.receipt}`,
        );
        // Replays of all 50 keys return the same receipt and write nothing.
        const before = sql(`select count(*) from public.gym_payments where gym_id='${gym}'`);
        const replays = await Promise.all(
          sent.map((s) => gymCmd(h, owner, gym, 'payment.record', s.body, s.id)),
        );
        assert.deepEqual(
          replays.map((r) => ok(r).receipt),
          numbers,
          'each replay returns its original receipt',
        );
        assert.equal(
          sql(`select count(*) from public.gym_payments where gym_id='${gym}'`),
          before,
          'a replay creates no payment',
        );
        const changed = await gymCmd(
          h,
          owner,
          gym,
          'payment.record',
          { ...sent[0].body, amountPaise: 1 },
          sent[0].id,
        );
        assert.equal(changed.status, 400, 'the same key with another amount is refused');
        const receipts = (
          await admin(`/rest/v1/gym_receipts?gym_id=eq.${gym}&select=number&order=number`)
        ).data.map((r) => r.number);
        assert.equal(new Set(receipts).size, receipts.length);
      },
    );

    await check(
      'settled finance rows are append-only in all six ledger tables: no change and no deletion from the service role either',
      async () => {
        const gym = await createGym(h, owner, gyms);
        const planId = await savePlan(h, owner, gym);
        const m = await addMember(h, gym, owner, 'Append only fixture');
        ok((await issueTerm(h, owner, gym, m, planId, today(-2))).out);
        const paid = await payAmount(h, owner, gym, m, 40000);
        ok(paid.out);
        ok(
          await gymCmd(h, owner, gym, 'payment.refund', {
            memberId: m,
            paymentId: paid.paymentId,
            amountPaise: 10000,
            principalStartPaise: 0,
            reason: 'fixture',
            method: 'cash',
            reference: 'AO1',
            occurredAt: new Date().toISOString(),
            expectedRevision: await revision(h, m),
          }),
          'refund',
        );
        const charge = (await admin(`/rest/v1/gym_charges?gym_id=eq.${gym}&select=id&limit=1`))
          .data[0];
        ok(
          await gymCmd(h, owner, gym, 'charge.waive', {
            memberId: m,
            chargeId: charge.id,
            amountPaise: 1000,
            reason: 'fixture',
            expectedRevision: await revision(h, m),
          }),
          'waiver',
        );
        const LEDGER = [
          'gym_charges',
          'gym_charge_adjustments',
          'gym_payments',
          'gym_principal_events',
          'gym_allocations',
          'gym_receipts',
        ];
        for (const table of LEDGER) {
          const rows = (await admin(`/rest/v1/${table}?gym_id=eq.${gym}&select=*`)).data;
          assert.ok(rows.length > 0, `${table} has fixture rows`);
          const column = Object.keys(rows[0]).find((k) => k !== 'id' && k !== 'gym_id');
          const patch = await admin(`/rest/v1/${table}?id=eq.${rows[0].id}`, {
            method: 'PATCH',
            body: { [column]: rows[0][column] },
          });
          assert.equal(patch.ok, false, `${table} cannot be updated, not even to the same value`);
          const del = await admin(`/rest/v1/${table}?id=eq.${rows[0].id}`, { method: 'DELETE' });
          assert.equal(del.ok, false, `${table} cannot be deleted while the gym is open`);
          assert.equal(
            (await admin(`/rest/v1/${table}?gym_id=eq.${gym}&select=id`)).data.length,
            rows.length,
            `${table} is untouched`,
          );
        }
        const attempt = db.psql(['-q'], 'begin;\ntruncate public.gym_receipts;\nrollback;\n');
        assert.match(
          `${attempt.stderr}`,
          /append-only|cannot truncate/,
          'a truncate of the receipts is refused',
        );
        assert.ok(
          Number(sql(`select count(*) from public.gym_receipts where gym_id='${gym}'`)) >= 2,
        );
      },
    );

    await check(
      'one operation ID sent eight times at once applies once: the same receipt comes back every time and one payment exists',
      async () => {
        const gym = await createGym(h, owner, gyms);
        const planId = await savePlan(h, owner, gym);
        const m = await addMember(h, gym, owner, 'Same ID fixture');
        ok((await issueTerm(h, owner, gym, m, planId, today(-2))).out);
        const body = {
          memberId: m,
          expectedRevision: await revision(h, m),
          paymentId: randomUUID(),
          amountPaise: 3300,
          method: 'cash',
          receivedAt: new Date().toISOString(),
          reference: 'ONCE',
        };
        const id = randomUUID();
        const results = await Promise.all(
          Array.from({ length: 8 }, () => gymCmd(h, owner, gym, 'payment.record', body, id)),
        );
        const receipts = results.map((r) => ok(r, `same-ID send ${brief(r)}`).receipt);
        assert.equal(new Set(receipts).size, 1, `one receipt for every send: ${receipts}`);
        assert.equal(sql(`select count(*) from public.gym_payments where gym_id='${gym}'`), '1');
        assert.equal(sql(`select count(*) from public.gym_receipts where gym_id='${gym}'`), '1');
      },
    );

    await check(
      'a front desk cannot review its own duplicate reference in any spelling: the key itself is refused, and a non-boolean is a 422',
      async () => {
        const gym = await createGym(h, owner, gyms);
        await grantRole(h, gym, desk, 'front_desk');
        const planId = await savePlan(h, owner, gym);
        const m = await addMember(h, gym, owner, 'Spelling fixture');
        ok((await issueTerm(h, owner, gym, m, planId, today(-2))).out);
        const base = () => ({
          memberId: m,
          paymentId: randomUUID(),
          amountPaise: 100,
          method: 'cash',
          receivedAt: new Date().toISOString(),
          reference: 'SPELL1',
        });
        ok(
          await gymCmd(h, owner, gym, 'payment.record', {
            ...base(),
            expectedRevision: await revision(h, m),
          }),
          'first use of the reference',
        );
        const payments = () =>
          sql(`select count(*) from public.gym_payments where gym_id='${gym}'`);
        const before = payments();
        for (const spelling of [
          'yes',
          '1',
          1,
          't',
          'on',
          'TRUE',
          'tr',
          'true',
          true,
          false,
          null,
        ]) {
          const out = await gymCmd(h, desk, gym, 'payment.record', {
            ...base(),
            reviewDuplicateReference: spelling,
            expectedRevision: await revision(h, m),
          });
          assert.equal(
            out.status,
            403,
            `front desk with ${JSON.stringify(spelling)}: ${brief(out)}`,
          );
        }
        assert.equal(payments(), before, 'no duplicate payment was written');
        for (const spelling of ['yes', '1', 1, 'tr', null]) {
          const out = await gymCmd(h, owner, gym, 'payment.record', {
            ...base(),
            reviewDuplicateReference: spelling,
            expectedRevision: await revision(h, m),
          });
          assert.equal(out.status, 422, `owner with ${JSON.stringify(spelling)}: ${brief(out)}`);
        }
        assert.equal(payments(), before);
      },
    );

    await check(
      "a correction group names each member once, answers 404 for another gym's group or step IDs, and 422 for malformed IDs and numbers",
      async () => {
        const [gym1, gym2] = [await createGym(h, owner, gyms), await createGym(h, owner, gyms)];
        const [a, b] = [
          await addMember(h, gym1, owner, 'Dup A'),
          await addMember(h, gym2, owner, 'Other gym member'),
        ];
        const pay = (member, extra = {}) => ({
          memberId: member,
          paymentId: randomUUID(),
          amountPaise: 500,
          method: 'cash',
          receivedAt: new Date().toISOString(),
          reference: '',
          ...extra,
        });
        const group = async (gym, member, o = {}) =>
          gymCmd(h, owner, gym, 'finance.group', {
            groupId: randomUUID(),
            reason: 'check',
            members: [{ memberId: member, expectedRevision: await revision(h, member) }],
            steps: [{ id: randomUUID(), kind: 'payment.record', payload: pay(member) }],
            ...o,
          });
        const twice = await group(gym1, a, {
          members: [
            { memberId: a, expectedRevision: await revision(h, a) },
            { memberId: a, expectedRevision: await revision(h, a) },
          ],
        });
        assert.equal(twice.status, 422, `the same member twice: ${brief(twice)}`);
        assert.equal(sql(`select count(*) from public.gym_payments where gym_id='${gym1}'`), '0');
        const good = await group(gym1, a);
        ok(good, 'a valid group');
        const groupId = ok(good).groupId;
        const stepId = ok(good).steps[0].stepId;
        const foreignGroup = await group(gym2, b, { groupId });
        assert.equal(foreignGroup.status, 404, `another gym's group ID: ${brief(foreignGroup)}`);
        const foreignStep = await group(gym2, b, {
          steps: [{ id: stepId, kind: 'payment.record', payload: pay(b) }],
        });
        assert.equal(foreignStep.status, 404, `another gym's step ID: ${brief(foreignStep)}`);
        const sameGym = await group(gym1, a, { groupId });
        assert.equal(sameGym.status, 409, 'a reused group ID in the same gym stays 409');
        assert.equal((await group(gym1, a, { groupId: 'not-a-uuid' })).status, 422, 'bad group ID');
        for (const shape of [
          { steps: 'x' },
          { steps: null },
          { members: 'x' },
          { members: null },
          { steps: [] },
        ])
          assert.equal(
            (await group(gym1, a, shape)).status,
            422,
            `malformed ${JSON.stringify(shape)}`,
          );
        assert.equal(
          (
            await group(gym1, a, {
              steps: [{ id: 'nope', kind: 'payment.record', payload: pay(a) }],
            })
          ).status,
          422,
          'bad step ID',
        );
        assert.equal(
          (await group(gym1, a, { members: [{ memberId: a, expectedRevision: 'abc' }] })).status,
          422,
          'bad revision',
        );
        assert.equal(
          (await group(gym1, a, { members: [{ memberId: 'x', expectedRevision: 1 }] })).status,
          422,
          'bad member ID',
        );
      },
    );

    // ---- AC43: a front desk prepares a renewal, records real money, and cannot approve; the owner issues it; money is kept.
    await check(
      'AC43 front desk prepares a renewal and records real money; only an owner or manager issues the membership and fee; rejection keeps the money',
      async () => {
        const gym = await createGym(h, owner, gyms);
        await grantRole(h, gym, desk, 'front_desk');
        await grantRole(h, gym, manager, 'manager');
        const planId = await savePlan(h, owner, gym, { feePaise: 100000 });
        const m = await addMember(h, gym, desk, 'Renewal fixture');
        const requestId = randomUUID();
        const prepare = (user, id, extra = {}) =>
          gymCmd(h, user, gym, 'request.prepare', {
            requestId: id,
            memberId: m,
            type: 'membership.issue',
            planId,
            planVersion: 1,
            startsOn: today(1),
            reason: 'Member asked at the desk',
            ...extra,
          });
        ok(await prepare(desk, requestId), 'request.prepare');
        assert.equal(
          (await account(gym, m)).data.memberships.length,
          0,
          'a request activates nothing',
        );
        assert.equal((await account(gym, m)).data.charges.length, 0, 'a request is not a charge');
        const received = await payAmount(h, desk, gym, m, 100000);
        ok(received.out, 'front desk records the money');
        let view = (await account(gym, m)).data;
        assert.equal(view.balance.credit, 100000);
        assert.equal(view.balance.due, 0);
        assert.equal(
          view.creditLabel,
          'pending_membership_approval',
          'the credit says it waits for a membership approval',
        );
        assert.equal(
          view.memberships.length,
          0,
          'recording money before approval does not activate the membership',
        );
        assert.equal(view.requests.length, 1);
        // The desk cannot issue, approve, waive or change a price.
        const pv = ok(
          await h.rpc('gym_request_preview_v1', { p_gym: gym, p_request: requestId }, owner.token),
          'preview',
        );
        assert.equal(pv.plan.feePaise, 100000);
        assert.equal(
          pv.receivedCreditPaise,
          100000,
          'the approver sees the money already received',
        );
        assert.deepEqual(pv.conflicts, []);
        assert.equal(
          pv.validThrough,
          sql(`select (private.membership_end('${today(1)}'::date,1,'months')-1)::text`),
          'the preview shows the valid-through date',
        );
        for (const [label, out] of [
          [
            'approve',
            await gymCmd(h, desk, gym, 'request.approve', {
              requestId,
              expectedRevision: 1,
              previewHash: pv.previewHash,
            }),
          ],
          [
            'issue',
            await gymCmd(h, desk, gym, 'membership.issue', {
              memberId: m,
              expectedRevision: await revision(h, m),
              planId,
              planVersion: 1,
              membershipId: randomUUID(),
              startsOn: today(1),
            }),
          ],
          [
            'waive',
            await gymCmd(h, desk, gym, 'charge.waive', {
              memberId: m,
              expectedRevision: await revision(h, m),
              chargeId: randomUUID(),
              amountPaise: 1,
              reason: 'x',
            }),
          ],
          [
            'plan price',
            await gymCmd(h, desk, gym, 'plan.save', {
              planId,
              baseVersion: 1,
              code: 'MONTH',
              name: 'Cheap',
              durationValue: 1,
              durationUnit: 'months',
              feePaise: 1,
            }),
          ],
        ])
          assert.equal(out.status, 403, `${label}: ${brief(out)} ${message(out)}`);
        // A price change after the preview makes the approval stale.
        ok(
          await gymCmd(h, owner, gym, 'plan.save', {
            planId,
            baseVersion: 1,
            code: 'MONTH',
            name: 'One month',
            durationValue: 1,
            durationUnit: 'months',
            feePaise: 120000,
            freezeDays: 7,
          }),
          'owner changes the price',
        );
        const stale = await gymCmd(h, owner, gym, 'request.approve', {
          requestId,
          expectedRevision: 1,
          previewHash: pv.previewHash,
        });
        assert.equal(
          stale.status,
          409,
          `a stale preview is refused: ${brief(stale)} ${message(stale)}`,
        );
        const fresh = ok(
          await h.rpc(
            'gym_request_preview_v1',
            { p_gym: gym, p_request: requestId },
            manager.token,
          ),
          'preview as manager',
        );
        assert.equal(fresh.plan.feePaise, 120000);
        assert.equal(fresh.proposedFeePaise, 100000);
        assert.equal(fresh.feeChanged, true, 'the approver is shown that the price moved');
        const approveId = randomUUID();
        const approved = ok(
          await gymCmd(
            h,
            manager,
            gym,
            'request.approve',
            { requestId, expectedRevision: 1, previewHash: fresh.previewHash },
            approveId,
          ),
          'request.approve',
        );
        assert.deepEqual(
          ok(
            await gymCmd(
              h,
              manager,
              gym,
              'request.approve',
              { requestId, expectedRevision: 1, previewHash: fresh.previewHash },
              approveId,
            ),
          ),
          approved,
          'an approval replays',
        );
        view = (await account(gym, m)).data;
        assert.equal(view.memberships.length, 1);
        assert.equal(
          view.memberships[0].actor_id,
          manager.id,
          'the approving actor issues the membership',
        );
        assert.equal(view.charges[0].amount_paise, 120000, "the fee is today's price");
        assert.equal(view.charges[0].actor_id, manager.id);
        assert.equal(view.balance.credit, 100000, 'received money is kept, not silently applied');
        assert.equal(view.balance.due, 120000);
        assert.equal(view.requests[0].status, 'approved');
        const twice = await gymCmd(h, manager, gym, 'request.approve', {
          requestId,
          expectedRevision: 2,
          previewHash: fresh.previewHash,
        });
        assert.equal(twice.status, 409, 'a request is approved once');
        // A rejected request leaves the money.
        const rejectedId = randomUUID();
        ok(await prepare(desk, rejectedId, { startsOn: today(200) }), 'second request');
        assert.equal(
          (
            await gymCmd(h, desk, gym, 'request.reject', {
              requestId: rejectedId,
              expectedRevision: 1,
              reason: 'no',
            })
          ).status,
          403,
        );
        ok(
          await gymCmd(h, owner, gym, 'request.reject', {
            requestId: rejectedId,
            expectedRevision: 1,
            reason: 'Member changed their mind',
          }),
          'reject',
        );
        view = (await account(gym, m)).data;
        assert.equal(view.memberships.length, 1, 'a rejection creates nothing');
        assert.equal(view.balance.credit, 100000, 'a rejection does not erase received money');
        assert.equal(view.requests.find((r) => r.id === rejectedId).status, 'rejected');
        assert.equal(view.creditLabel, 'unapplied_credit');
        // The desk may withdraw its own request; a conflict is shown and blocks approval.
        const own = randomUUID();
        ok(await prepare(desk, own, { startsOn: today(2) }), 'overlapping request');
        const conflict = ok(
          await h.rpc('gym_request_preview_v1', { p_gym: gym, p_request: own }, owner.token),
        );
        assert.ok(
          conflict.conflicts.includes('MEMBERSHIP_OVERLAP'),
          'an overlap is shown to the approver',
        );
        assert.equal(
          (
            await gymCmd(h, owner, gym, 'request.approve', {
              requestId: own,
              expectedRevision: 1,
              previewHash: conflict.previewHash,
            })
          ).status,
          409,
        );
        ok(
          await gymCmd(h, desk, gym, 'request.cancel', {
            requestId: own,
            expectedRevision: 1,
            reason: 'My mistake',
          }),
          'withdraw',
        );
        // A cancellation request is approved by an owner, not the desk.
        const cancelRequest = randomUUID();
        ok(
          await gymCmd(h, desk, gym, 'request.prepare', {
            requestId: cancelRequest,
            memberId: m,
            type: 'membership.cancel',
            membershipId: view.memberships[0].id,
            effectiveOn: today(10),
            reason: 'Moving',
          }),
          'cancel request',
        );
        const cp = ok(
          await h.rpc(
            'gym_request_preview_v1',
            { p_gym: gym, p_request: cancelRequest },
            owner.token,
          ),
        );
        assert.equal(cp.membership.id, view.memberships[0].id);
        ok(
          await gymCmd(h, owner, gym, 'request.approve', {
            requestId: cancelRequest,
            expectedRevision: 1,
            previewHash: cp.previewHash,
          }),
          'approve cancellation',
        );
        assert.equal((await account(gym, m)).data.memberships[0].cancelled_on, today(10));
        // Tenancy: another gym's request is not found; a linked member cannot touch requests.
        const other = await createGym(h, owner, gyms);
        assert.equal(
          (
            await h.rpc(
              'gym_request_preview_v1',
              { p_gym: other, p_request: requestId },
              owner.token,
            )
          ).status,
          404,
        );
        assert.equal(
          (
            await gymCmd(h, outsider, gym, 'request.prepare', {
              requestId: randomUUID(),
              memberId: m,
              type: 'membership.cancel',
              reason: 'x',
            })
          ).status,
          404,
        );
        const linked = await activeAccount(h, 'linked', notices);
        await linkMember(h, m, linked);
        assert.equal(
          (
            await gymCmd(h, linked, gym, 'request.prepare', {
              requestId: randomUUID(),
              memberId: m,
              type: 'membership.cancel',
              reason: 'x',
            })
          ).status,
          403,
        );
        assert.equal(
          (await h.call(`/rest/v1/gym_requests?gym_id=eq.${gym}`, { token: linked.token })).data
            .length,
          0,
          'a member cannot read staff requests',
        );
      },
    );
    await check(
      'G17.api-fix1 every ID the finance commands derive (the cancel and issue steps of an approved request, its membership) is a valid RFC 4122 UUID',
      async () => {
        // Runs after the approved renewal and cancellation requests above, so those derived IDs exist in the gym's tables.
        const inGyms = gyms.map((g) => `'${g}'`).join(',');
        const derived = sql(
          `select count(*) filter (where id::text !~ '${RFC4122_UUID.source}')||'/'||count(*) from public.gym_commands where gym_id in (${inGyms}) and kind in ('membership.cancel','membership.issue')`,
        );
        assert.match(
          derived,
          /^0\/[1-9]/,
          `derived command IDs outside RFC 4122 / all: ${derived}`,
        );
        // The derivation itself is unchanged: each approval's inner command and membership ID is derived from the request and
        // the approving command's IDs, so an approval replayed or recomputed names the same rows.
        const issued = sql(
          `select count(*) filter (where r.result->>'membershipId'=private.derived_uuid(r.id::text||':membership')::text)||'/'||count(*)
             from public.gym_requests r where r.gym_id in (${inGyms}) and r.status='approved' and r.type<>'membership.cancel'`,
        );
        assert.match(
          issued,
          /^([1-9]\d*)\/\1$/,
          `approved renewals with a derived membership ID: ${issued}`,
        );
        const steps = sql(
          `select count(*) filter (where exists(select 1 from public.gym_commands i where i.gym_id=c.gym_id
                   and i.kind=case when r.type='membership.cancel' then 'membership.cancel' else 'membership.issue' end
                   and i.id=private.derived_uuid(c.id::text||case when r.type='membership.cancel' then ':cancel' else ':issue' end)))||'/'||count(*)
             from public.gym_commands c join public.gym_requests r on r.gym_id=c.gym_id and r.id::text=c.result->>'requestId'
            where c.gym_id in (${inGyms}) and c.kind='request.approve'`,
        );
        // Each approval's step uses its own seed: ':issue' for a renewal or new term, ':cancel' for a cancellation (never swapped).
        assert.match(
          steps,
          /^([1-9]\d*)\/\1$/,
          `approvals whose inner command ID is derived: ${steps}`,
        );
        const approvals = sql(
          `select count(*) filter (where r.type='membership.cancel')||'/'||count(*) filter (where r.type<>'membership.cancel')
             from public.gym_commands c join public.gym_requests r on r.gym_id=c.gym_id and r.id::text=c.result->>'requestId'
            where c.gym_id in (${inGyms}) and c.kind='request.approve'`,
        );
        assert.match(
          approvals,
          /^[1-9]\d*\/[1-9]\d*$/,
          `the suite approves both kinds: ${approvals}`,
        );
        // A 409 that is neither case (overlapping terms) keeps no hint, so the app never mistakes it for a stale revision.
        const hintGym = await createGym(h, owner, gyms);
        const hintPlan = await savePlan(h, owner, hintGym, { code: 'HINT', name: 'Hint plan' });
        const [hintMember] = (await importMembers(h, owner, hintGym, 1, { prefix: 'Hint' })).ids;
        ok((await issueTerm(h, owner, hintGym, hintMember, hintPlan, today(1))).out, 'first term');
        const overlap = (await issueTerm(h, owner, hintGym, hintMember, hintPlan, today(2))).out;
        assert.equal(overlap.status, 409, brief(overlap));
        assert.equal(overlap.data.code, 'PT409');
        assert.equal(overlap.data.hint ?? null, null, `an overlap has no hint: ${brief(overlap)}`);
        const swept = gymIdsOutsideRfc4122(sql, gyms);
        assert.ok(swept.seen > 100, `the sweep looked at ${swept.seen} IDs`);
        assert.ok(swept.tables.includes('public.gym_memberships'));
        assert.deepEqual(swept.bad, [], `IDs outside RFC 4122: ${swept.bad.slice(0, 3)}`);
      },
    );
  } finally {
    const problems = await purgeGyms(h, gyms, options);
    if (problems.length) throw new Error(`Fixture cleanup needs attention: ${problems.join('; ')}`);
  }
}

export const main = (options) => runSuite('gym finance', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
