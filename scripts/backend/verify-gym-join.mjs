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
  today,
} from './gym-fixtures.mjs';
import { nextPhone } from './g17-fixtures.mjs';
import {
  adminPhoneAccount,
  claim,
  inviteCmd,
  invitePreview,
  sendInvite,
  sqlOn,
  yearsAgo,
} from './g18-fixtures.mjs';

// G18.join (PRD 14.1, 16.1; AC07, AC23): an account with no verified phone asks to join with an invite code and is linked only after an
// owner or manager confirms it with the 6-digit code the person shows them. Every account, gym and message is synthetic. No invite code,
// match code or password is ever printed.

export const requestJoin = (h, user, token, shareEmail = false, notice = 'join-v1') =>
  h.rpc(
    'gym_join_request_v1',
    { p_token: token, p_notice: notice, p_share_email: shareEmail },
    user.token,
  );
export const joinStatus = (h, user) => h.rpc('gym_join_status_v1', {}, user.token);
export const joinWithdraw = (h, user, requestId) =>
  h.rpc('gym_join_withdraw_v1', { p_request: requestId }, user.token);
export const joinList = (h, user, gymId) =>
  h.rpc('gym_join_requests_v1', { p_gym: gymId }, user.token);
export const joinCmd = (h, user, gymId, kind, payload, id = randomUUID()) =>
  h.rpc('gym_join_command_v1', { p_command: { id, gymId, kind, payload } }, user.token);
export const confirmJoin = (h, staff, gymId, requestId, matchCode, id) =>
  joinCmd(h, staff, gymId, 'join.confirm', { requestId, matchCode }, id);
export const declineJoin = (h, staff, gymId, requestId) =>
  joinCmd(h, staff, gymId, 'join.decline', { requestId });

const otherCode = (code) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');
const LIST_KEYS = [
  'attemptsLeft',
  'email',
  'expiresAt',
  'joinedOn',
  'memberId',
  'memberName',
  'memberNumber',
  'phoneHint',
  'requestId',
  'requestedAt',
];
const STATUS_KEYS = [
  'expiresAt',
  'gymId',
  'gymName',
  'matchCode',
  'requestId',
  'requestedAt',
  'status',
];

