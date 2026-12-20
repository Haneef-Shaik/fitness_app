import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  LOCAL_API_URL,
  REPO_ROOT,
  invokedDirectly,
  localDatabase,
  psqlFailure,
} from './local-stack.mjs';
import { brief, runSuite } from './identity-harness.mjs';
import {
  activeAccount,
  addMember,
  adminCmd,
  createGym,
  gate,
  grantRole,
  gymCmd,
  linkMember,
  message,
  noticeVersions,
  ok,
  purgeGyms,
  revision,
  seedLedger,
  today,
} from './gym-fixtures.mjs';

// G16.api box 2 (PRD 12.1, 22.1; AC21 role part): staff are invited by verified email and claim with it, a role change or a
// revocation takes effect on the very next request with the same token, a revoked session reads no gym row, a gym keeps one
// owner, ownership moves only after a recent sign-in, and every change is audited. Every account and gym is synthetic.

export async function suite({ h, check, options }) {
  const notices = await noticeVersions(h);
  const gyms = [];
  const projectOptions = {
    projectDir: options.projectDir ?? REPO_ROOT,
    expectedApiUrl: options.expectedApiUrl ?? LOCAL_API_URL,
  };
  try {
    const make = (label) => activeAccount(h, label, notices);
    let [owner, manager, desk, member, outsider, spare] = await Promise.all(
      ['owner', 'manager', 'desk', 'member', 'outsider', 'spare'].map(make),
    );
    const gym = await createGym(h, owner, gyms);
    const admin = (path, o = {}) => h.call(path, { admin: true, ...o });
    const invite = async (as, who, role) => {
      const inviteId = randomUUID();
      const out = await adminCmd(h, as, gym, 'staff.invite', { inviteId, email: who.email, role });
      return { inviteId, out };
    };
    const claim = (who, inviteId) => h.rpc('gym_staff_claim_v1', { p_invite: inviteId }, who.token);
    const staffList = async (as = owner) =>
      ok(await h.rpc('gym_staff_list_v1', { p_gym: gym }, as.token), 'staff list');
    const roleOf = async (who) => (await staffList()).staff.find((s) => s.userId === who.id);
    const mid = await addMember(h, gym, owner, 'Linked member');
    await linkMember(h, mid, member);
    const ledger = await seedLedger(h, gym, owner, mid);
    // Invalid input after the role check: a role that may correct finance gets a rule error (400), any other gets 403, nothing is written.
    const refundStub = async (as) =>
      gymCmd(h, as, gym, 'payment.refund', {
        memberId: mid,
        expectedRevision: await revision(h, mid),
        paymentId: ledger.paymentId,
        amountPaise: 0,
        principalStartPaise: 0,
        reason: 'stub',
      });

    await check(
      'invite and claim: the invitee sees the invitation by verified email, claims it, and gets that role',
      async () => {
        const { inviteId, out } = await invite(owner, manager, 'manager');
        ok(out, 'staff.invite');
        const mine = ok(await h.rpc('gym_my_invites_v1', {}, manager.token), 'my invites');
        assert.deepEqual(
          mine.map((i) => [i.id, i.role]),
          [[inviteId, 'manager']],
        );
        assert.deepEqual(
          ok(await h.rpc('gym_my_invites_v1', {}, outsider.token), 'outsider invites'),
          [],
        );
        const claimed = ok(await claim(manager, inviteId), 'claim');
        assert.deepEqual(
          [claimed.gymId, claimed.role, claimed.status],
          [gym, 'manager', 'accepted'],
        );
        assert.equal(ok(await claim(manager, inviteId), 'claim replay').status, 'accepted');
        assert.equal((await roleOf(manager)).role, 'manager');
        const desked = await invite(owner, desk, 'front_desk');
        ok(await claim(desk, desked.inviteId), 'claim desk');
        assert.equal((await roleOf(desk)).role, 'front_desk');
      },
    );
    await check(
      'invite and claim: another account, an unknown ID and a foreign email all get the same 404',
      async () => {
        const { inviteId } = await invite(owner, spare, 'front_desk');
        const stranger = await claim(outsider, inviteId);
        const unknown = await claim(outsider, randomUUID());
        assert.equal(stranger.status, 404);
        assert.equal(unknown.status, 404);
        assert.equal(message(stranger), message(unknown));
        assert.equal(
          (await claim(manager, inviteId)).status,
          404,
          'a staff member of this gym cannot claim an invitation for someone else',
        );
        assert.equal((await adminCmd(h, owner, gym, 'staff.invite_revoke', { inviteId })).ok, true);
      },
    );
    await check(
      'invite and claim: an expired or revoked invitation cannot be claimed, and an expired one can be replaced',
      async () => {
        const first = await invite(owner, spare, 'front_desk');
        ok(first.out, 'invite');
        assert.equal(
          (
            await admin(`/rest/v1/gym_staff_invites?id=eq.${first.inviteId}`, {
              method: 'PATCH',
              body: { expires_at: new Date(Date.now() - 1000).toISOString() },
            })
          ).ok,
          true,
        );
        assert.equal((await claim(spare, first.inviteId)).status, 404);
        const second = await invite(owner, spare, 'front_desk');
        ok(second.out, 'a new invitation after the old one expired');
        ok(
          await adminCmd(h, owner, gym, 'staff.invite_revoke', { inviteId: second.inviteId }),
          'revoke',
        );
        assert.equal((await claim(spare, second.inviteId)).status, 404);
      },
    );
    await check(
      'invite and claim: a second pending invitation or one for current staff conflicts with 409',
      async () => {
        const first = await invite(owner, spare, 'front_desk');
        ok(first.out, 'invite');
        assert.equal((await invite(owner, spare, 'manager')).out.status, 409);
        assert.equal((await invite(owner, manager, 'front_desk')).out.status, 409);
        ok(
          await adminCmd(h, owner, gym, 'staff.invite_revoke', { inviteId: first.inviteId }),
          'revoke',
        );
      },
    );
    await check(
      'invite and claim: a verified email is required, the email is normalised, an invitation dies with its inviter, a closed gym is a 404 and an ownership successor must be an active account',
      async () => {
        const [owner2, mgr2, target, late, phoneOnly, mixed] = await Promise.all(
          ['owner2', 'mgr2', 'target', 'late', 'phone', 'mixed'].map(make),
        );
        const g2 = await createGym(h, owner2, gyms);
        const db = localDatabase(projectOptions);
        const sql = (text) => {
          const out = db.psql(['-q', '-c', text]);
          assert.equal(out.status, 0, psqlFailure(out));
        };
        const invite2 = async (who, role, mail = who.email) => {
          const inviteId = randomUUID();
          ok(
            await adminCmd(h, owner2, g2, 'staff.invite', { inviteId, email: mail, role }),
            'invite',
          );
          return inviteId;
        };
        const claim2 = (who, inviteId) =>
          h.rpc('gym_staff_claim_v1', { p_invite: inviteId }, who.token);
        // 1. A padded, upper-case email is stored in its normal form and the invitee claims with the normal address.
        const mixedId = await invite2(mixed, 'front_desk', ` ${mixed.email.toUpperCase()} `);
        ok(await claim2(mixed, mixedId), 'claim with a normalised email');
        // 2. An account that is active through its phone only has no verified email: it sees no invitation and cannot claim.
        sql(
          `update auth.users set email_confirmed_at=null, phone='91${String(Date.now()).slice(-8)}', phone_confirmed_at=now() where id='${phoneOnly.id}'`,
        );
        const phoneId = await invite2(phoneOnly, 'front_desk');
        assert.deepEqual(
          ok(await h.rpc('gym_my_invites_v1', {}, phoneOnly.token), 'phone invites'),
          [],
        );
        const phoneClaim = await claim2(phoneOnly, phoneId);
        assert.equal(phoneClaim.status, 403, brief(phoneClaim));
        // 3. A successor who is banned cannot receive ownership.
        ok(await claim2(mgr2, await invite2(mgr2, 'manager')), 'claim manager');
        ok(await claim2(target, await invite2(target, 'front_desk')), 'claim target');
        sql(`update auth.users set banned_until=now()+interval '1 day' where id='${target.id}'`);
        const toBanned = await adminCmd(h, owner2, g2, 'staff.transfer_owner', {
          toUserId: target.id,
        });
        assert.equal(toBanned.status, 409, brief(toBanned));
        // 4. An invitation issued by an owner who no longer owns the gym cannot be claimed or listed.
        const lateId = await invite2(late, 'front_desk');
        ok(
          await adminCmd(h, owner2, g2, 'staff.transfer_owner', { toUserId: mgr2.id }),
          'transfer',
        );
        assert.deepEqual(ok(await h.rpc('gym_my_invites_v1', {}, late.token), 'late invites'), []);
        assert.equal((await claim2(late, lateId)).status, 404);
        // 5. A closed gym cannot be joined.
        const closing = await invite2(late, 'front_desk').catch(() => null);
        assert.equal(closing, null, 'the former owner can no longer invite');
        const ownerList = ok(
          await h.rpc('gym_staff_list_v1', { p_gym: g2 }, mgr2.token),
          'staff list',
        );
        assert.ok(
          ownerList.invites.some((i) => i.id === lateId),
          "the new owner sees the old owner's pending invitation and can revoke it",
        );
        ok(
          await adminCmd(h, mgr2, g2, 'staff.invite_revoke', { inviteId: lateId }),
          'revoke stale',
        );
        const fresh = randomUUID();
        ok(
          await adminCmd(h, mgr2, g2, 'staff.invite', {
            inviteId: fresh,
            email: late.email,
            role: 'front_desk',
          }),
          'new owner invites',
        );
        assert.equal(
          (
            await admin(`/rest/v1/gyms?id=eq.${g2}`, {
              method: 'PATCH',
              body: { closed_at: new Date().toISOString() },
            })
          ).ok,
          true,
        );
        assert.equal((await claim2(late, fresh)).status, 404);
      },
    );
    await check(
      'invite and claim: an invitation ID that belongs to another gym answers like an unknown one, and a reused ID in the same gym conflicts',
      async () => {
        const first = await invite(owner, spare, 'front_desk');
        ok(first.out, 'invite');
        const other = await activeAccount(h, 'otherowner', notices);
        const otherGym = await createGym(h, other, gyms);
        const foreign = await adminCmd(h, other, otherGym, 'staff.invite', {
          inviteId: first.inviteId,
          email: 'someone@example.invalid',
          role: 'manager',
        });
        assert.equal(foreign.status, 404, brief(foreign));
        assert.match(message(foreign), /Gym record not found/);
        const same = await adminCmd(h, owner, gym, 'staff.invite', {
          inviteId: first.inviteId,
          email: 'other@example.invalid',
          role: 'manager',
        });
        assert.equal(same.status, 409, brief(same));
        ok(
          await adminCmd(h, owner, gym, 'staff.invite_revoke', { inviteId: first.inviteId }),
          'revoke',
        );
      },
    );
    await check(
      'invite and claim: a manager reads the command log but not the staff-administration commands in it',
      async () => {
        const rows = (as) =>
          h.call(`/rest/v1/gym_commands?gym_id=eq.${gym}&select=kind`, { token: as.token });
        const asOwner = await rows(owner);
        const asManager = await rows(manager);
        assert.ok(asOwner.ok && asManager.ok);
        assert.ok(asOwner.data.some((r) => r.kind.startsWith('staff.')));
        assert.ok(asManager.data.length > 0);
        assert.ok(
          asManager.data.every((r) => !r.kind.startsWith('staff.') && r.kind !== 'gym.update'),
          'no staff or settings command is visible to a manager',
        );
      },
    );
    await check(
      'invite and claim: a malformed email or a missing invitation ID is refused with 422',
      async () => {
        for (const body of [
          { inviteId: randomUUID(), email: 'not-an-email', role: 'manager' },
          { email: 'a@example.invalid', role: 'manager' },
        ]) {
          assert.equal((await adminCmd(h, owner, gym, 'staff.invite', body)).status, 422);
        }
      },
    );
    await check(
      'AC21 role part: a manager cannot change their own role, and neither can front desk or a linked member',
      async () => {
        const row = await roleOf(manager);
        for (const who of [manager, desk, member]) {
          const out = await adminCmd(h, who, gym, 'staff.change_role', {
            userId: manager.id,
            role: 'front_desk',
            expectedRevision: row.revision,
          });
          assert.equal(out.status, 403, `${brief(out)} ${message(out)}`);
          const self = await adminCmd(h, who, gym, 'staff.change_role', {
            userId: who.id,
            role: 'owner',
            expectedRevision: 1,
          });
          assert.equal(self.status, 403);
        }
        assert.equal((await roleOf(manager)).role, 'manager');
      },
    );
    await check(
      'AC21 role part: a demotion takes effect on the next request with the same token, and so does a promotion',
      async () => {
        assert.equal(
          gate(await refundStub(manager)),
          'passed',
          'a manager passes the finance-correction gate',
        );
        assert.equal(
          Object.keys(
            ok(await h.rpc('gym_dashboard_v1', { p_gym: gym }, manager.token), 'dashboard'),
          ).includes('collections'),
          true,
        );
        const row = await roleOf(manager);
        const demoted = ok(
          await adminCmd(h, owner, gym, 'staff.change_role', {
            userId: manager.id,
            role: 'front_desk',
            expectedRevision: row.revision,
          }),
          'demote',
        );
        assert.equal(demoted.role, 'front_desk');
        assert.equal(
          gate(await refundStub(manager)),
          'forbidden',
          'the same token is refused at once',
        );
        assert.equal(
          (
            await gymCmd(h, manager, gym, 'plan.save', {
              planId: randomUUID(),
              baseVersion: 0,
              code: 'X',
              name: 'X',
              durationValue: 1,
              durationUnit: 'days',
              feePaise: 1,
            })
          ).status,
          403,
        );
        assert.deepEqual(
          Object.keys(
            ok(await h.rpc('gym_dashboard_v1', { p_gym: gym }, manager.token), 'dashboard'),
          ).sort(),
          ['activeMembers', 'date', 'visitsToday'],
        );
        assert.equal(
          (
            await adminCmd(h, owner, gym, 'staff.change_role', {
              userId: manager.id,
              role: 'manager',
              expectedRevision: row.revision,
            })
          ).status,
          409,
          'a stale revision is refused',
        );
        ok(
          await adminCmd(h, owner, gym, 'staff.change_role', {
            userId: manager.id,
            role: 'manager',
            expectedRevision: demoted.revision,
          }),
          'promote',
        );
        assert.equal(
          gate(await refundStub(manager)),
          'passed',
          'the promotion applies to the same token at once',
        );
      },
    );
    await check(
      'AC21 role part: a revocation takes effect on the next request, in every read and command',
      async () => {
        const before = await h.call(`/rest/v1/gym_members?gym_id=eq.${gym}&select=id`, {
          token: desk.token,
        });
        assert.equal(before.data.length >= 1, true);
        const row = await roleOf(desk);
        ok(
          await adminCmd(h, owner, gym, 'staff.revoke', {
            userId: desk.id,
            expectedRevision: row.revision,
          }),
          'revoke',
        );
        assert.deepEqual(
          (await h.call(`/rest/v1/gym_members?gym_id=eq.${gym}&select=id`, { token: desk.token }))
            .data,
          [],
        );
        assert.deepEqual(
          (await h.call(`/rest/v1/gyms?id=eq.${gym}&select=id`, { token: desk.token })).data,
          [],
        );
        assert.equal(
          (
            await gymCmd(h, desk, gym, 'visit.record', {
              memberId: mid,
              visitId: randomUUID(),
              occurredAt: new Date().toISOString(),
            })
          ).status,
          404,
        );
        assert.equal(
          (await h.rpc('gym_account_v1', { p_gym: gym, p_member: mid }, desk.token)).status,
          404,
        );
        assert.equal((await h.rpc('gym_dashboard_v1', { p_gym: gym }, desk.token)).status, 404);
        assert.deepEqual(ok(await h.rpc('gym_workspaces_v1', {}, desk.token), 'workspaces'), []);
        assert.equal((await roleOf(desk)).status, 'revoked');
      },
    );
    await check(
      "AC21 role part: a revoked staff member's queued payment is refused, writes no payment and issues no receipt, and cannot replay its earlier outcome",
      async () => {
        const queued = {
          memberId: mid,
          expectedRevision: 0,
          paymentId: randomUUID(),
          amountPaise: 5000,
          method: 'cash',
          receivedAt: new Date().toISOString(),
          reference: '',
        };
        const counts = async () => [
          (await admin(`/rest/v1/gym_payments?gym_id=eq.${gym}&select=id`)).data.length,
          (await admin(`/rest/v1/gym_receipts?gym_id=eq.${gym}&select=id`)).data.length,
        ];
        const before = await counts();
        queued.expectedRevision = await revision(h, mid);
        const refused = await gymCmd(h, desk, gym, 'payment.record', queued);
        assert.equal(refused.status, 404, brief(refused));
        assert.deepEqual(await counts(), before);
        // The same operation sent by a staff member who held the role when it was first stored cannot be replayed once revoked.
        const reinvite = await invite(owner, desk, 'front_desk');
        ok(reinvite.out, 're-invite');
        ok(await claim(desk, reinvite.inviteId), 're-claim');
        const operation = randomUUID();
        const stored = await gymCmd(
          h,
          desk,
          gym,
          'payment.record',
          { ...queued, expectedRevision: await revision(h, mid), paymentId: randomUUID() },
          operation,
        );
        ok(stored, 'payment while staff');
        const row = await roleOf(desk);
        assert.equal(row.status, 'active');
        ok(
          await adminCmd(h, owner, gym, 'staff.revoke', {
            userId: desk.id,
            expectedRevision: row.revision,
          }),
          'revoke again',
        );
        const replay = await gymCmd(
          h,
          desk,
          gym,
          'payment.record',
          { ...queued, expectedRevision: await revision(h, mid), paymentId: randomUUID() },
          operation,
        );
        assert.equal(replay.status, 404, 'a revoked actor does not read a stored outcome');
      },
    );
    await check(
      'revoked staff can be invited again and reclaim their place with a higher revision',
      async () => {
        const before = (await roleOf(desk)).revision;
        const again = await invite(owner, desk, 'manager');
        ok(again.out, 'invite');
        ok(await claim(desk, again.inviteId), 'claim');
        const row = await roleOf(desk);
        assert.equal(row.role, 'manager');
        assert.equal(row.status, 'active');
        assert.ok(row.revision > before);
        assert.equal(gate(await refundStub(desk)), 'passed');
      },
    );
    await check(
      'a gym keeps its owner: the last owner cannot be demoted, revoked or removed by the API or by a direct write',
      async () => {
        const row = await roleOf(owner);
        for (const kind of ['staff.change_role', 'staff.revoke']) {
          const out = await adminCmd(h, owner, gym, kind, {
            userId: owner.id,
            role: 'manager',
            expectedRevision: row.revision,
          });
          assert.equal(out.status, 403, `${kind}: ${brief(out)}`);
        }
        const target = `/rest/v1/gym_roles?gym_id=eq.${gym}&user_id=eq.${owner.id}`;
        assert.equal(
          (await admin(target, { method: 'PATCH', body: { revoked_at: new Date().toISOString() } }))
            .status,
          409,
        );
        assert.equal(
          (await admin(target, { method: 'PATCH', body: { role: 'manager' } })).status,
          409,
        );
        assert.equal((await admin(target, { method: 'DELETE' })).ok, false);
        assert.equal(
          (
            await admin(`/rest/v1/gym_roles?gym_id=eq.${gym}&user_id=eq.${manager.id}`, {
              method: 'DELETE',
            })
          ).ok,
          false,
          'roles are revoked, never deleted',
        );
        assert.equal((await roleOf(owner)).role, 'owner');
        assert.equal(
          (await admin(target, { method: 'PATCH', body: { user_id: outsider.id } })).ok,
          false,
          'a role cannot move to another person',
        );
      },
    );
    await check(
      'ownership transfer: refused without a recent sign-in, to a non-staff target, to oneself, and by anyone but the owner',
      async () => {
        const db = localDatabase(projectOptions);
        const aged = db.psql([
          '-c',
          `update auth.sessions set created_at = now() - interval '2 hours' where user_id = '${owner.id}'`,
        ]);
        assert.equal(aged.status, 0, psqlFailure(aged));
        const old = await adminCmd(h, owner, gym, 'staff.transfer_owner', { toUserId: manager.id });
        assert.equal(old.status, 403, brief(old));
        assert.match(message(old), /Reauthentication required/);
        owner = { ...owner, token: await h.token(owner) };
        assert.equal(
          (await adminCmd(h, owner, gym, 'staff.transfer_owner', { toUserId: outsider.id })).status,
          404,
        );
        assert.equal(
          (await adminCmd(h, owner, gym, 'staff.transfer_owner', { toUserId: owner.id })).status,
          403,
        );
        assert.equal(
          (await adminCmd(h, manager, gym, 'staff.transfer_owner', { toUserId: manager.id }))
            .status,
          403,
        );
        assert.equal((await roleOf(owner)).role, 'owner');
      },
    );
    await check(
      'ownership transfer: a fresh sign-in moves ownership atomically, and the old owner loses owner powers at once',
      async () => {
        const out = ok(
          await adminCmd(h, owner, gym, 'staff.transfer_owner', { toUserId: manager.id }),
          'transfer',
        );
        assert.deepEqual(
          [out.ownerId, out.previousOwnerId, out.previousOwnerRole],
          [manager.id, owner.id, 'manager'],
        );
        const staff = (await staffList(manager)).staff.filter((s) => s.status === 'active');
        assert.deepEqual(
          staff.filter((s) => s.role === 'owner').map((s) => s.userId),
          [manager.id],
          'the new owner reads the staff list and is the only owner',
        );
        assert.equal(
          (
            await adminCmd(h, owner, gym, 'staff.invite', {
              inviteId: randomUUID(),
              email: 'late@example.invalid',
              role: 'manager',
            })
          ).status,
          403,
        );
        assert.equal((await h.rpc('gym_staff_list_v1', { p_gym: gym }, owner.token)).status, 403);
        assert.equal(
          gate(await refundStub(owner)),
          'passed',
          'the former owner is a manager and keeps finance corrections',
        );
        const swap = [owner, manager];
        [owner, manager] = [swap[1], swap[0]];
      },
    );
    await check(
      "a revoked session reads none of the member's own gym rows, even before its access token expires",
      async () => {
        const second = { ...member, token: await h.token(member) };
        const rows = async (token) =>
          Promise.all(
            [
              `gyms?id=eq.${gym}`,
              `gym_members?gym_id=eq.${gym}`,
              `gym_plans?gym_id=eq.${gym}`,
              `gym_memberships?gym_id=eq.${gym}`,
            ].map(async (path) => (await h.call(`/rest/v1/${path}&select=*`, { token })).data),
          );
        const live = await rows(second.token);
        // H1 (003 section 6): a linked member no longer reads the register row at all; the card route replaces it.
        assert.deepEqual(live[1], [], 'H1: the register is staff-only');
        // G18.api attempt 2: the ledger tables are closed to a member's direct read as well (staff-typed
        // text lives in them); the member's own ledger comes only through the card route.
        assert.deepEqual(live[3], [], 'H1: the member ledger is staff-only by direct read');
        assert.ok(
          [live[0], live[2]].every((list) => Array.isArray(list) && list.length >= 1),
          'control: the live session reads its gym and plans',
        );
        const card = await h.rpc('my_gym_card_v1', { p_gym: gym }, second.token);
        assert.ok(card.ok, `control: the live session reads its own card: ${card.status}`);
        assert.ok(
          Array.isArray(card.data?.memberships) && card.data.memberships.length >= 1,
          'control: the card carries the member ledger the direct read no longer gives',
        );
        const out = await h.call('/auth/v1/logout?scope=global', {
          method: 'POST',
          token: second.token,
        });
        assert.ok(out.status === 204 || out.ok, brief(out));
        for (const list of await rows(second.token)) assert.deepEqual(list, []);
        assert.equal((await h.rpc('gym_workspaces_v1', {}, second.token)).ok, false);
        assert.equal((await h.rpc('my_gym_card_v1', { p_gym: gym }, second.token)).ok, false);
        member = { ...member, token: await h.token(member) };
      },
    );
    await check("a revoked session reads not even a staff member's own role row", async () => {
      const second = await h.token(manager);
      const own = () =>
        h.call(`/rest/v1/gym_roles?gym_id=eq.${gym}&user_id=eq.${manager.id}&select=role`, {
          token: second,
        });
      assert.equal((await own()).data.length, 1, 'control: the live session reads its own role');
      await h.call('/auth/v1/logout?scope=global', { method: 'POST', token: second });
      assert.deepEqual((await own()).data, []);
      manager = { ...manager, token: await h.token(manager) };
    });
    await check(
      'staff list: the owner sees names, roles, statuses and open invitations, and nothing else',
      async () => {
        const pending = await invite(owner, spare, 'front_desk');
        ok(pending.out, 'invite');
        const list = await staffList(owner);
        assert.ok(
          list.staff.every(
            (s) =>
              typeof s.displayName === 'string' &&
              ['owner', 'manager', 'front_desk'].includes(s.role) &&
              ['active', 'revoked'].includes(s.status),
          ),
        );
        assert.deepEqual(
          list.invites.map((i) => i.id),
          [pending.inviteId],
        );
        assert.deepEqual(Object.keys(list.invites[0]).sort(), ['email', 'expiresAt', 'id', 'role']);
        ok(
          await adminCmd(h, owner, gym, 'staff.invite_revoke', { inviteId: pending.inviteId }),
          'revoke',
        );
      },
    );
    await check(
      'gym settings: only the owner updates them, with a base revision, a valid timezone and valid opening days',
      async () => {
        const current = (await admin(`/rest/v1/gyms?id=eq.${gym}&select=revision,name`)).data[0];
        const updated = ok(
          await adminCmd(h, owner, gym, 'gym.update', {
            expectedRevision: current.revision,
            name: 'Renamed fixture gym',
            openingDays: [1, 2, 3, 3],
            timezone: 'Asia/Kolkata',
            coverageMode: 'complete',
          }),
          'gym.update',
        );
        assert.equal(updated.revision, current.revision + 1);
        const row = (
          await admin(`/rest/v1/gyms?id=eq.${gym}&select=name,opening_days,coverage_mode`)
        ).data[0];
        assert.deepEqual(row, {
          name: 'Renamed fixture gym',
          opening_days: [1, 2, 3],
          coverage_mode: 'complete',
        });
        assert.equal(
          (
            await adminCmd(h, owner, gym, 'gym.update', {
              expectedRevision: current.revision,
              name: 'Stale',
            })
          ).status,
          409,
        );
        for (const body of [
          { timezone: 'Mars/Olympus' },
          { openingDays: [7] },
          { openingDays: 'monday' },
          { name: '   ' },
          { coverageMode: 'all' },
        ]) {
          assert.equal(
            (
              await adminCmd(h, owner, gym, 'gym.update', {
                expectedRevision: updated.revision,
                ...body,
              })
            ).status,
            422,
            JSON.stringify(body),
          );
        }
        assert.equal(
          (
            await adminCmd(h, manager, gym, 'gym.update', {
              expectedRevision: updated.revision,
              name: 'Hijack',
            })
          ).status,
          403,
        );
      },
    );
    await check(
      'audit: role, invitation and settings changes are recorded with the actor and no email address, readable by the owner only',
      async () => {
        const rows = (
          await h.call(
            `/rest/v1/gym_audit?gym_id=eq.${gym}&select=kind,actor_id,detail&order=created_at`,
            { token: owner.token },
          )
        ).data;
        const kinds = new Set(rows.map((row) => row.kind));
        for (const kind of [
          'staff.invite',
          'staff.claim',
          'staff.change_role',
          'staff.revoke',
          'staff.transfer_owner',
          'gym.update',
          'staff.invite_revoke',
        ])
          assert.ok(kinds.has(kind), `no audit row for ${kind}`);
        assert.ok(rows.every((row) => typeof row.actor_id === 'string'));
        assert.doesNotMatch(
          JSON.stringify(rows),
          /@/,
          'audit detail is minimised: no email address',
        );
        const demotion = rows.find((row) => row.kind === 'staff.change_role');
        assert.deepEqual([demotion.detail.from, demotion.detail.role], ['manager', 'front_desk']);
        for (const who of [manager, member])
          assert.deepEqual(
            (await h.call(`/rest/v1/gym_audit?gym_id=eq.${gym}`, { token: who.token })).data,
            [],
          );
      },
    );
    await check(
      'audit: rows are append-only, and leave only once the gym has been closed for a year',
      async () => {
        const path = `/rest/v1/gym_audit?gym_id=eq.${gym}`;
        const before = (await admin(`${path}&select=id`)).data.length;
        assert.equal(
          (await admin(path, { method: 'PATCH', body: { kind: 'forged' } })).ok,
          false,
          'no update, even by the service role',
        );
        assert.equal(
          (await admin(path, { method: 'DELETE' })).ok,
          false,
          'no delete while the gym is open',
        );
        assert.equal((await admin(`${path}&select=id`)).data.length, before);
        const db = localDatabase(projectOptions);
        const truncate = db.psql(['-c', 'begin; truncate public.gym_audit; rollback;']);
        assert.notEqual(truncate.status, 0, 'truncate is refused');
        assert.match(
          truncate.stderr,
          /append-only/,
          'the audit guard is what refuses the truncate',
        );
        const gymC = await createGym(h, owner, gyms);
        const rowId = (await admin(`/rest/v1/gym_audit?gym_id=eq.${gymC}&select=id`)).data[0].id;
        const closeAt = (months) =>
          admin(`/rest/v1/gyms?id=eq.${gymC}`, {
            method: 'PATCH',
            body: { closed_at: new Date(Date.now() - months * 30.5 * 86_400_000).toISOString() },
          });
        await closeAt(6);
        assert.equal(
          (await admin(`/rest/v1/gym_audit?id=eq.${rowId}`, { method: 'DELETE' })).ok,
          false,
          'half a year is not enough',
        );
        await closeAt(13);
        assert.equal(
          (await admin(`/rest/v1/gym_audit?id=eq.${rowId}`, { method: 'DELETE' })).ok,
          true,
          'thirteen months is',
        );
      },
    );
    await check(
      'workspaces: each person sees only the gyms they hold a live role or link in, with the role, and a closed gym is gone',
      async () => {
        const lists = Object.fromEntries(
          await Promise.all(
            [
              ['owner', owner],
              ['manager', manager],
              ['member', member],
            ].map(async ([role, who]) => [
              role,
              ok(await h.rpc('gym_workspaces_v1', {}, who.token), 'workspaces'),
            ]),
          ),
        );
        assert.deepEqual(
          lists.member.map((w) => [w.gymId, w.role, w.linkedMemberId]),
          [[gym, null, mid]],
        );
        assert.deepEqual(
          lists.owner.filter((w) => w.gymId === gym).map((w) => w.role),
          ['owner'],
        );
        assert.deepEqual(
          lists.manager.filter((w) => w.gymId === gym).map((w) => w.role),
          ['manager'],
          'the former owner is a manager now',
        );
        assert.ok(lists.owner.every((w) => gyms.includes(w.gymId)));
        assert.deepEqual((await h.rpc('gym_workspaces_v1', {}, outsider.token)).data, []);
        assert.ok(!lists.owner.some((w) => w.gymId === gyms[1]), 'a closed gym is not a workspace');
      },
    );
    assert.ok(grantRole && today);
  } finally {
    const problems = await purgeGyms(h, gyms, options);
    if (problems.length) throw new Error(`Fixture cleanup needs attention: ${problems.join('; ')}`);
  }
}

export const main = (options) => runSuite('gym roles', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
