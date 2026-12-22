import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { invokedDirectly } from './local-stack.mjs';
import { runSuite } from './identity-harness.mjs';
import {
  activeAccount,
  createGym,
  freezeCmd,
  grantRole,
  gymCmd,
  noticeVersions,
  ok,
  purgeGyms,
} from './gym-fixtures.mjs';
import { sqlOn } from './g18-fixtures.mjs';
import { checkin, daysPlan, holdGymLock, hoursAgo } from './g19-fixtures.mjs';
import {
  at,
  challengeCmd,
  challengesOf,
  closeOpen,
  createChallenge,
  day,
  join,
  joinAt,
  keys,
  memberCmd,
  myReferralsOf,
  noonOn,
  player,
  referralCmd,
  referralsOf,
  refused,
  rowFor,
  standingsOf,
  streakOf,
  visitsOn,
} from './g22-fixtures.mjs';

// G22.api, part 4: privacy (PRD 16.1, 17; AC25). Each non-ranking case differs from a ranked control by that one fact only. Written
// BEFORE the migrations (red first): see docs/evidence/G22.api/red.txt.

const NEW_TABLES = [
  'gym_challenges',
  'gym_challenge_events',
  'gym_challenge_aliases',
  'gym_streak_tokens',
  'gym_streak_prefs',
  'gym_referral_codes',
  'gym_referrals',
  'gym_referral_corrections',
  'gym_member_commands',
];
const ROUTES = [
  'gym_challenge_command_v1(jsonb)',
  'gym_challenge_member_v1(jsonb)',
  'gym_referral_command_v1(jsonb)',
  'gym_challenges_v1(uuid)',
  'gym_challenge_standings_v1(uuid,uuid)',
  'gym_my_streak_v1(uuid)',
  'gym_my_referrals_v1(uuid)',
  'gym_referrals_v1(uuid)',
];
const CLOCKED = [
  'private.challenge_standings(uuid,uuid,uuid,boolean,timestamptz)',
  'private.challenge_list(uuid,uuid,timestamptz)',
  'private.challenge_board(private.gym_challenges,text,timestamptz)',
  'private.challenge_counted_days(private.gym_challenges,uuid,timestamptz)',
  'private.participation_days(uuid,uuid,date,date)',
  'private.visit_adjustments(uuid,uuid,date,date)',
  'private.referral_code_state(uuid,text,timestamptz)',
  'private.streak_view(uuid,uuid,timestamptz)',
  'private.streak_freeze(uuid,uuid,date,timestamptz)',
];