export async function suite({ h, check, options }) {
  const notices = await noticeVersions(h);
  const gyms = [];
  const sql = sqlOn(options);
  try {
    const make = (label) => activeAccount(h, label, notices);
    const [owner, manager, desk, stranger, otherOwner] = await Promise.all(
      ['join-owner', 'join-manager', 'join-desk', 'join-stranger', 'join-other'].map(make),
    );
    const gym = await createGym(h, owner, gyms);
    await grantRole(h, gym, manager, 'manager');
    await grantRole(h, gym, desk, 'front_desk');
    await createGym(h, otherOwner, gyms);

    const addMember = async ({
      name = 'Join fixture member',
      phone = nextPhone(),
      gymId = gym,
      by = owner,
    } = {}) => {
      const memberId = randomUUID();
      ok(
        await gymCmd(h, by, gymId, 'member.save', {
          memberId,
          name,
          phone,
          ageStatus: 'adult',
          joinedOn: today(-30),
          noticeVersion: 'dev',
        }),
        'member.save',
      );
      return { id: memberId, phone };
    };
    /** A register row with a fresh invite, and its code (returned to the test only). */
    const invited = async (opts = {}) => {
      const member = await addMember(opts);
      const sent = await sendInvite(h, sql, opts.by ?? owner, opts.gymId ?? gym, member.id);
      return { ...sent, member };
    };
    const linked = (memberId) =>
      sql(
        `select coalesce(linked_user_id::text,'') from public.gym_members where id='${memberId}'`,
      );
    const inviteStatus = (inviteId) =>
      sql(`select status from private.gym_invites where id='${inviteId}'`);
    const rows = (where) => Number(sql(`select count(*) from private.gym_join_requests ${where}`));
    const requestRow = (id) =>
      sql(
        `select status||'|'||coalesce(reason,'')||'|'||coalesce(match_code,'')||'|'||failed_codes from private.gym_join_requests where id='${id}'`,
      );
    const asked = async (user, invite, share) =>
      ok(await requestJoin(h, user, invite.code, share), 'join request');
    const pendingFor = async (share = false, opts = {}) => {
      const invite = await invited(opts);
      const user = await make('join-requester');
      const request = await asked(user, invite, share);
      assert.equal(request.status, 'requested', JSON.stringify(request.reason ?? request.status));
      return { invite, user, request };
    };
    const refused = async (user, invite, reason, label) => {
      const out = ok(await requestJoin(h, user, invite.code), label);
      assert.deepEqual(out, { status: 'rejected', reason }, label);
    };
    const conflict = (out, hint) => {
      assert.equal(out.status, 409, brief(out));
      assert.equal(out.data.hint, hint, brief(out));
    };
    const stays = (memberId) => assert.equal(linked(memberId), '', 'the row was linked');

    // ------------------------------------------------------------------ the request
    let first;
    await check(
      'request: an email account gets a pending request with a 6-digit code to show the gym; nothing is linked and no register data is answered',
      async () => {
        const invite = await invited({ name: 'Register Name Secret' });
        const user = await make('join-member');
        const out = await asked(user, invite, false);
        assert.deepEqual(Object.keys(out).sort(), [
          'expiresAt',
          'gymName',
          'matchCode',
          'requestId',
          'status',
        ]);
        assert.equal(out.status, 'requested');
        assert.match(out.matchCode, /^\d{6}$/);
        assert.equal(JSON.stringify(out).includes('Register Name'), false);
        stays(invite.member.id);
        first = { invite, user, request: out };
      },
    );
    await check(
      'request: the same account and code answers the same pending request and makes no second row',
      async () => {
        const again = ok(await requestJoin(h, first.user, first.invite.code, true), 'repeat');
        assert.equal(again.status, 'pending');
        assert.equal(again.requestId, first.request.requestId);
        assert.equal(again.matchCode, first.request.matchCode);
        assert.equal(rows(`where invite_id='${first.invite.inviteId}'`), 1);
      },
    );
    await check(
      'request: asking again with email sharing off stops showing the email to staff',
      async () => {
        const p = await pendingFor(true);
        const again = ok(
          await requestJoin(h, p.user, p.invite.code, false),
          'repeat without email',
        );
        assert.equal(again.status, 'pending');
        const list = ok(await joinList(h, owner, gym), 'list');
        assert.equal(list.find((r) => r.requestId === p.request.requestId).email, null);
      },
    );
    await check(
      'request: one account asks at most five times on one invite and wrong codes carry over to the next request',
      async () => {
        const invite = await invited();
        const user = await make('join-again');
        const first = await asked(user, invite);
        for (let i = 0; i < 4; i += 1)
          ok(
            await confirmJoin(h, owner, gym, first.requestId, otherCode(first.matchCode)),
            'wrong code',
          );
        ok(await joinWithdraw(h, user, first.requestId), 'withdraw');
        const second = await asked(user, invite);
        const list = ok(await joinList(h, owner, gym), 'list');
        assert.equal(list.find((r) => r.requestId === second.requestId).attemptsLeft, 1);
        ok(await joinWithdraw(h, user, second.requestId), 'withdraw');
        for (let i = 0; i < 3; i += 1) {
          const next = await asked(user, invite);
          assert.equal(next.status, 'requested', `ask ${i + 3}`);
          ok(await joinWithdraw(h, user, next.requestId), 'withdraw');
        }
        await refused(user, invite, 'contact_gym', 'sixth ask');
      },
    );
    await check(
      'request: a leaked or guessed code used by a second account is answered contact_gym, discloses nothing and makes no row',
      async () => {
        const thief = await make('join-thief');
        await refused(thief, first.invite, 'contact_gym', 'second account');
        assert.equal(rows(`where invite_id='${first.invite.inviteId}'`), 1);
      },
    );
    await check(
      'request: a minor is refused, including three days short of 18, and an account that never onboarded gets 403',
      async () => {
        const invite = await invited();
        const young = await make('join-young');
        const almost = new Date(Date.now() - 18 * 365.2425 * 86_400_000 + 3 * 86_400_000)
          .toISOString()
          .slice(0, 10);
        sql(`update public.profiles set date_of_birth='${almost}' where id='${young.id}'`);
        await refused(young, invite, 'not_adult', 'three days short');
        sql(`update public.profiles set date_of_birth='${yearsAgo(15)}' where id='${young.id}'`);
        await refused(young, invite, 'not_adult', 'fifteen');
        const bare = await h.confirmedAccount('join-bare');
        const out = await requestJoin(h, { token: await h.token(bare) }, invite.code);
        assert.equal(out.status, 403, brief(out));
        assert.equal(rows(`where invite_id='${invite.inviteId}'`), 0);
        // Positive control: a day past the eighteenth birthday is an adult in every timezone.
        sql(
          `update public.profiles set date_of_birth='${yearsAgo(18, -1)}' where id='${young.id}'`,
        );
        assert.equal((await asked(young, invite)).status, 'requested');
      },
    );
    await check(
      'request: an account with a verified phone is sent to the phone claim, and a mismatching number never falls through to staff',
      async () => {
        const phone = nextPhone();
        const match = await adminPhoneAccount(h, notices, { phone });
        const invite = await invited({ phone });
        await refused(match, invite, 'use_verified_phone', 'matching number');
        const other = await adminPhoneAccount(h, notices);
        await refused(other, invite, 'use_verified_phone', 'mismatching number');
        assert.equal(rows(`where invite_id='${invite.inviteId}'`), 0);
        assert.equal(ok(await claim(h, match, invite.code), 'phone claim').status, 'linked');
      },
    );
    await check(
      'request: an expired code is refused and marked expired; revoked, replaced and unknown codes are invalid',
      async () => {
        const user = await make('join-expired');
        const old = await invited();
        sql(
          `update private.gym_invites set expires_at=now()-interval '1 minute',created_at=now()-interval '8 days' where id='${old.inviteId}'`,
        );
        await refused(user, old, 'expired', 'expired code');
        assert.equal(inviteStatus(old.inviteId), 'expired');
        const revoked = await invited();
        ok(
          await inviteCmd(h, owner, gym, 'invite.revoke', { inviteId: revoked.inviteId }),
          'revoke',
        );
        await refused(user, revoked, 'invalid', 'revoked code');
        await refused(user, { code: 'ABCD-EFGH-JKLM' }, 'invalid', 'unknown code');
        const replaced = await invited();
        sql(
          `update private.gym_invites set created_at=now()-interval '2 days' where id='${replaced.inviteId}'`,
        );
        await sendInvite(h, sql, owner, gym, replaced.member.id);
        await refused(user, replaced, 'invalid', 'replaced code');
        assert.equal(rows(`where user_id='${user.id}'`), 0);
      },
    );
    await check(
      'request: a row already linked, a claimed code and an account already linked elsewhere in the gym are refused or answered idempotently',
      async () => {
        const phone = nextPhone();
        const phoned = await adminPhoneAccount(h, notices, { phone });
        const claimed = await invited({ phone });
        assert.equal(ok(await claim(h, phoned, claimed.code), 'claim').status, 'linked');
        await refused(await make('join-late'), claimed, 'contact_gym', 'claimed by another');
        const taken = await invited();
        const holder = await make('join-holder');
        const elsewhere = await make('join-elsewhere');
        sql(
          `update public.gym_members set linked_user_id='${elsewhere.id}' where id='${taken.member.id}'`,
        );
        await refused(holder, taken, 'contact_gym', 'row linked to another');
        const already = ok(await requestJoin(h, elsewhere, taken.code), 'own link');
        assert.equal(already.status, 'already_linked');
        assert.equal(already.memberId, taken.member.id);
        assert.deepEqual(Object.keys(already).sort(), ['gymId', 'gymName', 'memberId', 'status']);
        const second = await invited();
        await refused(elsewhere, second, 'duplicate_identity', 'linked to another row');
        const pending = await invited();
        const twice = await make('join-twice');
        assert.equal((await asked(twice, pending)).status, 'requested');
        await refused(twice, await invited(), 'duplicate_identity', 'pending on another row');
      },
    );
    await check(
      'request: a request whose time has passed no longer holds the slot of that account',
      async () => {
        const p = await pendingFor();
        sql(
          `update private.gym_join_requests set expires_at=now()-interval '1 minute' where id='${p.request.requestId}'`,
        );
        const next = await invited();
        assert.equal((await asked(p.user, next)).status, 'requested');
        assert.match(requestRow(p.request.requestId), /^cancelled\|request_expired\|\|/);
      },
    );
    await check(
      'request: an archived row, an offboarded gym and a register phone changed after the invite are invalid',
      async () => {
        const user = await make('join-gone');
        const archived = await invited();
        sql(`update public.gym_members set archived=true where id='${archived.member.id}'`);
        await refused(user, archived, 'invalid', 'archived');
        const moved = await invited();
        sql(`update public.gym_members set phone='${nextPhone()}' where id='${moved.member.id}'`);
        await refused(user, moved, 'invalid', 'register phone corrected');
        const owner2 = await make('join-closing');
        const closing = await createGym(h, owner2, gyms);
        const shut = await invited({ gymId: closing, by: owner2 });
        sql(`update public.gyms set offboarded_at=now() where id='${closing}'`);
        // Offboarding revokes the invites too; the invite is put back so the gym's own state is what refuses.
        sql(
          `update private.gym_invites set status='sent',revoked_at=null where id='${shut.inviteId}'`,
        );
        await refused(user, shut, 'invalid', 'offboarded');
      },
    );
    await check(
      'request: refused attempts are counted and the eleventh in fifteen minutes answers 429, sharing the claim budget',
      async () => {
        const guesser = await make('join-guesser');
        for (let i = 0; i < 5; i += 1)
          await refused(guesser, { code: 'ABCD-EFGH-JKLM' }, 'invalid', `guess ${i + 1}`);
        // Refusals of a real code count too, not only guesses of unknown ones.
        const stale = await invited();
        sql(`update public.gym_members set phone='${nextPhone()}' where id='${stale.member.id}'`);
        for (let i = 0; i < 4; i += 1) await refused(guesser, stale, 'invalid', `stale ${i + 1}`);
        assert.equal(
          ok(await claim(h, guesser, 'ABCD-EFGH-JKLM'), 'claim guess').status,
          'rejected',
        );
        const out = await requestJoin(h, guesser, 'ABCD-EFGH-JKLM');
        assert.equal(out.status, 429, brief(out));
        assert.equal(out.data.hint, 'claim_rate_limited');
      },
    );
    await check(
      'request: parallel requests on one code make exactly one pending request and the other account is refused',
      async () => {
        const invite = await invited();
        const [a, b] = await Promise.all([make('join-race-a'), make('join-race-b')]);
        const outs = await Promise.all(
          [a, b].map((user) => requestJoin(h, user, invite.code).then((r) => ok(r, 'race'))),
        );
        assert.deepEqual(outs.map((o) => o.status).sort(), ['rejected', 'requested']);
        assert.equal(rows(`where invite_id='${invite.inviteId}' and status='pending'`), 1);
      },
    );

    // ------------------------------------------------------------------ what staff see
    await check(
      'staff list: pinned keys with a masked phone, never the match code, the invite code or the account id, and no email unless shared',
      async () => {
        const quiet = await pendingFor(false, { name: 'Quiet Member' });
        const open = await pendingFor(true, { name: 'Sharing Member' });
        const list = ok(await joinList(h, owner, gym), 'list');
        const row = (p) => list.find((r) => r.requestId === p.request.requestId);
        for (const p of [quiet, open]) {
          assert.deepEqual(Object.keys(row(p)).sort(), LIST_KEYS);
          assert.match(row(p).phoneHint, /^\+91\*{6}\d{4}$/);
        }
        assert.equal(row(quiet).email, null);
        assert.equal(row(open).email, open.user.email);
        const text = JSON.stringify(list);
        for (const secret of [
          quiet.request.matchCode,
          quiet.invite.code,
          quiet.user.id,
          quiet.user.email,
          quiet.invite.member.phone,
          'Gym fixture',
        ])
          assert.equal(text.includes(`"${secret}"`), false, 'a private value is in the staff list');
        sql(`update auth.users set email_confirmed_at=null where id='${open.user.id}'`);
        const after = ok(await joinList(h, manager, gym), 'manager list');
        assert.equal(
          after.find((r) => r.requestId === open.request.requestId).email,
          null,
          'an unconfirmed address is not shown',
        );
      },
    );
    await check(
      'staff list: a requester who is banned or deleting their account is not shown',
      async () => {
        for (const spoil of [
          (id) => sql(`update auth.users set banned_until=now()+interval '1 day' where id='${id}'`),
          (id) => sql(`update public.profiles set status='deletion_pending' where id='${id}'`),
        ]) {
          const p = await pendingFor(true);
          const shown = async () =>
            ok(await joinList(h, owner, gym), 'list').some(
              (r) => r.requestId === p.request.requestId,
            );
          assert.equal(await shown(), true, 'positive control');
          spoil(p.user.id);
          assert.equal(await shown(), false);
        }
      },
    );
    await check(
      'staff roles: only owner and manager list and decide; front desk 403, a stranger and another gym 404, the requester cannot confirm themselves',
      async () => {
        const p = await pendingFor();
        for (const [who, user, status] of [
          ['desk', desk, 403],
          ['stranger', stranger, 404],
          ['other gym owner', otherOwner, 404],
          ['requester', p.user, 404],
        ]) {
          assert.equal((await joinList(h, user, gym)).status, status, `${who} list`);
          const out = await confirmJoin(h, user, gym, p.request.requestId, p.request.matchCode);
          assert.equal(out.status, status, `${who} confirm: ${brief(out)}`);
          assert.equal(
            (await declineJoin(h, user, gym, p.request.requestId)).status,
            status,
            `${who} decline`,
          );
        }
        stays(p.invite.member.id);
        sql(
          `insert into public.gym_roles(gym_id,user_id,role) values('${gym}','${p.user.id}','manager')`,
        );
        const self = await confirmJoin(h, p.user, gym, p.request.requestId, p.request.matchCode);
        assert.equal(self.status, 403, brief(self));
        assert.equal(self.data.hint, 'self_confirmation');
        stays(p.invite.member.id);
        sql(
          `update public.gym_roles set revoked_at=now() where gym_id='${gym}' and user_id='${p.user.id}'`,
        );
        assert.equal(ok(await joinList(h, manager, gym), 'positive control').length > 0, true);
      },
    );
    await check(
      'staff scope: a request of another gym cannot be confirmed by naming your own gym',
      async () => {
        const p = await pendingFor();
        const otherGym = gyms[1];
        const out = await confirmJoin(
          h,
          otherOwner,
          otherGym,
          p.request.requestId,
          p.request.matchCode,
        );
        assert.equal(out.status, 404, brief(out));
        stays(p.invite.member.id);
      },
    );

    // ------------------------------------------------------------------ confirm
    await check(
      'confirm: a wrong code links nothing; a replayed command is counted once; the fifth wrong code closes the request and kills the invite',
      async () => {
        const p = await pendingFor();
        const wrong = otherCode(p.request.matchCode);
        const id = randomUUID();
        const one = ok(
          await confirmJoin(h, owner, gym, p.request.requestId, wrong, id),
          'wrong code',
        );
        assert.deepEqual(one, { status: 'code_mismatch', attemptsLeft: 4 });
        const replay = ok(
          await confirmJoin(h, owner, gym, p.request.requestId, wrong, id),
          'replay',
        );
        assert.deepEqual(replay, one);
        for (const [who, user, code] of [
          ['another code', owner, p.request.matchCode],
          ['another staff member', manager, wrong],
        ]) {
          const reused = await confirmJoin(h, user, gym, p.request.requestId, code, id);
          assert.equal(reused.status, 400, `${who}: ${brief(reused)}`);
          assert.equal(reused.data.code, '22023', who);
        }
        assert.match(requestRow(p.request.requestId), /\|1$/);
        stays(p.invite.member.id);
        for (const left of [3, 2, 1, 0]) {
          const out = ok(await confirmJoin(h, owner, gym, p.request.requestId, wrong), 'wrong');
          assert.equal(out.attemptsLeft, left);
        }
        assert.equal(requestRow(p.request.requestId), 'declined|code_attempts||5');
        assert.equal(inviteStatus(p.invite.inviteId), 'revoked');
        conflict(
          await confirmJoin(h, owner, gym, p.request.requestId, p.request.matchCode),
          'request_closed',
        );
        stays(p.invite.member.id);
      },
    );
    let done;
    await check(
      'confirm: the right code links the row once, consumes the invite and gives the member a card with the link date and accepted notice',
      async () => {
        const p = await pendingFor(true);
        const id = randomUUID();
        const out = ok(
          await confirmJoin(h, manager, gym, p.request.requestId, p.request.matchCode, id),
          'confirm',
        );
        assert.deepEqual(out, {
          status: 'linked',
          requestId: p.request.requestId,
          memberId: p.invite.member.id,
        });
        assert.equal(linked(p.invite.member.id), p.user.id);
        assert.equal(inviteStatus(p.invite.inviteId), 'claimed');
        const card = ok(await h.rpc('my_gym_card_v1', { p_gym: gym }, p.user.token), 'card');
        assert.ok(card.permissions.operationalLinkSince);
        assert.equal(card.permissions.noticeVersion, 'join-v1');
        assert.deepEqual(
          ok(await confirmJoin(h, manager, gym, p.request.requestId, p.request.matchCode, id), 'r'),
          out,
        );
        conflict(
          await confirmJoin(h, owner, gym, p.request.requestId, p.request.matchCode),
          'request_closed',
        );
        const again = ok(await requestJoin(h, p.user, p.invite.code), 'same account again');
        assert.equal(again.status, 'already_linked');
        const log = sql(
          `select coalesce((select string_agg(detail::text,' ') from public.gym_audit where gym_id='${gym}'),'')||coalesce((select string_agg(result::text,' ') from public.gym_commands where gym_id='${gym}'),'')||coalesce((select string_agg(row_to_json(e)::text,' ') from private.gym_link_events e where e.gym_id='${gym}'),'')`,
        );
        assert.equal(log.includes(p.user.email), false, 'the email was logged');
        assert.equal(log.includes(p.request.matchCode + '"'), false, 'the match code was logged');
        assert.equal(
          Number(
            sql(
              `select count(*) from public.gym_audit where gym_id='${gym}' and kind='join.confirmed'`,
            ),
          ) >= 1,
          true,
        );
        done = p;
      },
    );
    await check(
      'confirm: an expired request, a revoked invite, an archived row, a corrected register phone and a row or account linked meanwhile are refused',
      async () => {
        const cases = [
          [
            'request_expired',
            (p) =>
              sql(
                `update private.gym_join_requests set expires_at=now()-interval '1 second' where id='${p.request.requestId}'`,
              ),
          ],
          [
            'code_revoked',
            (p) =>
              sql(
                `update private.gym_invites set expires_at=now()-interval '1 second',created_at=now()-interval '8 days' where id='${p.invite.inviteId}'`,
              ),
          ],
          [
            'register_changed',
            (p) =>
              sql(
                `update public.gym_members set phone='${nextPhone()}' where id='${p.invite.member.id}'`,
              ),
          ],
          [
            'already_linked',
            (p) =>
              sql(
                `update public.gym_members set linked_user_id='${stranger.id}' where id='${p.invite.member.id}'`,
              ),
          ],
          [
            'duplicate_identity',
            async (p) => {
              const other = await addMember();
              sql(
                `update public.gym_members set linked_user_id='${p.user.id}' where id='${other.id}'`,
              );
            },
          ],
        ];
        for (const [hint, spoil] of cases) {
          const p = await pendingFor();
          await spoil(p);
          conflict(
            await confirmJoin(h, owner, gym, p.request.requestId, p.request.matchCode),
            hint,
          );
          assert.notEqual(linked(p.invite.member.id), p.user.id, hint);
          sql(
            `update public.gym_members set linked_user_id=null where gym_id='${gym}' and linked_user_id in ('${stranger.id}','${p.user.id}')`,
          );
        }
      },
    );
    await check(
      'confirm: a requester who is banned, deleting their account or no longer adult is refused without saying why',
      async () => {
        const cases = [
          (id) => sql(`update auth.users set banned_until=now()+interval '1 day' where id='${id}'`),
          (id) => sql(`update public.profiles set status='disabled' where id='${id}'`),
          (id) => sql(`update public.profiles set status='deletion_pending' where id='${id}'`),
          (id) =>
            sql(`update public.profiles set date_of_birth='${yearsAgo(15)}' where id='${id}'`),
        ];
        for (const spoil of cases) {
          const p = await pendingFor();
          spoil(p.user.id);
          conflict(
            await confirmJoin(h, owner, gym, p.request.requestId, p.request.matchCode),
            'account_unavailable',
          );
          stays(p.invite.member.id);
        }
      },
    );
    await check(
      'confirm: a request made before the gym was offboarded cannot be confirmed afterwards',
      async () => {
        const owner3 = await make('join-owner3');
        const closing = await createGym(h, owner3, gyms);
        const p = await pendingFor(false, { gymId: closing, by: owner3 });
        sql(`update public.gyms set offboarded_at=now() where id='${closing}'`);
        const out = await confirmJoin(h, owner3, closing, p.request.requestId, p.request.matchCode);
        assert.equal(out.status, 423, brief(out));
        stays(p.invite.member.id);
        assert.match(requestRow(p.request.requestId), /^cancelled\|/);
      },
    );
    await check(
      'confirm: a manager cannot confirm while another command changes the row; confirm and revoke in parallel leave one consistent outcome',
      async () => {
        const p = await pendingFor();
        const [confirmed, revoked] = await Promise.all([
          confirmJoin(h, owner, gym, p.request.requestId, p.request.matchCode),
          inviteCmd(h, manager, gym, 'invite.revoke', { inviteId: p.invite.inviteId }),
        ]);
        const isLinked = linked(p.invite.member.id) === p.user.id;
        assert.equal(confirmed.ok, isLinked);
        assert.equal(revoked.ok, !isLinked);
        assert.equal(inviteStatus(p.invite.inviteId), isLinked ? 'claimed' : 'revoked');
      },
    );
    await check(
      'races: confirm racing a verified-phone claim links exactly one account; two confirms of one request link it once',
      async () => {
        const phone = nextPhone();
        const p = await pendingFor(false, { phone });
        const rightful = await adminPhoneAccount(h, notices, { phone });
        const [confirmed, claimed] = await Promise.all([
          confirmJoin(h, owner, gym, p.request.requestId, p.request.matchCode),
          claim(h, rightful, p.invite.code),
        ]);
        const holder = linked(p.invite.member.id);
        assert.equal([p.user.id, rightful.id].includes(holder), true, 'exactly one is linked');
        assert.equal(confirmed.ok, holder === p.user.id);
        assert.equal(claimed.data.status === 'linked', holder === rightful.id);
        const q = await pendingFor();
        const outs = await Promise.all(
          [owner, manager].map((who) =>
            confirmJoin(h, who, gym, q.request.requestId, q.request.matchCode),
          ),
        );
        assert.deepEqual(outs.map((o) => o.ok).sort(), [false, true]);
        assert.equal(linked(q.invite.member.id), q.user.id);
      },
    );
    await check(
      'phone route wins: a verified-phone claim on a row with a pending request links the phone owner and closes the request',
      async () => {
        const phone = nextPhone();
        const p = await pendingFor(false, { phone });
        const rightful = await adminPhoneAccount(h, notices, { phone });
        assert.equal(ok(await claim(h, rightful, p.invite.code), 'claim').status, 'linked');
        assert.equal(requestRow(p.request.requestId), 'cancelled|claimed_by_phone||0');
        conflict(
          await confirmJoin(h, owner, gym, p.request.requestId, p.request.matchCode),
          'request_closed',
        );
        assert.equal(linked(p.invite.member.id), rightful.id);
      },
    );

    // ------------------------------------------------------------------ decline, withdraw, voiding
    await check(
      'decline: the invite is revoked so the code is dead, the member sees declined and the gym can invite again at once',
      async () => {
        const p = await pendingFor();
        const out = ok(await declineJoin(h, manager, gym, p.request.requestId), 'decline');
        assert.deepEqual(out, { status: 'declined', requestId: p.request.requestId });
        assert.equal(inviteStatus(p.invite.inviteId), 'revoked');
        assert.equal(ok(await joinStatus(h, p.user), 'status')[0].status, 'declined');
        assert.equal(ok(await joinStatus(h, p.user), 'status')[0].matchCode, null);
        await refused(p.user, p.invite, 'invalid', 'declined code');
        assert.equal(
          ok(await invitePreview(h, owner, gym, p.invite.member.id), 'preview').eligible,
          true,
        );
        stays(p.invite.member.id);
      },
    );
    await check(
      'withdraw: only the requester can withdraw; the code stays usable by the rightful person',
      async () => {
        const p = await pendingFor();
        const other = await make('join-nosy');
        const no = await joinWithdraw(h, other, p.request.requestId);
        assert.equal(no.status, 404, brief(no));
        assert.match(requestRow(p.request.requestId), /^pending\|/);
        assert.deepEqual(ok(await joinWithdraw(h, p.user, p.request.requestId), 'withdraw'), {
          requestId: p.request.requestId,
          status: 'withdrawn',
        });
        assert.equal(requestRow(p.request.requestId), 'withdrawn|||0');
        assert.equal((await asked(other, p.invite)).status, 'requested');
      },
    );
    await check(
      'voiding: revoking or replacing the invite and archiving the row close the pending request and drop its match code',
      async () => {
        const a = await pendingFor();
        ok(await inviteCmd(h, owner, gym, 'invite.revoke', { inviteId: a.invite.inviteId }), 'rv');
        assert.equal(requestRow(a.request.requestId), 'cancelled|code_revoked||0');
        const b = await pendingFor();
        sql(
          `update private.gym_invites set created_at=now()-interval '2 days' where id='${b.invite.inviteId}'`,
        );
        await sendInvite(h, sql, owner, gym, b.invite.member.id);
        assert.match(requestRow(b.request.requestId), /^cancelled\|/);
        const c = await pendingFor();
        ok(
          await gymCmd(h, owner, gym, 'member.archive', {
            memberId: c.invite.member.id,
            expectedRevision: await revision(h, c.invite.member.id),
            archived: true,
          }),
          'archive',
        );
        assert.equal(requestRow(c.request.requestId), 'cancelled|member_archived||0');
      },
    );

    // ------------------------------------------------------------------ status and unlink
    await check(
      'status: an account sees only its own requests with pinned keys, and the match code only while pending',
      async () => {
        const p = await pendingFor();
        const out = ok(await joinStatus(h, p.user), 'status');
        assert.equal(out.length, 1);
        assert.deepEqual(Object.keys(out[0]).sort(), STATUS_KEYS);
        assert.equal(out[0].matchCode, p.request.matchCode);
        assert.equal(out[0].status, 'pending');
        sql(
          `update private.gym_join_requests set expires_at=now()-interval '1 second' where id='${p.request.requestId}'`,
        );
        const late = ok(await joinStatus(h, p.user), 'status');
        assert.equal(late[0].status, 'expired');
        assert.equal(late[0].matchCode, null);
        const listed = ok(await joinList(h, owner, gym), 'list');
        assert.equal(
          listed.some((r) => r.requestId === p.request.requestId),
          false,
          'an expired request is still listed to staff',
        );
        assert.deepEqual(ok(await joinStatus(h, stranger), 'stranger'), []);
      },
    );
    await check(
      'unlink: owner or manager removes a wrong link with the current revision; access ends at once and the used code cannot link again',
      async () => {
        const memberId = done.invite.member.id;
        const stale = await revision(h, memberId);
        const out = (user, rev) =>
          joinCmd(h, user, gym, 'member.unlink', { memberId, expectedRevision: rev });
        assert.equal((await out(desk, stale)).status, 403);
        assert.equal((await out(stranger, stale)).status, 404);
        assert.equal((await out(done.user, stale)).status, 403, 'the linked member is not staff');
        const across = await joinCmd(h, otherOwner, gyms[1], 'member.unlink', {
          memberId,
          expectedRevision: stale,
        });
        assert.equal(across.status, 404, `another gym's owner: ${brief(across)}`);
        conflict(await out(owner, stale - 1), 'register_changed');
        assert.equal(linked(memberId), done.user.id);
        assert.deepEqual(ok(await out(manager, stale), 'unlink'), {
          status: 'unlinked',
          memberId,
        });
        stays(memberId);
        assert.equal(
          (await h.rpc('my_gym_card_v1', { p_gym: gym }, done.user.token)).status,
          404,
          'the card is gone',
        );
        await refused(done.user, done.invite, 'invalid', 'used code');
        assert.equal(ok(await claim(h, done.user, done.invite.code), 'claim').status, 'rejected');
        conflict(await out(owner, await revision(h, memberId)), 'not_linked');
        const fresh = await sendInvite(h, sql, owner, gym, memberId);
        assert.equal((await asked(done.user, fresh)).status, 'requested');
      },
    );
    await check(
      'grants: anonymous cannot call any join route, the private table is not readable and no helper is executable',
      async () => {
        for (const [name, body] of [
          ['gym_join_request_v1', { p_token: 'x', p_notice: 'v', p_share_email: false }],
          ['gym_join_status_v1', {}],
          ['gym_join_withdraw_v1', { p_request: randomUUID() }],
          ['gym_join_requests_v1', { p_gym: gym }],
          ['gym_join_command_v1', { p_command: {} }],
        ]) {
          const out = await h.call(`/rest/v1/rpc/${name}`, { method: 'POST', body });
          assert.equal([401, 403].includes(out.status), true, `${name}: ${brief(out)}`);
        }
        for (const role of ['anon', 'authenticated']) {
          assert.equal(
            sql(
              `select count(*) from information_schema.role_table_grants where table_name='gym_join_requests' and grantee='${role}'`,
            ),
            '0',
          );
          assert.equal(
            sql(
              `select coalesce(string_agg(p.proname,',' order by 1),'') from pg_proc p where p.pronamespace='private'::regnamespace and p.proname like 'gym\\_join\\_%' and has_function_privilege('${role}',p.oid,'execute') and p.proname not in (${role === 'anon' ? "''" : "'gym_join_request','gym_join_status','gym_join_withdraw','gym_join_requests_list','gym_join_command'"})`,
            ),
            '',
          );
        }
        assert.equal(
          sql(
            `select relrowsecurity from pg_class where oid='private.gym_join_requests'::regclass`,
          ),
          't',
        );
      },
    );
    await check(
      'erasure: the request rows are registered to be purged with the account and the purge removes them',
      async () => {
        assert.equal(
          sql(
            `select owner_column||'|'||erase from private.personal_entities where relation='private.gym_join_requests'`,
          ),
          'user_id|purge',
        );
        const p = await pendingFor();
        sql(`select private.erasure_purge_rows('${p.user.id}')`);
        assert.equal(rows(`where user_id='${p.user.id}'`), 0);
      },
    );
    await check(
      'privacy: a confirmed link gives no staff role any personal record or profile of the member',
      async () => {
        const p = await pendingFor(true);
        ok(await confirmJoin(h, owner, gym, p.request.requestId, p.request.matchCode), 'confirm');
        assert.equal(linked(p.invite.member.id), p.user.id, 'the link exists');
        sql(
          `set session_replication_role=replica;
           insert into public.body_entries(id,owner_id,measured_at,local_date,timezone,weight_kg) values(gen_random_uuid(),'${p.user.id}',now(),current_date,'Asia/Kolkata',71.5);
           insert into public.workout_sessions(id,owner_id,name,started_at,local_date,timezone,status,instances) values(gen_random_uuid(),'${p.user.id}','Private session',now(),current_date,'Asia/Kolkata','completed','[]');
           insert into public.meal_items(id,owner_id,label,quantity,unit,category,consumed_at,local_date,timezone,source,kcal) values(gen_random_uuid(),'${p.user.id}','Private meal',1,'g','snack',now(),current_date,'Asia/Kolkata','manual',100);`,
        );
        for (const staff of [owner, manager, desk])
          for (const table of ['profiles', 'body_entries', 'meal_items', 'workout_sessions']) {
            const column = table === 'profiles' ? 'id' : 'owner_id';
            const out = await h.call(`/rest/v1/${table}?${column}=eq.${p.user.id}`, {
              token: staff.token,
            });
            assert.deepEqual(out.data, [], `${table} leaked`);
          }
        // Positive control: the records exist and their owner reads them.
        for (const table of ['profiles', 'body_entries', 'meal_items', 'workout_sessions']) {
          const column = table === 'profiles' ? 'id' : 'owner_id';
          const mine = await h.call(`/rest/v1/${table}?${column}=eq.${p.user.id}`, {
            token: p.user.token,
          });
          assert.equal(mine.data.length, 1, `${table}: positive control`);
        }
      },
    );
  } finally {
    await purgeGyms(h, gyms, options);
  }
}

export const main = (options) => runSuite('gym join', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
