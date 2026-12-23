import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { invokedDirectly } from './local-stack.mjs';
import { runSuite } from './identity-harness.mjs';
import {
  activeAccount,
  createGym,
  grantRole,
  noticeVersions,
  ok,
  purgeGyms,
} from './gym-fixtures.mjs';
import { nextPhone } from './g17-fixtures.mjs';
import { sqlOn } from './g18-fixtures.mjs';
import { daysPlan } from './g19-fixtures.mjs';
import {
  day,
  keys,
  memberCmd,
  myReferralsOf,
  player,
  referralCmd,
  referralsOf,
  refused,
  termFor,
} from './g22-fixtures.mjs';

// G22.api, part 3: referrals (PRD 17). A referral stores no phone and no name: it points at the register row the desk already made
// under the gym's notice, and its stage (lead, joined, linked) is read from that row. Written BEFORE the migrations (red first): see
// docs/evidence/G22.api/red.txt.

const CODE = /^[A-HJ-NP-Z2-9]{10}$/;

export async function suite({ h, check, options }) {
  const notices = await noticeVersions(h);
  const gyms = [];
  const sql = sqlOn(options);
  try {
    const make = (label) => activeAccount(h, label, notices);
    const [owner, manager, desk, stranger] = await Promise.all(
      ['owner', 'manager', 'desk', 'stranger'].map(make),
    );
    const newGym = async () => {
      const gym = await createGym(h, owner, gyms);
      await grantRole(h, gym, manager, 'manager');
      await grantRole(h, gym, desk, 'front_desk');
      return { gym, plan: await daysPlan(h, owner, gym, 200) };
    };
    const main = await newGym();
    const gym = main.gym;
    const add = (opts = {}, g = main) =>
      player(h, sql, owner, g.gym, notices, { plan: g.plan, ...opts });
    const codeOf = async (p, g = gym) =>
      ok(await memberCmd(h, p.user, g, 'referral.code'), 'referral.code').code;
    /** A register row the desk just made: not linked, and with a term only when asked. */
    const lead = (opts = {}, g = main) => add({ link: false, startsOn: null, ...opts }, g);
    const record = (who, code, memberId, g = gym, referralId = randomUUID()) =>
      referralCmd(h, who, g, 'referral.record', { referralId, code, memberId });
    const listed = async (g = gym) => ok(await referralsOf(h, owner, g), 'referrals').referrals;
    const mine = async (p, g = gym) => ok(await myReferralsOf(h, p.user, g), 'mine');

    await check(
      'a linked adult with a current membership gets one live code; anyone else is refused',
      async () => {
        const p = await add();
        const first = ok(await memberCmd(h, p.user, gym, 'referral.code'), 'code');
        assert.deepEqual(keys(first), ['code', 'created']);
        assert.match(first.code, CODE);
        assert.equal(first.created, true);
        const again = ok(await memberCmd(h, p.user, gym, 'referral.code'), 'code again');
        assert.deepEqual(again, { code: first.code, created: false });
        assert.equal((await mine(p)).code, first.code);
        refused(
          await memberCmd(h, owner, gym, 'referral.code'),
          404,
          /Gym record not found/,
          'an owner who is not a linked member',
        );
        const lapsed = await add({ startsOn: null });
        refused(
          await memberCmd(h, lapsed.user, gym, 'referral.code'),
          422,
          'not_eligible',
          'no membership',
        );
        const minor = await add();
        sql(
          `update public.profiles set date_of_birth=current_date-interval '16 years' where id='${minor.user.id}'`,
        );
        refused(await memberCmd(h, minor.user, gym, 'referral.code'), 422, 'not_adult', 'minor');
        const unknown = await add();
        sql(`update public.gym_members set age_status='unknown' where id='${unknown.memberId}'`);
        refused(await memberCmd(h, unknown.user, gym, 'referral.code'), 422, 'not_adult', 'age');
        const gone = await add();
        sql(`update public.gym_members set archived=true where id='${gone.memberId}'`);
        refused(await memberCmd(h, gone.user, gym, 'referral.code'), 422, 'archived', 'archived');
      },
    );

    await check(
      'lead, joined and linked are read from the register row; the referrer sees counts only and the owner no phone, name or payout',
      async () => {
        const g = await newGym();
        const p = await add({ registerName: 'Referrer SENTINEL-REG' }, g);
        const code = await codeOf(p, g.gym);
        const friend = await lead({ registerName: 'Friend SENTINEL-REG', phone: true }, g);
        const referralId = randomUUID();
        const out = ok(await record(desk, code, friend.memberId, g.gym, referralId), 'record');
        assert.deepEqual(out, { referralId, memberId: friend.memberId, stage: 'lead' });
        const counts = async () => (await mine(p, g.gym)).counts;
        assert.deepEqual(await counts(), { lead: 1, joined: 0, linked: 0 });
        await termFor(h, owner, g.gym, friend.memberId, g.plan, day(0));
        assert.deepEqual(await counts(), { lead: 0, joined: 1, linked: 0 });
        let entry = (await listed(g.gym))[0];
        assert.equal(entry.stage, 'joined');
        assert.notEqual(entry.joinedAt, null);
        const account = await activeAccount(h, 'friend', notices);
        sql(
          `update public.gym_members set linked_user_id='${account.id}' where id='${friend.memberId}'`,
        );
        assert.deepEqual(await counts(), { lead: 0, joined: 0, linked: 1 });
        entry = (await listed(g.gym))[0];
        assert.equal(entry.stage, 'linked');
        assert.deepEqual(keys(entry), [
          'id',
          'joinedAt',
          'linkedAt',
          'memberId',
          'recordedAt',
          'referrerMemberId',
          'stage',
          'voided',
        ]);
        assert.equal(entry.referrerMemberId, p.memberId);
        assert.equal(entry.memberId, friend.memberId);
        assert.equal(entry.voided, false);
        const own = await mine(p, g.gym);
        assert.deepEqual(keys(own), ['code', 'counts']);
        const everything = JSON.stringify([own, await listed(g.gym), out]);
        for (const needle of ['SENTINEL', friend.phone, 'payout', 'reward', 'amount', 'phone'])
          assert.equal(everything.includes(needle), false, `answers hold ${needle.slice(0, 4)}`);
        assert.equal(
          sql(
            `select count(*) from information_schema.columns where table_schema='private' and table_name in ('gym_referrals','gym_referral_codes','gym_referral_corrections') and column_name ~* '(phone|email|name|amount|payout)'`,
          ),
          '0',
          'no column can hold one either',
        );
        refused(
          await referralCmd(h, desk, g.gym, 'referral.record', {
            referralId: randomUUID(),
            code,
            memberId: friend.memberId,
            phone: nextPhone(),
          }),
          422,
          'invalid_input',
          'a phone in the payload',
        );
      },
    );

    await check(
      'self-referral is refused by register row, by phone and by account email; another person is accepted',
      async () => {
        const p = await add({ phone: true });
        const code = await codeOf(p);
        refused(await record(owner, code, p.memberId), 422, 'self_referral', 'own row');
        const samePhone = await lead();
        sql(`update public.gym_members set phone='${p.phone}' where id='${samePhone.memberId}'`);
        refused(await record(owner, code, samePhone.memberId), 422, 'self_referral', 'phone');
        const email = sql(`select email from auth.users where id='${p.user.id}'`);
        const sameEmail = await lead();
        sql(
          `update public.gym_members set email='${email.toUpperCase()}' where id='${sameEmail.memberId}'`,
        );
        refused(await record(owner, code, sameEmail.memberId), 422, 'self_referral', 'email');
        const bare = await add();
        refused(
          await record(owner, await codeOf(bare), bare.memberId),
          422,
          'self_referral',
          'own row with no phone or email on the register',
        );
        const friend = await lead({ phone: true });
        ok(await record(owner, code, friend.memberId), 'positive control');
      },
    );

    await check(
      'the earliest valid code wins: a second attribution is refused, and so is a person who was already a member',
      async () => {
        const already = await add({ link: false });
        const a = await add();
        const b = await add();
        const first = await codeOf(a);
        const second = await codeOf(b);
        refused(await record(owner, first, already.memberId), 422, 'already_member', 'member');
        const friend = await lead();
        ok(await record(owner, first, friend.memberId), 'first');
        refused(
          await record(owner, second, friend.memberId),
          422,
          'already_attributed',
          'another code',
        );
        refused(
          await record(owner, first, friend.memberId),
          422,
          'already_attributed',
          'the same code again',
        );
        const entry = (await listed()).find((r) => r.memberId === friend.memberId);
        assert.equal(entry.referrerMemberId, a.memberId);
        assert.equal((await mine(b)).counts.lead, 0);
        assert.match(
          sql.fails(
            `insert into private.gym_referrals(id,gym_id,referrer_member_id,code,member_id,recorded_by) values(gen_random_uuid(),'${gym}','${b.memberId}','${second}','${friend.memberId}','${owner.id}')`,
          ),
          /gym_referrals_one_live/,
          'the database holds one live attribution per person',
        );
      },
    );

    await check(
      'a code expires and is revoked with the gym relationship, and past attributions stay',
      async () => {
        const g = await newGym();
        const other = await newGym();
        const elsewhere = await codeOf(await add({}, other), other.gym);
        const make = async () => {
          const p = await add({}, g);
          return { ...p, code: await codeOf(p, g.gym) };
        };
        const attempt = async (code) => record(owner, code, (await lead({}, g)).memberId, g.gym);
        const [revoked, expired, unlinked, archived] = [
          await make(),
          await make(),
          await make(),
          await make(),
        ];
        ok(await attempt(revoked.code), 'positive control before');
        refused(await attempt(elsewhere), 422, 'code_unknown', 'another gym');
        refused(await attempt('ZZZZZZZZZZ'), 422, 'code_unknown', 'never issued');
        ok(await memberCmd(h, revoked.user, g.gym, 'referral.code.revoke'), 'revoke');
        refused(await attempt(revoked.code), 422, 'code_revoked', 'revoked by the member');
        assert.equal((await mine(revoked, g.gym)).code, null);
        assert.equal((await mine(revoked, g.gym)).counts.lead, 1, 'the past attribution stays');
        const fresh = await codeOf(revoked, g.gym);
        assert.notEqual(fresh, revoked.code);
        ok(await attempt(fresh), 'a new code works');
        sql(
          `set session_replication_role=replica; update public.gym_memberships set starts_on='${day(-90)}',ends_on='${day(0)}' where member_id='${expired.memberId}'; set session_replication_role=origin`,
        );
        refused(await attempt(expired.code), 422, 'code_expired', 'membership ended');
        const young = await make();
        sql(
          `update public.profiles set date_of_birth=current_date-interval '16 years' where id='${young.user.id}'`,
        );
        refused(
          await attempt(young.code),
          422,
          'code_expired',
          'the referrer is found to be a minor',
        );
        ok(await memberCmd(h, unlinked.user, g.gym, 'referral.code.revoke'), 'noop control');
        const again = await codeOf(unlinked, g.gym);
        ok(await h.rpc('gym_unlink_v1', { p_gym: g.gym }, unlinked.user.token), 'unlink');
        refused(await attempt(again), 422, 'code_revoked', 'unlinked');
        sql(`update public.gym_members set archived=true where id='${archived.memberId}'`);
        refused(await attempt(archived.code), 422, 'code_revoked', 'archived');
      },
    );

    await check(
      'owner-reviewed correction: void or reassign with a fixed reason, audited; a front desk records but cannot correct',
      async () => {
        const g = await newGym();
        const a = await add({}, g);
        const b = await add({}, g);
        const first = await codeOf(a, g.gym);
        const second = await codeOf(b, g.gym);
        const friend = await lead({}, g);
        const referralId = randomUUID();
        ok(await record(desk, first, friend.memberId, g.gym, referralId), 'desk records');
        const late = await add({}, g);
        const lateCode = await codeOf(late, g.gym);
        const replacementId = randomUUID();
        const reassign = {
          referralId,
          action: 'reassign',
          reason: 'wrong_code',
          code: second,
          replacementId,
        };
        const correct = (who, payload) => referralCmd(h, who, g.gym, 'referral.correct', payload);
        refused(await correct(desk, reassign), 403, /owner or a manager/, 'front desk');
        refused(await correct(b.user, reassign), 403, /staff role/, 'member');
        refused(await correct(stranger, reassign), 404, /Gym record not found/, 'stranger');
        refused(
          await correct(owner, { ...reassign, reason: 'Ravi says so' }),
          422,
          'invalid_input',
          'free text',
        );
        refused(
          await correct(owner, { ...reassign, code: lateCode }),
          422,
          'code_unknown',
          'a code made after the attribution',
        );
        const out = ok(await correct(manager, reassign), 'reassign');
        assert.deepEqual(out, { referralId, action: 'reassign', replacementId });
        const rows = await listed(g.gym);
        assert.equal(rows.find((r) => r.id === referralId).voided, true);
        const replaced = rows.find((r) => r.id === replacementId);
        assert.equal(replaced.referrerMemberId, b.memberId);
        assert.equal(replaced.voided, false);
        assert.equal((await mine(a, g.gym)).counts.lead, 0);
        assert.equal((await mine(b, g.gym)).counts.lead, 1);
        refused(
          await correct(owner, { referralId, action: 'void', reason: 'duplicate' }),
          422,
          'referral_voided',
          'twice',
        );
        const voided = ok(
          await correct(owner, {
            referralId: replacementId,
            action: 'void',
            reason: 'not_authorised',
          }),
          'void',
        );
        assert.deepEqual(voided, {
          referralId: replacementId,
          action: 'void',
          replacementId: null,
        });
        assert.equal((await mine(b, g.gym)).counts.lead, 0);
        ok(await record(owner, lateCode, friend.memberId, g.gym), 'attribution free again');
        assert.equal(
          sql(
            `select count(*) from public.gym_audit where gym_id='${g.gym}' and kind='referral.correct'`,
          ),
          '2',
        );
        assert.match(
          sql.fails(
            `delete from private.gym_referral_corrections where referral_id='${referralId}'`,
          ),
          /append-only/,
        );
      },
    );

    await check(
      'a referral row only ends, once: no code is revived and no attribution re-pointed or deleted',
      async () => {
        const g = await newGym();
        const a = await add({}, g);
        const b = await add({}, g);
        const code = await codeOf(a, g.gym);
        const friend = await lead({}, g);
        const referralId = randomUUID();
        ok(await record(owner, code, friend.memberId, g.gym, referralId), 'record');
        assert.match(
          sql.fails(
            `insert into private.gym_referral_codes(code,gym_id,member_id) values('ZZZZZZZZZZ','${g.gym}','${a.memberId}')`,
          ),
          /gym_referral_codes_one_live/,
          'the database holds one live code per member',
        );
        ok(await memberCmd(h, a.user, g.gym, 'referral.code.revoke'), 'revoke');
        const only = /changes only by ending it|are not deleted/;
        for (const change of [
          `update private.gym_referral_codes set revoked_at=null,revoked_reason=null where code='${code}'`,
          `update private.gym_referral_codes set member_id='${b.memberId}' where code='${code}'`,
          `delete from private.gym_referral_codes where code='${code}'`,
          `update private.gym_referrals set referrer_member_id='${b.memberId}' where id='${referralId}'`,
          `delete from private.gym_referrals where id='${referralId}'`,
        ])
          assert.match(sql.fails(change), only, change);
      },
    );

    await check(
      'a referral command is answered again only to the same actor with the same payload, and ids of another gym are not found',
      async () => {
        const g = await newGym();
        const other = await newGym();
        const a = await add({}, g);
        const code = await codeOf(a, g.gym);
        const friend = await lead({}, g);
        const second = await lead({}, g);
        const referralId = randomUUID();
        const commandId = randomUUID();
        const payload = { referralId, code, memberId: friend.memberId };
        const send = (who, body, id) => referralCmd(h, who, g.gym, 'referral.record', body, id);
        const first = ok(await send(desk, payload, commandId), 'record');
        assert.deepEqual(ok(await send(desk, payload, commandId), 'replay'), first);
        refused(
          await send(desk, { ...payload, memberId: second.memberId }, commandId),
          400,
          '22023',
          'another payload',
        );
        refused(await send(manager, payload, commandId), 400, '22023', 'another actor');
        refused(
          await send(desk, { ...payload, memberId: second.memberId }),
          422,
          'referral_exists',
          'a taken referral id',
        );
        const theirs = await add({}, other);
        const theirCode = await codeOf(theirs, other.gym);
        const theirLead = await lead({}, other);
        const theirId = randomUUID();
        ok(await record(owner, theirCode, theirLead.memberId, other.gym, theirId), 'their record');
        refused(
          await record(owner, code, theirLead.memberId, g.gym),
          404,
          /Member not found/,
          "another gym's register row",
        );
        refused(
          await record(owner, code, second.memberId, g.gym, theirId),
          404,
          /Gym record not found/,
          "another gym's referral id",
        );
        refused(
          await referralCmd(h, owner, g.gym, 'referral.correct', {
            referralId: theirId,
            action: 'void',
            reason: 'duplicate',
          }),
          404,
          /Referral not found/,
          "correcting another gym's referral",
        );
        refused(
          await referralCmd(h, owner, g.gym, 'referral.correct', {
            referralId,
            action: 'reassign',
            reason: 'wrong_code',
            code,
            replacementId: theirId,
          }),
          404,
          /Gym record not found/,
          "another gym's replacement id",
        );
      },
    );

    await check(
      'an archived row or an old member is not attributed, a reassignment is checked like a new one, and a lapsed code is not shown',
      async () => {
        const g = await newGym();
        const a = await add({}, g);
        const b = await add({ phone: true }, g);
        const code = await codeOf(a, g.gym);
        const other = await codeOf(b, g.gym);
        const archived = await lead({}, g);
        sql(`update public.gym_members set archived=true where id='${archived.memberId}'`);
        refused(await record(owner, code, archived.memberId, g.gym), 422, 'archived', 'archived');
        const imported = await lead({}, g);
        await termFor(h, owner, g.gym, imported.memberId, g.plan, day(-30));
        refused(
          await record(owner, code, imported.memberId, g.gym),
          422,
          'already_member',
          'a term that started before the code, entered after it',
        );
        const friend = await lead({}, g);
        const referralId = randomUUID();
        ok(await record(owner, code, friend.memberId, g.gym, referralId), 'record');
        sql(`update public.gym_members set phone='${b.phone}' where id='${friend.memberId}'`);
        refused(
          await referralCmd(h, owner, g.gym, 'referral.correct', {
            referralId,
            action: 'reassign',
            reason: 'wrong_code',
            code: other,
            replacementId: randomUUID(),
          }),
          422,
          'self_referral',
          'reassigned to the person themselves',
        );
        assert.equal(
          (await listed(g.gym)).find((x) => x.id === referralId).voided,
          false,
          'a refused reassignment voids nothing',
        );
        sql(
          `set session_replication_role=replica; update public.gym_memberships set starts_on='${day(-90)}',ends_on='${day(0)}' where member_id='${a.memberId}'; set session_replication_role=origin`,
        );
        assert.equal((await mine(a, g.gym)).code, null, 'a lapsed code is not offered');
      },
    );

    await check(
      'only owner and manager read the referral list; a front desk and a member are refused and a stranger learns nothing',
      async () => {
        ok(await referralsOf(h, owner, gym), 'owner');
        ok(await referralsOf(h, manager, gym), 'manager');
        const p = await add();
        refused(await referralsOf(h, desk, gym), 403, /owner or a manager/, 'front desk');
        refused(await referralsOf(h, p.user, gym), 403, /owner or a manager/, 'member');
        refused(await referralsOf(h, stranger, gym), 404, /Gym record not found/, 'stranger');
        refused(await myReferralsOf(h, owner, gym), 404, /Gym record not found/, 'mine: owner');
      },
    );

    await check(
      'an offboarded gym takes no new code or attribution, and a member can still revoke',
      async () => {
        const g = await newGym();
        const p = await add({}, g);
        const code = await codeOf(p, g.gym);
        const q = await add({}, g);
        const friend = await lead({}, g);
        sql(
          `set session_replication_role=replica; update public.gyms set offboarded_at=now() where id='${g.gym}'; set session_replication_role=origin`,
        );
        refused(await memberCmd(h, q.user, g.gym, 'referral.code'), 423, 'PT423', 'new code');
        refused(await record(owner, code, friend.memberId, g.gym), 423, 'PT423', 'record');
        ok(await memberCmd(h, p.user, g.gym, 'referral.code.revoke'), 'revoke');
      },
    );
  } finally {
    const problems = await purgeGyms(h, gyms, options);
    assert.deepEqual(problems, []);
  }
}

if (invokedDirectly(import.meta.url))
  process.exitCode = await runSuite('verify-gym-referrals', suite, {
    projectDir: process.argv[2],
    expectedApiUrl: process.argv[3],
  });