export async function suite({ h, check, options }) {
  const notices = await noticeVersions(h);
  const gyms = [];
  const sql = sqlOn(options);
  const run = randomUUID().slice(0, 8);
  try {
    const make = (label) => activeAccount(h, label, notices);
    const [owner, manager, desk, stranger] = await Promise.all(
      ['owner', 'manager', 'desk', 'stranger'].map(make),
    );
    const gym = await createGym(h, owner, gyms);
    await grantRole(h, gym, manager, 'manager');
    await grantRole(h, gym, desk, 'front_desk');
    const plan = await daysPlan(h, owner, gym, 200);
    const add = (opts = {}) => player(h, sql, owner, gym, notices, { plan, ...opts });
    const challenge = () => {
      closeOpen(sql, gym, owner.id);
      return createChallenge(h, owner, gym, { startsOn: day(-20), endsOn: day(10) });
    };
    /** One ranked control beside each subject: joined at the same instant, with the same visit. */
    const pair = async (opts = {}) => {
      const c = await challenge();
      const subject = await add(opts);
      const control = await add();
      for (const p of [subject, control])
        await joinAt(h, sql, p, gym, c.challengeId, at(day(-15), '00:00'));
      return { c, subject, control };
    };
    const board = async (c) => ok(await standingsOf(h, owner, gym, c.challengeId), 'standings');
    const rankedCount = async (c, p) => rowFor(await board(c), p.memberId)?.count;
    const bothVisit = async (p, date = day(-3)) => {
      for (const q of p) await visitsOn(h, sql, owner, gym, q.memberId, [date]);
    };

    await check(
      'a minor never ranks: refused at opt-in, and removed if the account is one',
      async () => {
        const { c, subject, control } = await pair();
        await bothVisit([subject, control]);
        assert.equal(await rankedCount(c, subject), 1);
        sql(
          `update public.profiles set date_of_birth=current_date-interval '16 years' where id='${subject.user.id}'`,
        );
        assert.equal(await rankedCount(c, subject), undefined, 'the row is gone');
        assert.equal(await rankedCount(c, control), 1);
        assert.equal(ok(await standingsOf(h, subject.user, gym, c.challengeId), 'own').you, null);
        const other = await add();
        sql(
          `update public.profiles set date_of_birth=current_date-interval '16 years' where id='${other.user.id}'`,
        );
        refused(
          await memberCmd(h, other.user, gym, 'challenge.join', {
            challengeId: c.challengeId,
            noticeVersion: 'dev',
          }),
          422,
          'not_adult',
          'join',
        );
      },
    );

    await check(
      'an unknown age never ranks: refused at opt-in, and removed on correction',
      async () => {
        const { c, subject, control } = await pair();
        await bothVisit([subject, control]);
        sql(`update public.gym_members set age_status='unknown' where id='${subject.memberId}'`);
        assert.equal(await rankedCount(c, subject), undefined);
        assert.equal(await rankedCount(c, control), 1);
        const other = await add({ ageStatus: 'unknown' });
        refused(
          await memberCmd(h, other.user, gym, 'challenge.join', {
            challengeId: c.challengeId,
            noticeVersion: 'dev',
          }),
          422,
          'not_adult',
          'join',
        );
      },
    );

    await check("one account's unreadable time zone breaks nobody's reads", async () => {
      const { c, subject, control } = await pair();
      await bothVisit([subject, control]);
      sql(`update public.profiles set timezone='not/a zone' where id='${subject.user.id}'`);
      assert.equal(await rankedCount(c, subject), 1);
      ok(await challengesOf(h, owner, gym), 'list');
      ok(await standingsOf(h, control.user, gym, c.challengeId), 'another member');
      sql(`update public.profiles set timezone='Asia/Kolkata' where id='${subject.user.id}'`);
    });

    await check(
      'a request that waited behind the gym lock writes nothing for someone who has unlinked meanwhile',
      async () => {
        const c = await challenge();
        for (const [kind, payload] of [
          ['challenge.join', { challengeId: c.challengeId, noticeVersion: 'dev', alias: 'Owl' }],
          ['referral.code', {}],
        ]) {
          const p = await add();
          const lock = holdGymLock(options, gym, 4);
          await lock.ready;
          const waiting = memberCmd(h, p.user, gym, kind, payload);
          await new Promise((resolve) => setTimeout(resolve, 1500));
          ok(await h.rpc('gym_unlink_v1', { p_gym: gym }, p.user.token), 'unlink');
          refused(await waiting, 404, /Gym record not found/, `${kind} after the unlink`);
          await lock.done;
          for (const table of [
            'gym_challenge_events',
            'gym_challenge_aliases',
            'gym_referral_codes',
          ])
            assert.equal(
              sql(`select count(*) from private.${table} where member_id='${p.memberId}'`),
              '0',
              `${kind}: ${table}`,
            );
        }
      },
    );

    await check(
      'a member command is answered again only to the same actor with the same payload, and no alias is kept in the replay store',
      async () => {
        const c = await challenge();
        const p = await add();
        const q = await add();
        const commandId = randomUUID();
        const body = { challengeId: c.challengeId, noticeVersion: 'dev', alias: 'Night Owl' };
        const send = (who, payload) =>
          memberCmd(h, who.user, gym, 'challenge.join', payload, commandId);
        const first = ok(await send(p, body), 'join');
        assert.equal(first.alias, 'Night Owl');
        assert.deepEqual(ok(await send(p, body), 'replay'), first);
        refused(await send(p, { ...body, alias: 'Day Owl' }), 400, '22023', 'another payload');
        refused(await send(q, body), 400, '22023', 'another member');
        assert.doesNotMatch(
          sql(`select result from private.gym_member_commands where id='${commandId}'`),
          /Night Owl|alias/,
        );
        ok(
          await memberCmd(h, p.user, gym, 'challenge.leave', { challengeId: c.challengeId }),
          'leave',
        );
        assert.deepEqual(ok(await send(p, body), 'replay after leaving'), {
          ...first,
          alias: null,
        });
        const codeId = randomUUID();
        const code = () => memberCmd(h, p.user, gym, 'referral.code', {}, codeId);
        const issued = ok(await code(), 'code');
        assert.deepEqual(ok(await code(), 'code replay'), issued);
      },
    );

    await check('an unverified visit never ranks', async () => {
      const { c, subject, control } = await pair();
      const out = ok(
        await checkin(h, subject.user, gym, {
          visitId: randomUUID(),
          occurredAt: hoursAgo(1),
          clientNow: new Date().toISOString(),
          locationBand: 'outside',
        }),
        'check-in without a poster',
      );
      assert.equal(out.verification, 'unverified');
      await bothVisit([control]);
      assert.equal(await rankedCount(c, subject), 0);
      assert.equal(await rankedCount(c, control), 1);
    });

    await check('a visit waiting for a time review never ranks', async () => {
      const { c, subject, control } = await pair();
      const occurredAt = noonOn(day(-5));
      const out = ok(
        await gymCmd(h, owner, gym, 'visit.record', {
          memberId: subject.memberId,
          visitId: randomUUID(),
          occurredAt,
        }),
        'late staff mark',
      );
      assert.ok(out);
      assert.equal(
        sql(`select verification from public.gym_visits where member_id='${subject.memberId}'`),
        'needs_review',
      );
      await bothVisit([control], day(-5));
      assert.equal(await rankedCount(c, subject), 0);
      assert.equal(await rankedCount(c, control), 1);
    });

    await check('a visit frozen at occurrence never ranks', async () => {
      const { c, subject, control } = await pair();
      const membershipId = sql(
        `select id from public.gym_memberships where member_id='${subject.memberId}'`,
      );
      const freezeId = randomUUID();
      ok(
        await freezeCmd(h, owner, gym, 'request', {
          memberId: subject.memberId,
          freezeId,
          membershipId,
          startsOn: day(-3),
          endsOn: day(-2),
          reason: 'Fixture freeze',
        }),
        'request',
      );
      const approve = { memberId: subject.memberId, freezeId, shiftRenewals: false };
      const preview = ok(
        await freezeCmd(h, owner, gym, 'approve', approve, { preview: true }),
        'preview',
      );
      ok(
        await freezeCmd(h, owner, gym, 'approve', { ...approve, previewHash: preview.previewHash }),
        'approve',
      );
      await bothVisit([subject, control]);
      assert.equal(await rankedCount(c, subject), 0);
      assert.equal(await rankedCount(c, control), 1);
    });

    await check('a visit without an active membership never ranks', async () => {
      const { c, subject, control } = await pair({ startsOn: null });
      await bothVisit([subject, control]);
      assert.equal(await rankedCount(c, subject), 0);
      assert.equal(await rankedCount(c, control), 1);
    });

    await check(
      'every answer is pinned and holds no phone, email, health or staff-typed text, and a member never sees another member id or time',
      async () => {
        const c = await challenge();
        const SENTINELS = [
          `SENTINEL-REGISTER-${run}`,
          `SENTINEL-NOTES-${run}`,
          `SENTINEL-TAG-${run}`,
          `SENTINEL-WORKOUT-${run}`,
          `SENTINEL-MEAL-${run}`,
          '77.7123',
        ];
        const [register, notes, tag, workout, meal, weight] = SENTINELS;
        const a = await add({
          accountName: 'Asha Menon',
          registerName: register,
          phone: true,
          email: `sentinel-${run}@example.invalid`,
        });
        const b = await add({ accountName: 'Bala Nair', registerName: register, phone: true });
        sql(
          `update public.gym_members set notes='${notes}', tags=array['${tag}'] where id in ('${a.memberId}','${b.memberId}')`,
        );
        sql(
          `set session_replication_role=replica;
           insert into public.body_entries(id,owner_id,measured_at,local_date,timezone,weight_kg) values(gen_random_uuid(),'${a.user.id}',now(),current_date,'Asia/Kolkata',${weight});
           insert into public.workout_sessions(id,owner_id,name,started_at,local_date,timezone,status,instances) values(gen_random_uuid(),'${a.user.id}','${workout}',now(),current_date,'Asia/Kolkata','completed','[]');
           insert into public.meal_items(id,owner_id,label,quantity,unit,category,consumed_at,local_date,timezone,source,kcal) values(gen_random_uuid(),'${a.user.id}','${meal}',1,'g','snack',now(),current_date,'Asia/Kolkata','manual',100);
           set session_replication_role=origin`,
        );
        await joinAt(h, sql, a, gym, c.challengeId, at(day(-15), '00:00'));
        await joinAt(h, sql, b, gym, c.challengeId, at(day(-15), '00:00'));
        await bothVisit([a, b]);
        const code = ok(await memberCmd(h, a.user, gym, 'referral.code'), 'code').code;
        const answers = {
          memberBoard: ok(await standingsOf(h, a.user, gym, c.challengeId), 'member board'),
          memberList: ok(await challengesOf(h, a.user, gym), 'member list'),
          streak: ok(await streakOf(h, a.user, gym), 'streak'),
          myReferrals: ok(await myReferralsOf(h, a.user, gym), 'my referrals'),
          staffBoard: await board(c),
          staffList: ok(await challengesOf(h, owner, gym), 'staff list'),
          staffReferrals: ok(await referralsOf(h, owner, gym), 'staff referrals'),
        };
        assert.ok(code);
        const all = JSON.stringify(answers);
        for (const needle of [
          ...SENTINELS,
          a.phone,
          b.phone,
          a.phone.slice(3),
          'example.invalid',
          a.user.id,
          b.user.id,
        ])
          assert.equal(all.includes(needle), false, `an answer holds ${needle.slice(0, 14)}`);
        assert.doesNotMatch(
          all,
          /"(phone|email|dob|dateOfBirth|notes|tags|weight|kcal|fee|dues)"/i,
        );
        assert.deepEqual(keys(answers.memberBoard), [
          'challenge',
          'rows',
          'rule',
          'summary',
          'you',
        ]);
        assert.deepEqual(keys(answers.memberBoard.challenge), [
          'closedAt',
          'endsOn',
          'id',
          'startsOn',
          'status',
          'target',
          'title',
        ]);
        for (const row of answers.memberBoard.rows)
          assert.deepEqual(keys(row), ['count', 'displayName', 'isYou', 'rank']);
        assert.deepEqual(keys(answers.memberBoard.you), [
          'adjustments',
          'count',
          'displayName',
          'rank',
          'reachedAt',
        ]);
        assert.deepEqual(answers.memberBoard.rows.map((r) => r.displayName).sort(), [
          'Asha M.',
          'Bala N.',
        ]);
        for (const row of answers.staffBoard.rows)
          assert.deepEqual(keys(row), [
            'count',
            'displayName',
            'isYou',
            'memberId',
            'rank',
            'reachedAt',
          ]);
        const memberText = JSON.stringify([
          answers.memberBoard,
          answers.memberList,
          answers.streak,
          answers.myReferrals,
        ]);
        assert.equal(memberText.includes(b.memberId), false, 'another member id');
      },
    );

    await check(
      'gym staff and members cannot carry a consent, sharing or assignment flag into any command',
      async () => {
        const c = await challenge();
        const p = await add();
        const flags = [{ sharing: true }, { trainerId: p.memberId }, { assignment: 'x' }];
        for (const flag of flags) {
          refused(
            await challengeCmd(h, owner, gym, 'challenge.close', {
              challengeId: c.challengeId,
              ...flag,
            }),
            403,
            /personal health data/,
            'staff challenge',
          );
          refused(
            await memberCmd(h, p.user, gym, 'challenge.join', {
              challengeId: c.challengeId,
              noticeVersion: 'dev',
              ...flag,
            }),
            403,
            /personal health data/,
            'member',
          );
          refused(
            await referralCmd(h, owner, gym, 'referral.record', {
              referralId: randomUUID(),
              code: 'ZZZZZZZZZZ',
              memberId: p.memberId,
              ...flag,
            }),
            403,
            /personal health data/,
            'referral',
          );
        }
        refused(
          await h.rpc(
            'gym_challenge_command_v1',
            {
              p_command: {
                id: randomUUID(),
                gymId: gym,
                kind: 'challenge.close',
                healthAccess: true,
                payload: { challengeId: c.challengeId },
              },
            },
            owner.token,
          ),
          403,
          /personal health data/,
          'a flag beside the payload',
        );
        for (const [route, who, kind] of [
          ['gym_challenge_member_v1', p.user, 'challenge.join'],
          ['gym_referral_command_v1', owner, 'referral.record'],
        ])
          refused(
            await h.rpc(
              route,
              {
                p_command: {
                  id: randomUUID(),
                  gymId: gym,
                  kind,
                  healthAccess: true,
                  payload: {},
                },
              },
              who.token,
            ),
            403,
            /personal health data/,
            `a flag beside the ${kind} payload`,
          );
      },
    );

    await check(
      'the tables are closed to every signed-in role, the routes to anonymous callers, and the clocked functions to everyone signed in',
      async () => {
        for (const table of NEW_TABLES)
          for (const role of ['anon', 'authenticated'])
            assert.equal(
              sql(
                `select has_table_privilege('${role}','private.${table}','select,insert,update,delete,truncate')`,
              ),
              'f',
              `${role} on ${table}`,
            );
        assert.equal(
          sql(
            `select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='private' and c.relname in (${NEW_TABLES.map((t) => `'${t}'`)}) and c.relrowsecurity`,
          ),
          String(NEW_TABLES.length),
        );
        for (const route of ROUTES) {
          assert.equal(
            sql(`select has_function_privilege('anon','public.${route}','execute')`),
            'f',
            route,
          );
          assert.equal(
            sql(`select has_function_privilege('authenticated','public.${route}','execute')`),
            't',
            route,
          );
        }
        for (const fn of CLOCKED)
          for (const role of ['anon', 'authenticated'])
            assert.equal(
              sql(`select has_function_privilege('${role}','${fn}','execute')`),
              'f',
              `${role} ${fn}`,
            );
      },
    );

    await check('every new table is registered for export and erasure', async () => {
      assert.equal(
        sql(
          `select count(*) from private.personal_entities where relation in (${NEW_TABLES.map((t) => `'private.${t}'`)})`,
        ),
        String(NEW_TABLES.length),
      );
    });

    await check(
      'unlinking removes the standing, the alias and the code at once, and a relink needs a new opt-in',
      async () => {
        const { c, subject, control } = await pair({ startsOn: day(-90) });
        await bothVisit([subject, control]);
        ok(
          await memberCmd(h, subject.user, gym, 'challenge.leave', { challengeId: c.challengeId }),
          'leave',
        );
        await join(h, subject.user, gym, c.challengeId, { alias: 'Night Owl' });
        const code = ok(await memberCmd(h, subject.user, gym, 'referral.code'), 'code').code;
        const aliases = () =>
          sql(
            `select count(*) from private.gym_challenge_aliases where member_id='${subject.memberId}'`,
          );
        assert.equal(aliases(), '1');
        ok(await h.rpc('gym_unlink_v1', { p_gym: gym }, subject.user.token), 'unlink');
        assert.equal(await rankedCount(c, subject), undefined);
        assert.equal(await rankedCount(c, control), 1);
        assert.equal(aliases(), '0');
        assert.equal(
          sql(
            `select count(*) from private.gym_referral_codes where code='${code}' and revoked_at is null`,
          ),
          '0',
        );
        refused(
          await standingsOf(h, subject.user, gym, c.challengeId),
          404,
          /Gym record not found/,
          'after unlink',
        );
        sql(
          `update public.gym_members set linked_user_id='${subject.user.id}' where id='${subject.memberId}'`,
        );
        assert.equal(
          ok(await standingsOf(h, subject.user, gym, c.challengeId), 'again').you,
          null,
          'no opt-in carries over',
        );
      },
    );

    await check(
      'the opt-in keeps its notice version and history, and no member action is in the owner audit or command log',
      async () => {
        const c = await challenge();
        const p = await add();
        await join(h, p.user, gym, c.challengeId, { alias: 'Night Owl' });
        ok(
          await memberCmd(h, p.user, gym, 'challenge.leave', { challengeId: c.challengeId }),
          'leave',
        );
        assert.equal(
          sql(`select count(*) from private.gym_challenge_aliases where member_id='${p.memberId}'`),
          '0',
          'opting out removes the alias',
        );
        ok(await memberCmd(h, p.user, gym, 'streak.display', { hidden: true }), 'hide');
        assert.equal(
          sql(
            `select string_agg(kind||':'||coalesce(notice_version,'-'),',' order by seq) from private.gym_challenge_events where member_id='${p.memberId}'`,
          ),
          'joined:dev,left:-',
        );
        for (const change of [
          "update private.gym_challenge_events set kind='joined'",
          'delete from private.gym_challenge_events',
        ])
          assert.match(sql.fails(`${change} where member_id='${p.memberId}'`), /append-only/);
        for (const table of ['gym_audit', 'gym_commands'])
          assert.equal(
            sql(`select count(*) from public.${table} where actor_id='${p.user.id}'`),
            '0',
            table,
          );
        assert.equal(noonOn(day(0)).length, 24);
        refused(await challengesOf(h, stranger, gym), 404, /Gym record not found/, 'stranger');
        refused(await challengesOf(h, desk, gym), 403, /owner or a manager/, 'front desk');
        ok(await challengesOf(h, manager, gym), 'manager');
      },
    );
  } finally {
    const problems = await purgeGyms(h, gyms, options);
    assert.deepEqual(problems, []);
  }
}

if (invokedDirectly(import.meta.url))
  process.exitCode = await runSuite('verify-gym-challenge-privacy', suite, {
    projectDir: process.argv[2],
    expectedApiUrl: process.argv[3],
  });
