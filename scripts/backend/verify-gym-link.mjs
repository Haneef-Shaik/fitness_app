import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { invokedDirectly } from './local-stack.mjs';
import { brief, runSuite } from './identity-harness.mjs';
import {
  activeAccount,
  createGym,
  grantRole,
  gymCmd,
  noticeVersions,
  ok,
  purgeGyms,
  revision,
  seedLedger,
  today,
} from './gym-fixtures.mjs';
import { nextPhone } from './g17-fixtures.mjs';
import {
  adminPhoneAccount,
  adminRpc,
  capturedCode,
  claim,
  inviteCmd,
  invitePreview,
  minorAccount,
  otpAccount,
  replayNumbers,
  sendInvite,
  sqlOn,
} from './g18-fixtures.mjs';

// G18.api: adult gym linking (PRD 14.1, 16.1, 22; AC07, AC23) and H1 (a linked member never reads the staff-only notes, tags or external ID of
// their own register row). Every account, gym and message is synthetic. Phone accounts are verified by the replay's real sign-in code flow
// (the fixed test code in the replay's own config.toml) or made through the admin API; the code is never printed.

export async function suite({ h, check, options }) {
  const notices = await noticeVersions(h);
  const gyms = [];
  const sql = sqlOn(options);
  const { numbers, code: fixedCode } = replayNumbers(options.projectDir);
  const pool = [...numbers];
  const nextNumber = () => {
    const n = pool.shift();
    assert.ok(n, 'the replay ran out of test numbers');
    return n;
  };
  const run = randomUUID().slice(0, 8);
  try {
    const make = (label) => activeAccount(h, label, notices);
    const [owner, manager, desk, stranger, otherOwner] = await Promise.all(
      ['owner', 'manager', 'desk', 'stranger', 'other-owner'].map(make),
    );
    const gym = await createGym(h, owner, gyms);
    await grantRole(h, gym, manager, 'manager');
    await grantRole(h, gym, desk, 'front_desk');
    const gymB = await createGym(h, otherOwner, gyms);

    const addMember = async (
      phone,
      { name = 'Link fixture member', gymId = gym, by = owner } = {},
    ) => {
      const memberId = randomUUID();
      ok(
        await gymCmd(h, by, gymId, 'member.save', {
          memberId,
          name,
          ...(phone ? { phone } : {}),
          ageStatus: 'adult',
          joinedOn: today(-30),
          noticeVersion: 'dev',
        }),
        'member.save',
      );
      return memberId;
    };
    const memberRow = async (id) =>
      (await h.call(`/rest/v1/gym_members?id=eq.${id}&select=*`, { admin: true })).data[0];
    const inviteRow = (inviteId) =>
      sql(
        `select status||'|'||coalesce(claimed_by::text,'') from private.gym_invites where id='${inviteId}'`,
      );
    const eventCount = (kind, inviteId) =>
      Number(
        sql(
          `select count(*) from private.gym_link_events where kind='${kind}' and invite_id='${inviteId}'`,
        ),
      );
    const dispatch = (scenario = 'accept') =>
      adminRpc(h, 'message_dispatch_test_v1', {
        p_worker: 'g18-suite',
        p_limit: 50,
        p_scenario: scenario,
      });

    // ---------------------------------------------------------------- staff side: preview, send, revoke, list
    const phoneA = nextPhone();
    const mA = await addMember(phoneA);
    let sentA;
    await check(
      'invite preview: staff see the message, the purpose and a masked number, never the code or the full number',
      async () => {
        const out = ok(await invitePreview(h, owner, gym, mA), 'preview');
        assert.equal(out.eligible, true);
        assert.deepEqual(out.blockers, []);
        assert.equal(out.message.purpose, 'invite');
        assert.equal(out.message.authorizationBasis, 'utility_enrollment_notice');
        assert.match(out.message.text, /Disposable tenancy fixture/);
        assert.match(out.message.text, /XXXX-XXXX-XXXX/);
        assert.equal(
          JSON.stringify(out).includes(phoneA),
          false,
          'the full number is in the preview',
        );
        assert.match(out.recipient, /^\+91\*{6}\d{4}$/);
        assert.ok(out.previewHash && out.expectedRevision >= 1);
      },
    );
    await check(
      'invite roles: owner, manager and front desk may invite; a linked member, a stranger and another gym answer no',
      async () => {
        for (const [who, user] of [
          ['owner', owner],
          ['manager', manager],
          ['desk', desk],
        ]) {
          assert.equal((await invitePreview(h, user, gym, mA)).ok, true, who);
        }
        assert.equal(
          (await invitePreview(h, stranger, gym, mA)).status,
          404,
          'a stranger learns nothing',
        );
        assert.equal(
          (await invitePreview(h, otherOwner, gym, mA)).status,
          404,
          'another gym learns nothing',
        );
        const linkedUser = await adminPhoneAccount(h, notices);
        const mLinked = await addMember(linkedUser.phone);
        ok(
          await h.call(`/rest/v1/gym_members?id=eq.${mLinked}`, {
            method: 'PATCH',
            admin: true,
            body: { linked_user_id: linkedUser.id },
          }),
          'link',
        );
        assert.equal(
          (await invitePreview(h, linkedUser, gym, mLinked)).status,
          403,
          'a linked member is not staff',
        );
        const asLinked = await inviteCmd(h, linkedUser, gym, 'invite.send', {
          memberId: mLinked,
          inviteId: randomUUID(),
          expectedRevision: 1,
          previewHash: 'x',
          noticeVersion: 'dev',
        });
        assert.equal(asLinked.status, 403);
      },
    );
    await check(
      'invite.send: one live invite, queued, no token or number in the result; a replay answers the same and creates nothing new',
      async () => {
        const preview = ok(await invitePreview(h, owner, gym, mA), 'preview');
        const id = randomUUID();
        const command = {
          memberId: mA,
          inviteId: randomUUID(),
          expectedRevision: preview.expectedRevision,
          previewHash: preview.previewHash,
          noticeVersion: 'dev',
        };
        const first = await inviteCmd(h, owner, gym, 'invite.send', command, id);
        const out = ok(first, 'invite.send');
        assert.equal(out.status, 'queued');
        assert.deepEqual(Object.keys(out).sort(), [
          'expiresAt',
          'inviteId',
          'memberId',
          'messageId',
          'status',
        ]);
        assert.ok(
          Date.parse(out.expiresAt) > Date.now() + 6.9 * 86_400_000 &&
            Date.parse(out.expiresAt) < Date.now() + 7.1 * 86_400_000,
          'seven days',
        );
        const again = ok(await inviteCmd(h, owner, gym, 'invite.send', command, id), 'replay');
        assert.deepEqual(again, out);
        assert.equal(sql(`select count(*) from private.gym_invites where member_id='${mA}'`), '1');
        assert.equal(
          sql(
            `select count(*) from private.message_dispatches where member_id='${mA}' and purpose='invite'`,
          ),
          '1',
        );
        const reused = await inviteCmd(
          h,
          owner,
          gym,
          'invite.send',
          { ...command, noticeVersion: 'other' },
          id,
        );
        assert.notEqual(reused.ok, true, 'the same command ID with other input is refused');
        sentA = out;
      },
    );
    await check(
      'invite.send guards: stale preview and revision 409, no phone 422, archived 409, another gym 404, health words refused',
      async () => {
        const mNew = await addMember(nextPhone());
        const p = ok(await invitePreview(h, owner, gym, mNew), 'preview');
        const base = {
          memberId: mNew,
          expectedRevision: p.expectedRevision,
          previewHash: p.previewHash,
          noticeVersion: 'dev',
        };
        const stalePreview = await inviteCmd(h, owner, gym, 'invite.send', {
          ...base,
          inviteId: randomUUID(),
          previewHash: 'stale',
        });
        assert.equal(stalePreview.status, 409);
        assert.equal(stalePreview.data.hint, 'preview_changed');
        const staleRev = await inviteCmd(h, owner, gym, 'invite.send', {
          ...base,
          inviteId: randomUUID(),
          expectedRevision: p.expectedRevision + 5,
        });
        assert.equal(staleRev.status, 409);
        assert.equal(staleRev.data.hint, 'register_changed');
        const noNotice = await inviteCmd(h, owner, gym, 'invite.send', {
          ...base,
          inviteId: randomUUID(),
          noticeVersion: '',
        });
        assert.equal(noNotice.status, 422);
        const health = await inviteCmd(h, owner, gym, 'invite.send', {
          ...base,
          inviteId: randomUUID(),
          trainerAssignment: true,
        });
        assert.equal(health.status, 403, 'a retired or health-shaped flag is refused');
        const mNone = await addMember(null);
        const pn = ok(await invitePreview(h, owner, gym, mNone), 'preview without phone');
        assert.equal(pn.eligible, false);
        assert.deepEqual(pn.blockers, ['no_phone']);
        const noPhone = await inviteCmd(h, owner, gym, 'invite.send', {
          memberId: mNone,
          inviteId: randomUUID(),
          expectedRevision: pn.expectedRevision,
          previewHash: pn.previewHash,
          noticeVersion: 'dev',
        });
        assert.equal(noPhone.status, 422);
        assert.equal(noPhone.data.hint, 'no_phone');
        const mFor = await addMember(nextPhone(), { gymId: gymB, by: otherOwner });
        const foreign = await inviteCmd(h, owner, gym, 'invite.send', {
          memberId: mFor,
          inviteId: randomUUID(),
          expectedRevision: 1,
          previewHash: 'x',
          noticeVersion: 'dev',
        });
        assert.equal(foreign.status, 404, "another gym's register row answers 404");
        ok(
          await gymCmd(h, owner, gym, 'member.archive', {
            memberId: mNew,
            expectedRevision: await revision(h, mNew),
            archived: true,
          }),
          'archive',
        );
        const archived = await inviteCmd(h, owner, gym, 'invite.send', {
          memberId: mNew,
          inviteId: randomUUID(),
          expectedRevision: await revision(h, mNew),
          previewHash: ok(await invitePreview(h, owner, gym, mNew), 'p').previewHash,
          noticeVersion: 'dev',
        });
        assert.equal(archived.status, 409);
        assert.equal(archived.data.hint, 'member_archived');
      },
    );
    await check(
      'resend: inside 24 hours a second invite is refused; after that it revokes the first token and the first code stops working',
      async () => {
        const phone = nextPhone();
        const acct = await adminPhoneAccount(h, notices, { phone });
        const m = await addMember(phone);
        const first = await sendInvite(h, sql, owner, gym, m);
        assert.ok(first.code, 'the first code was captured');
        const p2 = ok(await invitePreview(h, owner, gym, m), 'preview');
        assert.equal(p2.eligible, false);
        assert.ok(p2.blockers.includes('resend_cooldown'));
        const early = await inviteCmd(h, owner, gym, 'invite.send', {
          memberId: m,
          inviteId: randomUUID(),
          expectedRevision: p2.expectedRevision,
          previewHash: p2.previewHash,
          noticeVersion: 'dev',
        });
        assert.equal(early.status, 409);
        assert.equal(early.data.hint, 'resend_cooldown');
        sql(
          `update private.gym_invites set created_at=now()-interval '25 hours' where id='${first.inviteId}'`,
        );
        const second = await sendInvite(h, sql, owner, gym, m);
        assert.match(inviteRow(first.inviteId), /^revoked\|/);
        assert.match(inviteRow(second.inviteId), /^(queued|sent|delivered)\|/);
        assert.equal(
          sql(
            `select count(*) from private.gym_invites where member_id='${m}' and status in ('queued','sent','delivered','failed')`,
          ),
          '1',
        );
        const stale = ok(await claim(h, acct, first.code), 'claim with the revoked code');
        assert.deepEqual(stale, { status: 'rejected', reason: 'invalid' });
        const good = ok(await claim(h, acct, second.code), 'claim with the new code');
        assert.equal(good.status, 'linked');
      },
    );
    await check(
      "invite.revoke: revokes a live invite, replays, refuses a claimed one with 409, and another gym's invite is 404",
      async () => {
        const phone = nextPhone();
        const acct = await adminPhoneAccount(h, notices, { phone });
        const m = await addMember(phone);
        const live = await sendInvite(h, sql, owner, gym, m);
        const id = randomUUID();
        const out = ok(
          await inviteCmd(h, desk, gym, 'invite.revoke', { inviteId: live.inviteId }, id),
          'revoke',
        );
        assert.deepEqual(out, { inviteId: live.inviteId, status: 'revoked' });
        assert.deepEqual(
          ok(
            await inviteCmd(h, desk, gym, 'invite.revoke', { inviteId: live.inviteId }, id),
            'replay',
          ),
          out,
        );
        assert.deepEqual(ok(await claim(h, acct, live.code), 'claim'), {
          status: 'rejected',
          reason: 'invalid',
        });
        assert.equal(
          (await inviteCmd(h, otherOwner, gymB, 'invite.revoke', { inviteId: live.inviteId }))
            .status,
          404,
        );
        const m2 = await addMember(null);
        sql(`update public.gym_members set phone='${phone}' where id='${m2}'`);
        const second = await sendInvite(h, sql, owner, gym, m2);
        ok(await claim(h, acct, second.code), 'claim');
        const claimed = await inviteCmd(h, owner, gym, 'invite.revoke', {
          inviteId: second.inviteId,
        });
        assert.equal(claimed.status, 409);
        assert.equal(claimed.data.hint, 'already_claimed');
      },
    );
    await check(
      'invite list: statuses and delivery for staff only, with no token, number, text or claimant',
      async () => {
        const list = ok(await h.rpc('gym_invites_v1', { p_gym: gym }, owner.token), 'list');
        assert.ok(list.length >= 3);
        const text = JSON.stringify(list);
        assert.equal(
          /token|recipient|claimed_by|claimedBy|"body"|"text"|\+91/i.test(text),
          false,
          'a secret or a person is in the list',
        );
        for (const row of list)
          assert.ok(
            ['queued', 'sent', 'delivered', 'failed', 'expired', 'revoked', 'claimed'].includes(
              row.status,
            ),
            row.status,
          );
        assert.equal((await h.rpc('gym_invites_v1', { p_gym: gym }, stranger.token)).status, 404);
        assert.equal(
          (
            await h.rpc(
              'gym_invites_v1',
              { p_gym: gym },
              (await adminPhoneAccount(h, notices)).token,
            )
          ).status,
          404,
        );
        assert.ok(
          list.some((row) => row.message && row.message.status === 'sent'),
          'a sent message shows its state',
        );
      },
    );
    await check(
      'a code or token is stored only as a hash: no table, command log, audit row or message body keeps it',
      async () => {
        const code = (await sendInvite(h, sql, owner, gym, await addMember(nextPhone()))).code;
        const plain = code.replaceAll('-', '');
        const probes = [
          `select count(*) from private.gym_invites where token_hash like '%${plain}%' or basis::text like '%${plain}%'`,
          `select count(*) from public.gym_commands where result::text like '%${plain}%'`,
          `select count(*) from public.gym_audit where detail::text like '%${plain}%'`,
          `select count(*) from private.message_dispatches where body like '%${code}%' or body like '%${plain}%'`,
          `select count(*) from private.gym_link_events where reason like '%${plain.toLowerCase()}%'`,
        ];
        for (const probe of probes) assert.equal(sql(probe), '0', probe);
        assert.equal(
          sql(`select count(*) from private.test_provider_messages where body like '%${code}%'`),
          '1',
          "only the provider's capture holds the code",
        );
      },
    );

    // ---------------------------------------------------------------- claims: AC07 and AC23
    const linkedCard = {};
    await check(
      'AC07: an adult verifies the addressed phone by the fixed test code, claims the invite and reaches the right gym card',
      async () => {
        const number = nextNumber();
        const acct = await otpAccount(h, number, fixedCode, notices, {
          name: `SENTINEL-NAME-${run}`,
        });
        const m = await addMember(acct.phone);
        const other = await addMember(nextPhone(), { name: 'A different register row' });
        const sent = await sendInvite(h, sql, owner, gym, m);
        const looked = ok(
          await h.rpc('gym_invite_lookup_v1', { p_token: sent.code }, acct.token),
          'lookup',
        );
        assert.deepEqual(Object.keys(looked).sort(), ['expiresAt', 'gymName', 'status']);
        assert.equal(looked.gymName, 'Disposable tenancy fixture');
        const out = ok(await claim(h, acct, sent.code.toLowerCase().replaceAll('-', ' ')), 'claim');
        assert.equal(out.status, 'linked');
        assert.equal(out.memberId, m);
        assert.equal(out.gymId, gym);
        const row = await memberRow(m);
        assert.equal(row.linked_user_id, acct.id);
        assert.equal((await memberRow(other)).linked_user_id, null, 'no other row is linked');
        assert.match(inviteRow(sent.inviteId), /^claimed\|/);
        assert.equal(
          sql(
            `select actor_id from public.gym_audit where operation_id='${sent.inviteId}' and kind='invite.claimed'`,
          ),
          '00000000-0000-4000-8000-00000000a001',
          "the owner's audit shows that a link happened, not which account made it",
        );
        const card = ok(await h.rpc('my_gym_card_v1', { p_gym: gym }, acct.token), 'card');
        assert.equal(card.member.id, m);
        assert.equal(card.gym.name, 'Disposable tenancy fixture');
        assert.equal(card.permissions.utilityMessages, true);
        assert.equal(card.permissions.noticeVersion, 'dev');
        const workspaces = ok(await h.rpc('gym_workspaces_v1', {}, acct.token), 'workspaces');
        assert.equal(workspaces.find((w) => w.gymId === gym)?.linkedMemberId, m);
        Object.assign(linkedCard, { acct, m, sent });
      },
    );
    await check(
      'AC23: the same account sending the same code again opens the same card and writes nothing new',
      async () => {
        const { acct, m, sent } = linkedCard;
        const before = await memberRow(m);
        const again = ok(await claim(h, acct, sent.code), 'replay');
        assert.deepEqual(again, {
          status: 'already_linked',
          gymId: gym,
          memberId: m,
          gymName: 'Disposable tenancy fixture',
        });
        const after = await memberRow(m);
        assert.equal(after.revision, before.revision);
        assert.equal(eventCount('invite_claimed', sent.inviteId), 1);
      },
    );
    await check(
      'AC23: another account holding the used code is told to contact the gym, and nothing about the record is disclosed or changed',
      async () => {
        const { acct, m, sent } = linkedCard;
        const intruder = await adminPhoneAccount(h, notices);
        const out = ok(await claim(h, intruder, sent.code), 'claim');
        assert.deepEqual(out, { status: 'rejected', reason: 'contact_gym' });
        assert.equal((await memberRow(m)).linked_user_id, acct.id);
        const lookedUp = ok(
          await h.rpc('gym_invite_lookup_v1', { p_token: sent.code }, intruder.token),
          'lookup',
        );
        assert.deepEqual(lookedUp, { status: 'invalid' });
      },
    );
    await check(
      'invite.send: a linked member is refused with already_linked even with a fresh preview, and a linked member cannot list invitations',
      async () => {
        const { acct, m } = linkedCard;
        const fresh = ok(await invitePreview(h, owner, gym, m), 'preview');
        assert.ok(fresh.blockers.includes('already_linked'));
        const out = await inviteCmd(h, owner, gym, 'invite.send', {
          memberId: m,
          inviteId: randomUUID(),
          expectedRevision: fresh.expectedRevision,
          previewHash: fresh.previewHash,
          noticeVersion: 'dev',
        });
        assert.equal(out.status, 409, brief(out));
        assert.equal(out.data.hint, 'already_linked');
        assert.equal((await h.rpc('gym_invites_v1', { p_gym: gym }, acct.token)).status, 403);
        assert.equal((await h.rpc('gym_invites_v1', { p_gym: gym }, desk.token)).ok, true);
      },
    );
    await check(
      'AC07: a wrong phone cannot claim; the refusal names no gym, number or member, the row stays unlinked and staff see a phone problem',
      async () => {
        const acct = await adminPhoneAccount(h, notices);
        const m = await addMember(nextPhone());
        const sent = await sendInvite(h, sql, owner, gym, m);
        const out = ok(await claim(h, acct, sent.code), 'claim');
        assert.deepEqual(out, { status: 'rejected', reason: 'phone_mismatch' });
        assert.equal((await memberRow(m)).linked_user_id, null);
        assert.match(inviteRow(sent.inviteId), /^(sent|queued|delivered)\|/);
        const list = ok(
          await h.rpc('gym_invites_v1', { p_gym: gym, p_member: m }, owner.token),
          'list',
        );
        assert.equal(list[0].phoneMismatch, true);
        assert.equal(
          JSON.stringify(list).includes(acct.id),
          false,
          'the claimant is not named to staff',
        );
      },
    );
    await check(
      'AC07: an account whose phone is unverified (or that has none) cannot claim',
      async () => {
        const phone = nextPhone();
        const m = await addMember(phone);
        const sent = await sendInvite(h, sql, owner, gym, m);
        const noPhone = await activeAccount(h, 'emailonly', notices);
        assert.deepEqual(ok(await claim(h, noPhone, sent.code), 'claim'), {
          status: 'rejected',
          reason: 'phone_unverified',
        });
        // Phone set but never confirmed: made through the admin API, then marked unconfirmed in the database after sign-in.
        const unconfirmed = await activeAccount(h, 'phoneunconfirmed', notices);
        sql(
          `update auth.users set phone='${phone.slice(1)}',phone_confirmed_at=null where id='${unconfirmed.id}'`,
        );
        assert.deepEqual(ok(await claim(h, unconfirmed, sent.code), 'claim'), {
          status: 'rejected',
          reason: 'phone_unverified',
        });
        assert.equal((await memberRow(m)).linked_user_id, null);
      },
    );
    await check(
      'AC07: a non-adult cannot link: a minor profile is refused even with the right verified phone, and so is an account that never onboarded',
      async () => {
        const phone = nextPhone();
        const m = await addMember(phone);
        const sent = await sendInvite(h, sql, owner, gym, m);
        const minor = await minorAccount(h, sql, notices, phone);
        assert.deepEqual(ok(await claim(h, minor, sent.code), 'claim'), {
          status: 'rejected',
          reason: 'not_adult',
        });
        const notOnboarded = await adminPhoneAccount(h, notices, {
          phone: nextPhone(),
          onboard: false,
        });
        const refused = await claim(h, notOnboarded, sent.code);
        assert.equal(refused.status, 403, brief(refused));
        assert.equal((await memberRow(m)).linked_user_id, null);
        const eighteenToday = await adminPhoneAccount(h, notices, {
          phone: nextPhone(),
          onboard: false,
        });
        sql(
          `insert into public.profiles(id,display_name,date_of_birth,terms_version,privacy_version,onboarding_complete) values('${eighteenToday.id}','Age fixture','${new Date(Date.now() - 18 * 365.2425 * 86_400_000 + 3 * 86_400_000).toISOString().slice(0, 10)}','${notices.terms}','${notices.privacy}',true)`,
        );
        assert.deepEqual(
          ok(await claim(h, eighteenToday, sent.code), 'claim'),
          { status: 'rejected', reason: 'not_adult' },
          'three days short of 18 is refused',
        );
      },
    );
    await check(
      'AC23: an expired token is refused and marked expired; the owner can issue a replacement that works, the old one stays dead',
      async () => {
        const phone = nextPhone();
        const acct = await adminPhoneAccount(h, notices, { phone });
        const m = await addMember(phone);
        const first = await sendInvite(h, sql, owner, gym, m);
        sql(
          `update private.gym_invites set expires_at=now()-interval '1 minute',created_at=now()-interval '8 days' where id='${first.inviteId}'`,
        );
        assert.deepEqual(
          ok(await h.rpc('gym_invite_lookup_v1', { p_token: first.code }, acct.token), 'lookup'),
          { status: 'expired' },
        );
        assert.deepEqual(ok(await claim(h, acct, first.code), 'claim'), {
          status: 'rejected',
          reason: 'expired',
        });
        assert.match(inviteRow(first.inviteId), /^expired\|/);
        const second = await sendInvite(h, sql, owner, gym, m);
        assert.deepEqual(ok(await claim(h, acct, first.code), 'old'), {
          status: 'rejected',
          reason: 'invalid',
        });
        assert.equal(ok(await claim(h, acct, second.code), 'new').status, 'linked');
      },
    );
    await check(
      'AC23: a token is single use and bound to its own register row: it links that row and no other, in any gym',
      async () => {
        const phone = nextPhone();
        const acct = await adminPhoneAccount(h, notices, { phone });
        const m = await addMember(phone);
        const decoy = await addMember(nextPhone());
        const mB = await addMember(phone, { gymId: gymB, by: otherOwner });
        const sent = await sendInvite(h, sql, owner, gym, m);
        assert.equal(ok(await claim(h, acct, sent.code), 'claim').status, 'linked');
        assert.equal((await memberRow(decoy)).linked_user_id, null);
        assert.equal(
          (await memberRow(mB)).linked_user_id,
          null,
          "another gym's row with the same phone is untouched",
        );
        assert.equal(
          sql(`select count(*) from public.gym_members where linked_user_id='${acct.id}'`),
          '1',
        );
      },
    );
    await check(
      'AC23: a duplicate identity is refused: an account already linked in a gym cannot claim a second register row there',
      async () => {
        const phone = nextPhone();
        const acct = await adminPhoneAccount(h, notices, { phone });
        const m1 = await addMember(phone);
        const first = await sendInvite(h, sql, owner, gym, m1);
        assert.equal(ok(await claim(h, acct, first.code), 'claim').status, 'linked');
        const m2 = randomUUID();
        sql(
          `with g as (update public.gyms set member_sequence=member_sequence+1 where id='${gym}' returning member_sequence) insert into public.gym_members(id,gym_id,number,name,phone,age_status,joined_on,notice_version) select '${m2}','${gym}',g.member_sequence,'Duplicate register row','${phone}','adult',current_date,'dev' from g`,
        );
        const second = await sendInvite(h, sql, owner, gym, m2);
        assert.deepEqual(ok(await claim(h, acct, second.code), 'claim'), {
          status: 'rejected',
          reason: 'duplicate_identity',
        });
        assert.equal((await memberRow(m2)).linked_user_id, null);
        assert.equal((await memberRow(m1)).linked_user_id, acct.id);
      },
    );
    await check(
      'AC23: a row that became linked to another account after the invite cannot be claimed (no identity merge, no disclosure)',
      async () => {
        const phone = nextPhone();
        const acct = await adminPhoneAccount(h, notices, { phone });
        const other = await adminPhoneAccount(h, notices);
        const m = await addMember(phone);
        const sent = await sendInvite(h, sql, owner, gym, m);
        sql(`update public.gym_members set linked_user_id='${other.id}' where id='${m}'`);
        assert.deepEqual(ok(await claim(h, acct, sent.code), 'claim'), {
          status: 'rejected',
          reason: 'contact_gym',
        });
        assert.equal((await memberRow(m)).linked_user_id, other.id);
        assert.equal(
          sql(`select count(*) from public.gym_members where linked_user_id='${acct.id}'`),
          '0',
        );
      },
    );
    await check(
      "AC23: the invite is bound to the number it was sent to: a register phone changed to another verified account's number does not let that account use the old code",
      async () => {
        const sentTo = nextPhone();
        const changedTo = nextPhone();
        const acctB = await adminPhoneAccount(h, notices, { phone: changedTo });
        const m = await addMember(sentTo);
        const sent = await sendInvite(h, sql, owner, gym, m);
        sql(`update public.gym_members set phone='${changedTo}' where id='${m}'`);
        assert.deepEqual(ok(await claim(h, acctB, sent.code), 'claim'), {
          status: 'rejected',
          reason: 'phone_mismatch',
        });
        assert.equal((await memberRow(m)).linked_user_id, null);
      },
    );
    await check(
      'AC07: a profile cannot hold no birth date, so the adult check always has one to compare',
      async () => {
        const acct = await adminPhoneAccount(h, notices, { phone: nextPhone() });
        assert.match(
          sql.fails(`update public.profiles set date_of_birth=null where id='${acct.id}'`),
          /not-null constraint/,
        );
      },
    );
    await check('AC23: a member archived after the invite was sent cannot be claimed', async () => {
      const phone = nextPhone();
      const acct = await adminPhoneAccount(h, notices, { phone });
      const m = await addMember(phone);
      const sent = await sendInvite(h, sql, owner, gym, m);
      ok(
        await gymCmd(h, owner, gym, 'member.archive', {
          memberId: m,
          expectedRevision: await revision(h, m),
          archived: true,
        }),
        'archive',
      );
      assert.deepEqual(ok(await claim(h, acct, sent.code), 'claim'), {
        status: 'rejected',
        reason: 'invalid',
      });
      assert.equal((await memberRow(m)).linked_user_id, null);
    });
    await check(
      'AC23: a changed register phone voids the old invite: the stale token cannot claim the row',
      async () => {
        const phone = nextPhone();
        const acct = await adminPhoneAccount(h, notices, { phone });
        const m = await addMember(phone);
        const sent = await sendInvite(h, sql, owner, gym, m);
        sql(`update public.gym_members set phone='${nextPhone()}' where id='${m}'`);
        assert.deepEqual(ok(await claim(h, acct, sent.code), 'claim'), {
          status: 'rejected',
          reason: 'phone_mismatch',
        });
        assert.equal((await memberRow(m)).linked_user_id, null);
      },
    );
    await check(
      'AC23: wrong tries are counted per account: the eleventh in fifteen minutes answers 429 even with a good code; another account is not affected',
      async () => {
        const phone = nextPhone();
        const acct = await adminPhoneAccount(h, notices, { phone });
        const bystander = await adminPhoneAccount(h, notices, { phone: nextPhone() });
        const m = await addMember(phone);
        const sent = await sendInvite(h, sql, owner, gym, m);
        for (let i = 0; i < 10; i++) {
          const guess = await claim(
            h,
            acct,
            `AAAA-BBBB-${String(1000 + i)
              .replaceAll('0', 'C')
              .replaceAll('1', 'D')}`,
          );
          assert.equal(guess.ok, true, `try ${i}: ${brief(guess)}`);
          assert.deepEqual(guess.data, { status: 'rejected', reason: 'invalid' });
        }
        const blocked = await claim(h, acct, sent.code);
        assert.equal(blocked.status, 429, brief(blocked));
        assert.equal(blocked.data.hint, 'claim_rate_limited');
        assert.equal(
          (await h.rpc('gym_invite_lookup_v1', { p_token: sent.code }, acct.token)).status,
          429,
          'the preview shares the limit',
        );
        assert.equal((await memberRow(m)).linked_user_id, null, 'a blocked account links nothing');
        assert.equal(
          ok(
            await h.rpc('gym_invite_lookup_v1', { p_token: sent.code }, bystander.token),
            'bystander',
          ).status,
          'valid',
        );
      },
    );
    await check(
      'AC23: an offboarded or closed gym answers invalid, its live invites are revoked, and no new invite is sent',
      async () => {
        const phone = nextPhone();
        const acct = await adminPhoneAccount(h, notices, { phone });
        const g = await createGym(h, otherOwner, gyms);
        const m = await addMember(phone, { gymId: g, by: otherOwner });
        const sent = await sendInvite(h, sql, otherOwner, g, m);
        sql(`update public.gyms set offboarded_at=now() where id='${g}'`);
        assert.match(inviteRow(sent.inviteId), /^revoked\|/);
        assert.deepEqual(ok(await claim(h, acct, sent.code), 'claim'), {
          status: 'rejected',
          reason: 'invalid',
        });
        // The claim also checks the gym itself: even a token that is somehow live again is refused while the gym is offboarded.
        sql(`update private.gym_invites set status='sent' where id='${sent.inviteId}'`);
        assert.deepEqual(ok(await claim(h, acct, sent.code), 'claim'), {
          status: 'rejected',
          reason: 'invalid',
        });
        assert.equal(
          sql(`select linked_user_id is null from public.gym_members where id='${m}'`),
          't',
        );
        const refused = await inviteCmd(h, otherOwner, g, 'invite.send', {
          memberId: m,
          inviteId: randomUUID(),
          expectedRevision: 1,
          previewHash: 'x',
          noticeVersion: 'dev',
        });
        assert.equal(refused.status, 423, brief(refused));
      },
    );
    await check(
      'AC07: the adult line is exact: born 18 years ago today links, born 18 years ago tomorrow does not',
      async () => {
        const today18 = `((now() at time zone coalesce(timezone,'Asia/Kolkata'))::date - interval '18 years')::date`;
        for (const [label, dob, expected] of [
          ['today', today18, 'linked'],
          ['tomorrow', `(${today18} + 1)`, 'not_adult'],
        ]) {
          const phone = nextPhone();
          const acct = await adminPhoneAccount(h, notices, { phone });
          sql(`update public.profiles set date_of_birth=${dob} where id='${acct.id}'`);
          const m = await addMember(phone);
          const sent = await sendInvite(h, sql, owner, gym, m);
          const out = ok(await claim(h, acct, sent.code), `claim ${label}`);
          assert.equal(out.status === 'linked' ? 'linked' : out.reason, expected, label);
        }
      },
    );
    await check(
      'AC23: two claims of one code by the same account at the same moment link once and answer the same card twice',
      async () => {
        const phone = nextPhone();
        const acct = await adminPhoneAccount(h, notices, { phone });
        const m = await addMember(phone);
        const sent = await sendInvite(h, sql, owner, gym, m);
        const both = await Promise.all([claim(h, acct, sent.code), claim(h, acct, sent.code)]);
        assert.deepEqual(both.map((out) => ok(out, 'claim').status).sort(), [
          'already_linked',
          'linked',
        ]);
        assert.equal(eventCount('invite_claimed', sent.inviteId), 1);
        assert.equal((await memberRow(m)).linked_user_id, acct.id);
      },
    );
    await check(
      'AC23: a code padded past 64 characters is refused as invalid, never normalised into a real one',
      async () => {
        const phone = nextPhone();
        const acct = await adminPhoneAccount(h, notices, { phone });
        const m = await addMember(phone);
        const sent = await sendInvite(h, sql, owner, gym, m);
        assert.deepEqual(ok(await claim(h, acct, `${sent.code}${' '.repeat(80)}`), 'padded'), {
          status: 'rejected',
          reason: 'invalid',
        });
        assert.equal(
          ok(
            await h.rpc(
              'gym_invite_lookup_v1',
              { p_token: `${sent.code}${' '.repeat(80)}` },
              acct.token,
            ),
            'lookup',
          ).status,
          'invalid',
        );
        assert.equal(ok(await claim(h, acct, sent.code), 'claim').status, 'linked');
      },
    );
    await check(
      'AC23: refusals of a real code (wrong phone) count toward the limit like guesses do: the eleventh answers 429, and the window is fifteen minutes',
      async () => {
        const acct = await adminPhoneAccount(h, notices);
        const m = await addMember(nextPhone());
        const sent = await sendInvite(h, sql, owner, gym, m);
        for (let i = 0; i < 10; i += 1)
          assert.equal(ok(await claim(h, acct, sent.code), `try ${i}`).reason, 'phone_mismatch');
        const blocked = await claim(h, acct, sent.code);
        assert.equal(blocked.status, 429, brief(blocked));
        assert.equal(blocked.data.hint, 'claim_rate_limited');
        const age = (minutes) =>
          sql(
            `alter table private.gym_link_events disable trigger gym_link_events_append_only; update private.gym_link_events set created_at=now()-interval '${minutes} minutes' where actor_id='${acct.id}'; alter table private.gym_link_events enable trigger gym_link_events_append_only`,
          );
        age(14);
        assert.equal((await claim(h, acct, sent.code)).status, 429, 'still inside the window');
        age(16);
        assert.equal(
          ok(await claim(h, acct, sent.code), 'after the window').reason,
          'phone_mismatch',
          'the window has passed',
        );
      },
    );
    await check('a non-numeric expected revision is a 422, not a database error', async () => {
      const m = await addMember(nextPhone());
      const fresh = ok(await invitePreview(h, owner, gym, m), 'preview');
      for (const bad of ['abc', '1.5', '-1', '99999999999', {}]) {
        const out = await inviteCmd(h, owner, gym, 'invite.send', {
          memberId: m,
          inviteId: randomUUID(),
          expectedRevision: bad,
          previewHash: fresh.previewHash,
          noticeVersion: 'dev',
        });
        assert.equal(out.status, 422, `${JSON.stringify(bad)}: ${brief(out)}`);
      }
    });
    await check(
      'AC23: a linked member can always withdraw the link, even from a gym that has been offboarded',
      async () => {
        const phone = nextPhone();
        const acct = await adminPhoneAccount(h, notices, { phone });
        const g = await createGym(h, otherOwner, gyms);
        const m = await addMember(phone, { gymId: g, by: otherOwner });
        const sent = await sendInvite(h, sql, otherOwner, g, m);
        assert.equal(ok(await claim(h, acct, sent.code), 'claim').status, 'linked');
        sql(`update public.gyms set offboarded_at=now() where id='${g}'`);
        assert.equal(
          ok(await h.rpc('gym_unlink_v1', { p_gym: g }, acct.token), 'unlink').status,
          'unlinked',
        );
        assert.equal((await memberRow(m)).linked_user_id, null);
      },
    );
    await check(
      'claims need a signed-in active account and a notice version; a signed-out caller is refused',
      async () => {
        const anon = await h.call('/rest/v1/rpc/gym_invite_claim_v1', {
          method: 'POST',
          body: { p_token: 'AAAA-BBBB-CCCC', p_notice: 'dev' },
        });
        assert.ok([401, 403].includes(anon.status), brief(anon));
        const lookup = await h.call('/rest/v1/rpc/gym_invite_lookup_v1', {
          method: 'POST',
          body: { p_token: 'AAAA-BBBB-CCCC' },
        });
        assert.ok([401, 403].includes(lookup.status), brief(lookup));
        const command = await h.call('/rest/v1/rpc/gym_invite_command_v1', {
          method: 'POST',
          body: { p_command: {} },
        });
        assert.ok([401, 403].includes(command.status), brief(command));
        const acct = await adminPhoneAccount(h, notices);
        assert.equal((await claim(h, acct, 'AAAA-BBBB-CCCC', '')).status, 422);
      },
    );
    await check(
      'no private link table is reachable through the API by any role, and the claim functions refuse anon',
      async () => {
        for (const table of [
          'gym_invites',
          'gym_link_events',
          'message_dispatches',
          'message_templates',
          'test_provider_messages',
          'webhook_events',
          'gym_member_prefs',
        ]) {
          for (const [who, user] of [
            ['staff', owner],
            ['member', linkedCard.acct],
          ]) {
            const out = await h.call(`/rest/v1/${table}?select=*`, {
              token: user.token,
              headers: { 'Accept-Profile': 'private' },
            });
            assert.equal(out.ok, false, `${who} read private.${table}: ${brief(out)}`);
          }
          assert.equal(
            (await h.call(`/rest/v1/${table}?select=*`, { token: owner.token })).ok,
            false,
            `${table} exists in public`,
          );
        }
        const rls = sql(
          `select string_agg(relname,',') from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='private' and relname in ('gym_invites','gym_link_events','message_dispatches','message_templates','test_provider_messages','webhook_events','gym_member_prefs') and not relrowsecurity`,
        );
        assert.equal(rls, '', 'RLS is on for every new table');
      },
    );
    await check(
      'the worker, provider and enqueue functions refuse every signed-in role',
      async () => {
        for (const name of ['message_claim_v1', 'message_dispatch_test_v1']) {
          for (const user of [owner, linkedCard.acct]) {
            assert.equal(
              (await h.rpc(name, { p_worker: 'x', p_limit: 1 }, user.token)).status,
              403,
              name,
            );
          }
          assert.ok(
            [401, 403].includes(
              (
                await h.call(`/rest/v1/rpc/${name}`, {
                  method: 'POST',
                  body: { p_worker: 'x', p_limit: 1 },
                })
              ).status,
            ),
            `${name} anon`,
          );
        }
        const enqueue = await h.rpc(
          'message_enqueue_v1',
          {
            p_gym: gym,
            p_member: mA,
            p_purpose: 'renewal',
            p_language: 'en',
            p_variables: {},
            p_logical_key: 'x-x-x',
          },
          owner.token,
        );
        assert.equal(enqueue.status, 403);
        const valid = await h.rpc(
          'message_enqueue_v1',
          {
            p_gym: gym,
            p_member: mA,
            p_purpose: 'renewal',
            p_language: 'en',
            p_variables: { gym_name: 'G', end_date: '2026-12-31' },
            p_logical_key: 'x-x-valid',
          },
          owner.token,
        );
        assert.equal(
          valid.status,
          403,
          'a well-formed request from a signed-in owner is still refused',
        );
      },
    );

    await check(
      'grants: no private table is open to a signed-in or signed-out role, the worker functions are service role only, and the member and staff functions are closed to anon',
      async () => {
        const tables = [
          'gym_invites',
          'gym_link_events',
          'message_dispatches',
          'message_templates',
          'test_provider_messages',
          'webhook_events',
          'gym_member_prefs',
        ];
        for (const role of ['authenticated', 'anon'])
          for (const table of tables)
            for (const privilege of ['select', 'insert', 'update', 'delete', 'truncate'])
              assert.equal(
                sql(`select has_table_privilege('${role}','private.${table}','${privilege}')`),
                'f',
                `${role} ${privilege} private.${table}`,
              );
        const can = (role, schema, name) =>
          sql(`select has_function_privilege('${role}','${schema}.${name}','execute')`);
        const worker = [
          ['message_enqueue', 'uuid,uuid,text,text,jsonb,text'],
          ['message_claim', 'text,integer'],
          ['message_report', 'uuid,uuid,jsonb'],
          ['message_reconcile', 'uuid,jsonb,integer'],
          ['message_reconcile_test', 'uuid,integer'],
          ['message_status_event', 'text,text,uuid,text,timestamptz'],
          ['message_dispatch_test', 'text,integer,text'],
        ];
        for (const [name, args] of worker) {
          assert.equal(can('service_role', 'public', `${name}_v1(${args})`), 't', name);
          for (const role of ['authenticated', 'anon']) {
            assert.equal(can(role, 'public', `${name}_v1(${args})`), 'f', `${role} ${name}_v1`);
            assert.equal(can(role, 'private', `${name}(${args})`), 'f', `${role} private.${name}`);
          }
        }
        for (const role of ['authenticated', 'anon']) {
          assert.equal(
            can(role, 'public', 'message_test_provider_send_v1(uuid,text,text,text)'),
            'f',
          );
          assert.equal(can(role, 'private', 'test_provider_send(uuid,text,text,text)'), 'f');
        }
        const signedIn = [
          ['gym_invite_claim', 'gym_invite_claim_v1', 'text,text'],
          ['gym_invite_lookup', 'gym_invite_lookup_v1', 'text'],
          ['gym_unlink', 'gym_unlink_v1', 'uuid'],
          ['gym_utility_set', 'gym_utility_set_v1', 'uuid,boolean'],
          ['my_gym_card', 'my_gym_card_v1', 'uuid'],
          ['gym_invite_command', 'gym_invite_command_v1', 'jsonb'],
          ['gym_invite_preview', 'gym_invite_preview_staff_v1', 'uuid,uuid'],
          ['gym_invites_list', 'gym_invites_v1', 'uuid,uuid'],
          ['gym_messages', 'gym_messages_v1', 'uuid,integer'],
        ];
        for (const [inner, outer, args] of signedIn) {
          assert.equal(can('authenticated', 'public', `${outer}(${args})`), 't', outer);
          assert.equal(can('anon', 'public', `${outer}(${args})`), 'f', `anon ${outer}`);
          assert.equal(can('anon', 'private', `${inner}(${args})`), 'f', `anon private.${inner}`);
        }
      },
    );
    await check(
      'link events are append-only: no update, delete or truncate by any statement',
      async () => {
        assert.ok(sql('select count(*) from private.gym_link_events where gym_id is not null') > 0);
        for (const statement of [
          "update private.gym_link_events set reason='tamper' where gym_id is not null",
          'delete from private.gym_link_events where gym_id is not null',
          'truncate private.gym_link_events',
        ])
          assert.match(sql.fails(statement), /append-only/, statement);
      },
    );

    // ---------------------------------------------------------------- operational permissions
    await check(
      'permissions: a linked member turns utility messages off and on and can unlink; unlinking leaves them able to be invited again',
      async () => {
        const { acct, m } = linkedCard;
        assert.equal(
          ok(await h.rpc('gym_utility_set_v1', { p_gym: gym, p_enabled: false }, acct.token), 'off')
            .utilityMessages,
          false,
        );
        assert.equal(
          ok(await h.rpc('my_gym_card_v1', { p_gym: gym }, acct.token), 'card').permissions
            .utilityMessages,
          false,
        );
        assert.equal(
          ok(await h.rpc('gym_utility_set_v1', { p_gym: gym, p_enabled: true }, acct.token), 'on')
            .utilityMessages,
          true,
        );
        assert.equal(
          (await h.rpc('gym_utility_set_v1', { p_gym: gym, p_enabled: true }, stranger.token))
            .status,
          404,
        );
        assert.equal((await h.rpc('gym_unlink_v1', { p_gym: gym }, stranger.token)).status, 404);
        assert.deepEqual(ok(await h.rpc('gym_unlink_v1', { p_gym: gym }, acct.token), 'unlink'), {
          gymId: gym,
          status: 'unlinked',
        });
        assert.equal((await memberRow(m)).linked_user_id, null);
        assert.equal((await h.rpc('my_gym_card_v1', { p_gym: gym }, acct.token)).status, 404);
        assert.equal(
          (await h.rpc('gym_unlink_v1', { p_gym: gym }, acct.token)).status,
          404,
          'a second unlink finds nothing',
        );
        const again = await sendInvite(h, sql, owner, gym, m);
        assert.equal(ok(await claim(h, acct, again.code), 'relink').status, 'linked');
      },
    );

    // ---------------------------------------------------------------- H1: staff-only fields never reach the linked member
    const sentinel = {
      notes: `SENTINEL-NOTE-${run}`,
      tag: `SENTINEL-TAG-${run}`,
      ext: `SENTINEL-EXT-${run}`,
      note: `SENTINEL-PAYNOTE-${run}`,
    };
    const h1 = {};
    // Every staff-typed text column of the ledger tables, planted with a sentinel in the H1 setup.
    const planted = {
      gym_payments: ['note'],
      gym_charge_adjustments: ['reason'],
      gym_principal_events: ['reason'],
      gym_memberships: ['cancel_reason'],
      gym_freezes: ['reason', 'decision_reason'],
      gym_visits: ['reason'],
    };
    const decided = {
      memberships:
        'id,gym_id,member_id,plan_id,plan_version,starts_on,ends_on,original_ends_on,snapshot,renewal_of,cancelled_on,revision,created_at,updated_at',
      charges: 'id,gym_id,member_id,membership_id,amount_paise,due_on,label,created_at,kind',
      adjustments: 'id,gym_id,member_id,charge_id,delta_paise,created_at',
      // reference and method are the member's own payment identifiers (for example a UPI reference), decided visible to them.
      payments: 'id,gym_id,member_id,amount_paise,method,received_at,reference,created_at',
      principal:
        'id,gym_id,member_id,payment_id,event_type,start_paise,amount_paise,method,reference,occurred_at,created_at',
      allocations: 'id,gym_id,member_id,payment_id,charge_id,delta_paise,operation_id,created_at',
      receipts: 'id,gym_id,member_id,payment_id,number,snapshot,kind,issued_at,status',
      visits: 'id,gym_id,member_id,occurred_at,local_date,source,verification,eligible,received_at',
      freezes:
        'id,gym_id,member_id,membership_id,starts_on,ends_on,status,created_at,revision,requested_ends_on,ended_early_on,updated_at',
    };
    const snapshotKeys = new Set(
      'gym,member,amountPaise,method,reference,receivedAt,balance,allocations,originalPayment'.split(
        ',',
      ),
    );
    const assertDecidedKeys = (view, label) => {
      for (const [list, keys] of Object.entries(decided)) {
        assert.ok(view[list].length >= 1, `${label}: ${list} has rows to pin`);
        for (const row of view[list])
          assert.deepEqual(
            Object.keys(row).sort(),
            keys.split(',').sort(),
            `${label}: ${list} keys`,
          );
      }
      for (const row of view.memberships)
        assert.deepEqual(
          Object.keys(row.snapshot).sort(),
          'id,version,code,name,duration_value,duration_unit,fee_paise,freeze_days,archived'
            .split(',')
            .sort(),
          `${label}: membership snapshot keys`,
        );
      for (const row of view.receipts)
        for (const key of Object.keys(row.snapshot))
          assert.ok(snapshotKeys.has(key), `${label}: receipt snapshot key ${key} is not decided`);
    };
    // Plants a sentinel in every staff-typed text column of the member's ledger (triggers off for this statement only: the ledger is immutable).
    const plantLedger = (m) => {
      const where = `gym_id='${gym}' and member_id='${m}'`;
      const statements = ['set session_replication_role=replica'];
      for (const [table, columns] of Object.entries(planted))
        statements.push(
          `update public.${table} set ${columns.map((c) => `${c}='SENTINEL-${table}-${c}-${run}'`).join(',')} where ${where}`,
        );
      statements.push(
        `update public.gym_receipts set snapshot=jsonb_set(jsonb_set(snapshot,'{reason}','"SENTINEL-gym_receipts-reason-${run}"'),'{note}','"SENTINEL-gym_receipts-note-${run}"') where ${where}`,
      );
      sql(statements.join('; '));
    };
    await check(
      'H1 setup: a linked member whose register row carries staff-only notes, tags and an external ID',
      async () => {
        const phone = nextPhone();
        const acct = await adminPhoneAccount(h, notices, { phone });
        const m = await addMember(phone, { name: 'H1 member' });
        ok(
          await h.call(`/rest/v1/gym_members?id=eq.${m}`, {
            method: 'PATCH',
            admin: true,
            body: { notes: sentinel.notes, tags: [sentinel.tag], external_id: sentinel.ext },
          }),
          'plant',
        );
        // A full ledger (membership, payment, refund, waiver, visit, freeze) so the sweeps below read real rows, not empty tables.
        await seedLedger(h, gym, owner, m);
        plantLedger(m);
        const sent = await sendInvite(h, sql, owner, gym, m);
        assert.equal(ok(await claim(h, acct, sent.code), 'claim').status, 'linked');
        const staffRow = await memberRow(m);
        assert.equal(staffRow.notes, sentinel.notes);
        Object.assign(h1, { acct, m });
      },
    );
    await check(
      "H1: a direct read of the member's own register row, by any column list, returns no row and no staff-only text",
      async () => {
        const { acct, m } = h1;
        for (const select of [
          '*',
          'notes',
          'tags',
          'external_id',
          'id,name,notes,tags,external_id',
        ]) {
          const out = await h.call(`/rest/v1/gym_members?select=${select}`, { token: acct.token });
          assert.equal(out.ok, true, brief(out));
          assert.deepEqual(out.data, [], `select=${select} returned a row`);
          const one = await h.call(`/rest/v1/gym_members?id=eq.${m}&select=${select}`, {
            token: acct.token,
          });
          assert.deepEqual(one.data, [], `by id, select=${select}`);
        }
        const filtered = await h.call(`/rest/v1/gym_members?notes=eq.${sentinel.notes}&select=id`, {
          token: acct.token,
        });
        assert.deepEqual(filtered.data, [], 'a filter on the hidden column finds nothing');
        const embedded = await h.call('/rest/v1/gym_memberships?select=*,gym_members(*)', {
          token: acct.token,
        });
        assert.equal(JSON.stringify(embedded.data).includes('SENTINEL'), false);
      },
    );
    await check(
      'H1: every readable table and every member-callable read RPC, scanned for the planted text, returns none of it to the linked member',
      async () => {
        const { acct, m } = h1;
        const hits = [];
        const tables = sql(
          `select table_name from information_schema.role_table_grants where grantee='authenticated' and table_schema='public' and privilege_type='SELECT' group by 1 order by 1`,
        )
          .split('\n')
          .filter(Boolean);
        assert.ok(
          tables.includes('gym_members') && tables.length > 15,
          `the sweep covers ${tables.length} tables`,
        );
        const rows = {};
        for (const table of tables) {
          const out = await h.call(`/rest/v1/${table}?select=*&limit=200`, { token: acct.token });
          rows[table] = Array.isArray(out.data) ? out.data.length : 0;
          if (JSON.stringify(out.data).includes('SENTINEL')) hits.push(`table ${table}`);
        }
        // The ledger tables are closed to the member's direct read (the card carries them); the gym and its plans are the gym's own facts.
        for (const table of [
          'gym_memberships',
          'gym_charges',
          'gym_charge_adjustments',
          'gym_payments',
          'gym_principal_events',
          'gym_allocations',
          'gym_receipts',
          'gym_visits',
          'gym_freezes',
        ])
          assert.equal(rows[table] ?? 0, 0, `${table} is closed to a direct read by the member`);
        for (const table of ['gyms', 'gym_plans'])
          assert.ok(rows[table] >= 1, `the sweep reads real rows in ${table}`);
        const planCard = ok(await h.rpc('my_gym_card_v1', { p_gym: gym }, acct.token), 'card');
        for (const key of ['memberships', 'charges', 'payments', 'receipts', 'visits', 'freezes'])
          assert.ok(
            planCard[key].length >= 1,
            `the card holds real rows in ${key}, not an empty list`,
          );
        const fns = sql(
          `select p.proname||'|'||coalesce(array_to_string(p.proargnames,','),'') from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and has_function_privilege('authenticated',p.oid,'execute') and p.proname ~ '_v1$' and p.proname !~ '^(gym_invite_claim|gym_invite_lookup|gym_unlink|gym_utility_set|complete_onboarding|apply_|delete_|erase|account_|request_)' order by 1`,
        )
          .split('\n')
          .filter(Boolean);
        assert.ok(fns.length >= 8, `the sweep covers ${fns.length} functions`);
        let called = 0;
        for (const row of fns) {
          const [name, argList] = row.split('|');
          const names = argList.split(',').filter(Boolean);
          if (names.some((n) => n === 'p_command' || n === 'p_operation' || n === 'p_batch'))
            continue;
          const args = {};
          let usable = true;
          for (const n of names) {
            if (n === 'p_gym') args[n] = gym;
            else if (n === 'p_member') args[n] = m;
            else if (n === 'p_limit') args[n] = 50;
            else if (n === 'p_query') args[n] = {};
            else if (n === 'p_job') args[n] = randomUUID();
            else usable = false;
          }
          if (!usable) continue;
          const out = await h.rpc(name, args, acct.token);
          called += 1;
          if (JSON.stringify(out.data).includes('SENTINEL')) hits.push(`rpc ${name}`);
        }
        assert.ok(called >= 5, `${called} read functions were called`);
        assert.deepEqual(hits, []);
      },
    );
    await check(
      "H1: the member's own card and account read carry none of the staff-only fields (positive control: staff do see them)",
      async () => {
        const { acct, m } = h1;
        const card = ok(await h.rpc('my_gym_card_v1', { p_gym: gym }, acct.token), 'card');
        const account = ok(
          await h.rpc('gym_account_v1', { p_gym: gym, p_member: m }, acct.token),
          'account',
        );
        for (const [name, body] of [
          ['card', card],
          ['account', account],
        ]) {
          const text = JSON.stringify(body);
          assert.equal(text.includes('SENTINEL'), false, `${name} leaks`);
          for (const key of ['notes', 'tags', 'external_id'])
            assert.equal(key in body.member, false, `${name}.member.${key}`);
        }
        assert.equal(
          'requests' in card || 'creditLabel' in card,
          false,
          'staff-only parts of the account are not on the card',
        );
        const staff = ok(
          await h.rpc('gym_account_v1', { p_gym: gym, p_member: m }, owner.token),
          'staff account',
        );
        assert.equal(staff.member.notes, sentinel.notes);
        assert.deepEqual(staff.member.tags, [sentinel.tag]);
        assert.equal(staff.member.external_id, sentinel.ext);
        const register = JSON.stringify(
          ok(await h.rpc('gym_register_v1', { p_gym: gym, p_query: {} }, owner.token), 'register'),
        );
        assert.ok(
          register.includes(sentinel.tag) || register.includes('"tags"'),
          'staff still read the register',
        );
        assert.equal(
          (await h.rpc('gym_register_v1', { p_gym: gym, p_query: {} }, acct.token)).status,
          403,
        );
      },
    );
    await check(
      'H1: a person who is staff and also the linked member reads the same stripped card; the staff role does not widen the member route',
      async () => {
        const phone = nextPhone();
        const acct = await adminPhoneAccount(h, notices, { phone });
        await grantRole(h, gym, acct, 'manager');
        const m = await addMember(phone, { name: 'Dual role member' });
        ok(
          await h.call(`/rest/v1/gym_members?id=eq.${m}`, {
            method: 'PATCH',
            admin: true,
            body: {
              notes: sentinel.notes,
              tags: [sentinel.tag],
              external_id: `${sentinel.ext}-dual`,
            },
          }),
          'plant',
        );
        await seedLedger(h, gym, owner, m);
        ok(
          await gymCmd(h, owner, gym, 'payment.record', {
            memberId: m,
            expectedRevision: await revision(h, m),
            paymentId: randomUUID(),
            amountPaise: 1000,
            method: 'cash',
            receivedAt: new Date().toISOString(),
            reference: '',
            note: sentinel.note,
          }),
          'payment with a staff note',
        );
        plantLedger(m);
        const sent = await sendInvite(h, sql, owner, gym, m);
        assert.equal(ok(await claim(h, acct, sent.code), 'claim').status, 'linked');
        const staffView = ok(
          await h.rpc('gym_account_v1', { p_gym: gym, p_member: m }, acct.token),
          'staff view',
        );
        assert.equal(staffView.member.notes, sentinel.notes, 'control: the manager sees the notes');
        assert.ok(
          JSON.stringify(staffView).includes(`SENTINEL-gym_payments-note-${run}`),
          'control: and the payment note',
        );
        assert.ok('requests' in staffView, 'control: and the staff-only parts');
        const card = ok(await h.rpc('my_gym_card_v1', { p_gym: gym }, acct.token), 'card');
        assert.equal(JSON.stringify(card).includes('SENTINEL'), false, 'the card leaks staff text');
        assert.ok(
          JSON.stringify(staffView).includes(`SENTINEL-gym_freezes-reason-${run}`),
          'control: the staff view of the same person sees the freeze reason',
        );
        assertDecidedKeys(card, 'dual-role card');
        for (const key of ['notes', 'tags', 'external_id'])
          assert.equal(key in card.member, false, `card.member.${key}`);
        assert.equal('requests' in card || 'creditLabel' in card, false);
        assert.ok(card.payments.length >= 1, 'the member still sees their payments');
        assert.equal(
          card.payments.some((payment) => 'note' in payment),
          false,
          'no payment note on the card',
        );
      },
    );
    await check(
      'H1: staff-typed text in the ledger tables (payment note, adjustment, refund, cancel, freeze and visit reasons, receipt reason) is closed to a direct read by the linked member; staff still read it; the card keeps the rows without it',
      async () => {
        const { acct, m } = h1;
        const ledger = [...Object.keys(planted), 'gym_receipts', 'gym_charges', 'gym_allocations'];
        for (const table of ledger) {
          const own = await h.call(`/rest/v1/${table}?select=*&limit=200`, { token: acct.token });
          assert.equal(own.ok, true, `${table}: ${brief(own)}`);
          assert.deepEqual(own.data, [], `${table}: a linked member reads no ledger row directly`);
          const staff = await h.call(
            `/rest/v1/${table}?gym_id=eq.${gym}&member_id=eq.${m}&select=*&limit=200`,
            { token: owner.token },
          );
          assert.ok(staff.ok && staff.data.length >= 1, `control: staff read ${table}`);
          if (table in planted || table === 'gym_receipts')
            assert.ok(
              JSON.stringify(staff.data).includes(`SENTINEL-${table}-`),
              `control: staff read the planted text in ${table}`,
            );
        }
        const card = ok(await h.rpc('my_gym_card_v1', { p_gym: gym }, acct.token), 'card');
        assert.equal(
          JSON.stringify(card).includes('SENTINEL'),
          false,
          'the card carries staff text',
        );
        for (const key of [
          'memberships',
          'charges',
          'adjustments',
          'payments',
          'receipts',
          'principal',
          'allocations',
          'visits',
          'freezes',
        ])
          assert.ok(card[key]?.length >= 1, `the card still returns the member's ${key}`);
        const account = ok(
          await h.rpc('gym_account_v1', { p_gym: gym, p_member: m }, acct.token),
          'account',
        );
        assert.equal(
          JSON.stringify(account).includes('SENTINEL'),
          false,
          'the account read carries staff text',
        );
        assert.ok(account.freezes.length >= 1, "the account read still lists the member's freezes");
        const staffView = JSON.stringify(
          ok(await h.rpc('gym_account_v1', { p_gym: gym, p_member: m }, owner.token), 'staff'),
        );
        for (const [table, columns] of Object.entries(planted))
          for (const column of columns)
            assert.ok(
              staffView.includes(`SENTINEL-${table}-${column}-`),
              `control: staff see ${table}.${column}`,
            );
        assert.ok(
          staffView.includes('SENTINEL-gym_receipts-reason-'),
          'control: staff see the receipt reason',
        );
      },
    );
    await check(
      'H1: every ledger row the card and the account read give a linked member has exactly the decided keys (a new column is not shown to a member until someone decides it), and another member or gym answers 404',
      async () => {
        const { acct, m } = h1;
        const card = ok(await h.rpc('my_gym_card_v1', { p_gym: gym }, acct.token), 'card');
        const account = ok(
          await h.rpc('gym_account_v1', { p_gym: gym, p_member: m }, acct.token),
          'account',
        );
        assertDecidedKeys(card, 'card');
        assertDecidedKeys(account, 'account');
        // Another member of the same gym and a member id of no gym of theirs are not found for a linked member.
        const other = (
          await sql(
            `select id from public.gym_members where gym_id='${gym}' and id<>'${m}' order by id limit 1`,
          )
        ).trim();
        if (other) {
          const peek = await h.rpc('gym_account_v1', { p_gym: gym, p_member: other }, acct.token);
          assert.equal(peek.ok, false, 'a member reads another member of the gym');
          assert.equal(peek.status, 404);
        }
        const foreign = await h.rpc(
          'gym_account_v1',
          { p_gym: gym, p_member: '00000000-0000-4000-8000-0000000000f1' },
          acct.token,
        );
        assert.equal(foreign.status, 404);
      },
    );
    await check(
      'H1: a newly linked member with an empty ledger gets a card and an account read with empty lists, not an error or a null',
      async () => {
        const phone = nextPhone();
        const acct = await adminPhoneAccount(h, notices, { phone });
        const m = await addMember(phone, { name: 'Empty ledger member' });
        const sent = await sendInvite(h, sql, owner, gym, m);
        assert.equal(ok(await claim(h, acct, sent.code), 'claim').status, 'linked');
        const card = ok(await h.rpc('my_gym_card_v1', { p_gym: gym }, acct.token), 'card');
        const account = ok(
          await h.rpc('gym_account_v1', { p_gym: gym, p_member: m }, acct.token),
          'account',
        );
        for (const view of [card, account])
          for (const list of Object.keys(decided))
            assert.deepEqual(view[list], [], `an empty ${list} is an empty list`);
      },
    );
    await check(
      'H1: the older account read a linked member can still call drops the staff note on a payment; staff still see it',
      async () => {
        const phone = nextPhone();
        const acct = await adminPhoneAccount(h, notices, { phone });
        const m = await addMember(phone, { name: 'Payment note member' });
        await seedLedger(h, gym, owner, m);
        ok(
          await gymCmd(h, owner, gym, 'payment.record', {
            memberId: m,
            expectedRevision: await revision(h, m),
            paymentId: randomUUID(),
            amountPaise: 1000,
            method: 'cash',
            receivedAt: new Date().toISOString(),
            reference: '',
            note: sentinel.note,
          }),
          'payment with a staff note',
        );
        const sent = await sendInvite(h, sql, owner, gym, m);
        assert.equal(ok(await claim(h, acct, sent.code), 'claim').status, 'linked');
        const own = ok(
          await h.rpc('gym_account_v1', { p_gym: gym, p_member: m }, acct.token),
          'own',
        );
        assert.ok(own.payments.length >= 2, 'the member still sees their payments');
        assert.equal(
          JSON.stringify(own).includes(sentinel.note),
          false,
          'the note reached the member',
        );
        const staff = ok(
          await h.rpc('gym_account_v1', { p_gym: gym, p_member: m }, owner.token),
          'staff',
        );
        assert.ok(JSON.stringify(staff).includes(sentinel.note), 'control: staff see the note');
      },
    );
    await check(
      'H1: the member still reads their gym and plans after the policy change (their own ledger comes through the card)',
      async () => {
        const { acct } = h1;
        const gymRow = await h.call(`/rest/v1/gyms?id=eq.${gym}&select=id,name`, {
          token: acct.token,
        });
        assert.equal(gymRow.data.length, 1, brief(gymRow));
        const planId = randomUUID();
        ok(
          await gymCmd(h, owner, gym, 'plan.save', {
            planId,
            baseVersion: 0,
            code: 'H1',
            name: 'H1 plan',
            durationValue: 1,
            durationUnit: 'months',
            feePaise: 100,
            freezeDays: 7,
          }),
          'plan',
        );
        const plans = await h.call(`/rest/v1/gym_plans?gym_id=eq.${gym}&select=id,name`, {
          token: acct.token,
        });
        assert.ok(
          plans.data.some((p) => p.id === planId),
          'plans are visible to the linked member',
        );
        const stranger_ = await h.call(`/rest/v1/gym_plans?gym_id=eq.${gym}&select=id`, {
          token: stranger.token,
        });
        assert.deepEqual(stranger_.data, [], 'a stranger sees no plan');
        const strangerGym = await h.call(`/rest/v1/gyms?id=eq.${gym}&select=id`, {
          token: stranger.token,
        });
        assert.deepEqual(strangerGym.data, []);
      },
    );

    // ---------------------------------------------------------------- box 3: a link exposes nothing personal to staff
    await check(
      "a link exposes no personal health data to staff: after a real claim every staff role reads none of the member's records or profile",
      async () => {
        const number = nextNumber();
        const acct = await otpAccount(h, number, fixedCode, notices, {
          name: `SENTINEL-PROFILE-${run}`,
        });
        const m = await addMember(acct.phone, { name: 'Privacy fixture' });
        const sent = await sendInvite(h, sql, owner, gym, m);
        const claimed = ok(await claim(h, acct, sent.code), 'claim');
        assert.equal(claimed.status, 'linked');
        assert.deepEqual(
          Object.keys(claimed).sort(),
          ['gymId', 'gymName', 'memberId', 'status'],
          'the claim result carries no personal field',
        );
        const goalName = `SENTINEL-GOAL-${run}`;
        sql(
          `set session_replication_role=replica; insert into public.body_entries(id,owner_id,measured_at,local_date,timezone,weight_kg) values(gen_random_uuid(),'${acct.id}',now(),current_date,'Asia/Kolkata',77.7123);
         insert into public.goals(id,owner_id,name,goal_type,metric,baseline,baseline_cutoff,start_date,target) values(gen_random_uuid(),'${acct.id}','${goalName}','loss','weight',80,now(),current_date,75);`,
        );
        const own = await h.call('/rest/v1/body_entries?select=weight_kg', { token: acct.token });
        assert.equal(
          JSON.stringify(own.data).includes('77.7123'),
          true,
          'control: the member reads their own entry',
        );
        const personal = [
          'body_entries',
          'body_entry_revisions',
          'goals',
          'goal_revisions',
          'workout_sessions',
          'performed_sets',
          'meal_items',
          'nutrition_targets',
          'progress_photos',
          'assets',
          'profiles',
          'notifications',
          'consent_events',
          'programmes',
        ];
        for (const [role, user] of [
          ['owner', owner],
          ['manager', manager],
          ['front desk', desk],
        ]) {
          for (const table of personal) {
            const out = await h.call(`/rest/v1/${table}?select=*&limit=500`, { token: user.token });
            const text = JSON.stringify(out.data);
            assert.equal(
              /77\.7123|SENTINEL-(GOAL|PROFILE)/.test(text) || text.includes(acct.id),
              false,
              `${role} read ${table}`,
            );
          }
          const routes = [
            ['gym_account_v1', { p_gym: gym, p_member: m }],
            ['gym_register_v1', { p_gym: gym, p_query: { search: 'Privacy' } }],
            ['gym_invites_v1', { p_gym: gym, p_member: m }],
            ['gym_jobs_v1', { p_gym: gym }],
            ['gym_workspaces_v1', {}],
            ['gym_messages_v1', { p_gym: gym }],
          ];
          for (const [name, args] of routes) {
            const out = await h.rpc(name, args, user.token);
            const text = JSON.stringify(out.data);
            assert.equal(
              /77\.7123|SENTINEL-(GOAL|PROFILE)|weight_kg|date_of_birth|display_name/.test(text),
              false,
              `${role} ${name}`,
            );
          }
          const flagged = await gymCmd(h, user, gym, 'member.save', {
            memberId: m,
            name: 'x',
            ageStatus: 'adult',
            joinedOn: today(),
            noticeVersion: 'dev',
            healthSharing: true,
          });
          assert.equal(flagged.status, 403, `${role}: a health flag is refused`);
        }
        assert.equal(
          sql(
            `select count(*) from public.gym_members where id='${m}' and linked_user_id='${acct.id}'`,
          ),
          '1',
        );
        const columns = Object.keys(await memberRow(m)).sort();
        assert.equal(
          columns.some((c) => /weight|dob|birth|goal|health|photo/.test(c)),
          false,
          `the register row has no personal column: ${columns}`,
        );
      },
    );
    await check(
      "the claim never writes a personal field into the gym's records: the linked row differs from before only in the link, revision and time",
      async () => {
        const phone = nextPhone();
        const acct = await adminPhoneAccount(h, notices, { phone });
        const m = await addMember(phone, { name: 'Diff fixture' });
        const before = await memberRow(m);
        const sent = await sendInvite(h, sql, owner, gym, m);
        assert.equal(ok(await claim(h, acct, sent.code), 'claim').status, 'linked');
        const after = await memberRow(m);
        const changed = Object.keys(after)
          .filter((k) => JSON.stringify(after[k]) !== JSON.stringify(before[k]))
          .sort();
        assert.deepEqual(changed, ['linked_user_id', 'revision', 'updated_at']);
      },
    );
  } finally {
    const problems = await purgeGyms(h, gyms, options);
    if (problems.length) throw new Error(`Fixture cleanup needs attention: ${problems.join('; ')}`);
  }
}

export const main = (options) => runSuite('gym link', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
