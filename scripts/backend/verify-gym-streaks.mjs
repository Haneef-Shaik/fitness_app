import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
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
import { checkin, daysPlan, hoursAgo } from './g19-fixtures.mjs';
import {
  addDays,
  at,
  createChallenge,
  day,
  freezeAt,
  freezeRefusedAt,
  join,
  keys,
  memberCmd,
  mondayOf,
  player,
  refused,
  rowFor,
  standingsOf,
  streakAt,
  streakOf,
  termFor,
  visits,
  visitsOn,
} from './g22-fixtures.mjs';

// G22.api, part 2: the private ordinary streak (PRD 17; AC39). Written BEFORE the migrations (red first): see
// docs/evidence/G22.api/red.txt.

const fixture = JSON.parse(
  readFileSync(
    new URL('../../packages/domain/fixtures/streak-weeks.v1.json', import.meta.url),
    'utf8',
  ),
);

export async function suite({ h, check, options }) {
  const notices = await noticeVersions(h);
  const gyms = [];
  const sql = sqlOn(options);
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
    const thisWeek = mondayOf(day(0));
    /** `n` eligible days (Monday onwards) in the week that began `back` weeks ago. */
    const week = (back, n = 3) =>
      Array.from({ length: n }, (_, i) => addDays(thisWeek, -7 * back + i));
    const mine = async (p) => ok(await streakOf(h, p.user, gym), 'streak');
    const tokens = (p) =>
      Number(sql(`select count(*) from private.gym_streak_tokens where member_id='${p.memberId}'`));

    await check('the SQL streak rule equals the fixture, and so does the token month', async () => {
      for (const c of fixture.cases) {
        const days = `array[${c.weeks.map((w) => w.eligibleDays).join(',')}]::int[]`;
        const frozen = `array[${c.weeks.map((w) => w.frozen).join(',')}]::boolean[]`;
        assert.equal(
          Number(sql(`select private.streak_length(${days},${frozen})`)),
          c.length,
          c.name,
        );
      }
      for (const m of fixture.months)
        assert.equal(
          sql(`select private.streak_token_month('${m.weekStart}'::date)`),
          m.month,
          m.weekStart,
        );
    });

    await check(
      'AC39: three eligible visits without joining any challenge give an ordinary streak, and no leaderboard row',
      async () => {
        const c = await createChallenge(h, owner, gym, { startsOn: day(-20), endsOn: day(10) });
        const p = await add();
        await visitsOn(h, sql, owner, gym, p.memberId, week(1));
        const out = await mine(p);
        assert.deepEqual(keys(out), ['hidden', 'streak']);
        assert.equal(out.hidden, false);
        assert.deepEqual(keys(out.streak), [
          'adjustments',
          'current',
          'freezeWeek',
          'recent',
          'weeks',
        ]);
        assert.equal(out.streak.weeks, 1);
        assert.deepEqual(out.streak.current, {
          weekStart: thisWeek,
          eligibleDays: 0,
          target: 3,
          partial: true,
        });
        assert.deepEqual(out.streak.recent[0], {
          weekStart: addDays(thisWeek, -7),
          eligibleDays: 3,
          status: 'met',
        });
        assert.equal(out.streak.freezeWeek, null, 'nothing to freeze in a met week');
        const joined = await add();
        await join(h, joined.user, gym, c.challengeId);
        const board = ok(await standingsOf(h, owner, gym, c.challengeId), 'board');
        assert.ok(rowFor(board, joined.memberId), 'control: an opted-in member has a row');
        assert.equal(rowFor(board, p.memberId), undefined);
      },
    );

    await check(
      'a date counts when any of its visits is eligible, not only the counting one',
      async () => {
        const p = await add();
        const monday = addDays(thisWeek, -7);
        // The account was linked at noon on Monday: the morning visit is not eligible, the evening one is.
        sql(
          `insert into private.gym_link_events(gym_id,member_id,actor_id,kind,created_at) values('${gym}','${p.memberId}','${p.user.id}','invite_claimed','${at(monday, '12:00')}')`,
        );
        await visits(h, sql, owner, gym, p.memberId, [
          at(monday, '09:00'),
          at(monday, '18:00'),
          at(addDays(monday, 1), '18:00'),
          at(addDays(monday, 2), '18:00'),
        ]);
        const got = await mine(p);
        assert.equal(got.streak.recent[0].eligibleDays, 3);
        assert.equal(got.streak.weeks, 1);
        refused(
          await memberCmd(h, p.user, gym, 'streak.freeze', { weekStart: monday }),
          422,
          'week_not_missed',
          'the week was met',
        );
      },
    );

    await check(
      'two eligible days are not a week: an unverified visit and a day without a membership do not count',
      async () => {
        const p = await add({ startsOn: null });
        await visitsOn(h, sql, owner, gym, p.memberId, [addDays(thisWeek, -7)]);
        await termFor(h, owner, gym, p.memberId, plan, addDays(thisWeek, -6));
        await visitsOn(h, sql, owner, gym, p.memberId, week(1, 3).slice(1));
        const out = ok(
          await checkin(h, p.user, gym, {
            visitId: randomUUID(),
            occurredAt: hoursAgo(0),
            clientNow: new Date().toISOString(),
            locationBand: 'outside',
          }),
          'unverified check-in',
        );
        assert.equal(out.verification, 'unverified');
        const control = await add();
        ok(
          await gymCmd(h, owner, gym, 'visit.record', {
            memberId: control.memberId,
            visitId: randomUUID(),
            occurredAt: new Date(Date.now() - 5000).toISOString(),
          }),
          'staff mark now',
        );
        assert.equal((await mine(control)).streak.current.eligibleDays, 1, 'control: today counts');
        const got = await mine(p);
        assert.equal(got.streak.current.eligibleDays, 0, 'an unverified visit today does not');
        assert.equal(got.streak.weeks, 0);
        assert.equal(got.streak.recent[0].eligibleDays, 2);
        assert.equal(got.streak.recent[0].status, 'missed');
      },
    );

    await check(
      'AC39: a later expiry and a renewal keep the streak; a backdated freeze over a counted visit recalculates it with the reason',
      async () => {
        const short = await daysPlan(h, owner, gym, 45);
        const p = await add({ plan: short, startsOn: '2026-09-01' });
        await visitsOn(h, sql, owner, gym, p.memberId, ['2026-10-05', '2026-10-06', '2026-10-07']);
        const last = streakAt(sql, gym, p.memberId, at('2026-10-11', '23:59')).streak;
        assert.equal(last.weeks, 0, 'Sunday night: the week has not closed');
        assert.equal(last.current.eligibleDays, 3);
        assert.equal(streakAt(sql, gym, p.memberId, at('2026-10-12', '00:00')).streak.weeks, 1);
        const then = at('2026-10-14', '12:00');
        assert.equal(streakAt(sql, gym, p.memberId, then).streak.weeks, 1);
        await termFor(h, owner, gym, p.memberId, plan, day(0));
        assert.equal(streakAt(sql, gym, p.memberId, then).streak.weeks, 1, 'expiry and renewal');
        const membershipId = sql(
          `select id from public.gym_memberships where member_id='${p.memberId}' and starts_on='2026-09-01'`,
        );
        const freezeId = randomUUID();
        ok(
          await freezeCmd(h, owner, gym, 'request', {
            memberId: p.memberId,
            freezeId,
            membershipId,
            startsOn: '2026-10-06',
            endsOn: '2026-10-07',
            reason: 'Fixture backdated freeze',
          }),
          'request',
        );
        const approve = { memberId: p.memberId, freezeId, shiftRenewals: false };
        const preview = ok(
          await freezeCmd(h, owner, gym, 'approve', approve, { preview: true }),
          'preview',
        );
        ok(
          await freezeCmd(h, owner, gym, 'approve', {
            ...approve,
            previewHash: preview.previewHash,
          }),
          'approve',
        );
        const after = streakAt(sql, gym, p.memberId, then).streak;
        assert.equal(after.weeks, 0);
        assert.equal(after.recent[0].eligibleDays, 2);
        assert.deepEqual(after.adjustments, [
          { localDate: '2026-10-06', cause: 'backdated_freeze', reasons: ['frozen'] },
        ]);
        assert.equal(tokens(p), 0, 'a membership freeze takes no streak token');
      },
    );

    await check(
      'the streak freeze preserves one missed week, adds no credit, and only for the week that just closed',
      async () => {
        const p = await add();
        await visitsOn(h, sql, owner, gym, p.memberId, [...week(3), ...week(2)]);
        const before = await mine(p);
        assert.equal(before.streak.weeks, 0);
        assert.equal(before.streak.freezeWeek, addDays(thisWeek, -7));
        const freeze = (weekStart) => memberCmd(h, p.user, gym, 'streak.freeze', { weekStart });
        refused(await freeze(thisWeek), 422, 'week_not_closed', 'the current week');
        refused(await freeze(addDays(thisWeek, 7)), 422, 'week_not_closed', 'a future week');
        refused(await freeze(addDays(thisWeek, -14)), 422, 'freeze_window_closed', 'older');
        refused(await freeze(addDays(thisWeek, -6)), 422, 'invalid_input', 'not a Monday');
        assert.equal(tokens(p), 0);
        const commandId = randomUUID();
        const send = () =>
          memberCmd(
            h,
            p.user,
            gym,
            'streak.freeze',
            { weekStart: addDays(thisWeek, -7) },
            commandId,
          );
        const out = ok(await send(), 'freeze');
        assert.deepEqual(out, { weekStart: addDays(thisWeek, -7), status: 'frozen' });
        assert.deepEqual(ok(await send(), 'replay'), out);
        const after = await mine(p);
        assert.equal(after.streak.weeks, 2, 'bridged, with no credit for the frozen week');
        assert.equal(after.streak.recent[0].status, 'frozen');
        assert.equal(after.streak.recent[0].eligibleDays, 0);
        assert.equal(after.streak.freezeWeek, null);
        refused(await freeze(addDays(thisWeek, -7)), 422, 'already_frozen', 'twice');
        const met = await add();
        await visitsOn(h, sql, owner, gym, met.memberId, week(1));
        refused(
          await memberCmd(h, met.user, gym, 'streak.freeze', {
            weekStart: addDays(thisWeek, -7),
          }),
          422,
          'week_not_missed',
          'a met week',
        );
      },
    );

    await check(
      'one streak token each calendar month, decided by the date the week closes, within seven days of the close',
      async () => {
        const p = await add();
        const q = await add();
        assert.deepEqual(freezeAt(sql, gym, p.memberId, '2026-10-05', at('2026-10-13', '10:00')), {
          weekStart: '2026-10-05',
          status: 'frozen',
        });
        freezeRefusedAt(
          sql,
          gym,
          p.memberId,
          '2026-10-12',
          at('2026-10-20', '10:00'),
          'token_used',
        );
        const offered = (who) =>
          streakAt(sql, gym, who.memberId, at('2026-10-20', '10:00')).streak.freezeWeek;
        assert.equal(offered(p), null, "no freeze is offered once the month's token is used");
        assert.equal(offered(q), '2026-10-12', 'control');
        assert.equal(
          freezeAt(sql, gym, p.memberId, '2026-10-26', at('2026-11-03', '10:00')).status,
          'frozen',
          'the week of 26 October closes in November',
        );
        freezeRefusedAt(
          sql,
          gym,
          q.memberId,
          '2026-10-05',
          at('2026-10-19', '00:00'),
          'freeze_window_closed',
        );
        freezeRefusedAt(
          sql,
          gym,
          q.memberId,
          '2026-10-05',
          at('2026-10-11', '23:59'),
          'week_not_closed',
        );
        assert.equal(
          freezeAt(sql, gym, q.memberId, '2026-10-05', at('2026-10-18', '23:59')).status,
          'frozen',
          'the last minute of the seventh day',
        );
        assert.match(
          sql.fails(
            `insert into private.gym_streak_tokens(gym_id,member_id,week_start,token_month) values('${gym}','${p.memberId}','2026-10-19','2026-10-01')`,
          ),
          /gym_streak_tokens_month/,
          'the database refuses a second token in a month',
        );
      },
    );

    await check(
      'turning the streak display off hides the numbers and destroys nothing',
      async () => {
        const p = await add();
        await visitsOn(h, sql, owner, gym, p.memberId, week(1));
        const set = (hidden) => memberCmd(h, p.user, gym, 'streak.display', { hidden });
        refused(await set('yes'), 422, 'invalid_input', 'not a boolean');
        assert.deepEqual(ok(await set(true), 'hide'), { hidden: true });
        assert.deepEqual(await mine(p), { hidden: true, streak: null });
        assert.equal(
          Number(sql(`select count(*) from public.gym_visits where member_id='${p.memberId}'`)),
          3,
        );
        ok(await set(false), 'show');
        assert.equal((await mine(p)).streak.weeks, 1);
      },
    );

    await check(
      'the streak is private: only the member reads or changes it, and no route takes another member',
      async () => {
        const p = await add();
        const other = await add();
        await visitsOn(h, sql, owner, gym, p.memberId, week(1));
        assert.equal((await mine(other)).streak.weeks, 0, 'a member sees only their own');
        for (const [who, label] of [
          [owner, 'owner'],
          [manager, 'manager'],
          [desk, 'front desk'],
          [stranger, 'stranger'],
        ]) {
          refused(await streakOf(h, who, gym), 404, /Gym record not found/, label);
          refused(
            await memberCmd(h, who, gym, 'streak.display', { hidden: true }),
            404,
            /Gym record not found/,
            `${label} command`,
          );
        }
        refused(
          await memberCmd(h, other.user, gym, 'streak.freeze', {
            weekStart: addDays(thisWeek, -7),
            memberId: p.memberId,
          }),
          422,
          'invalid_input',
          'another member id',
        );
      },
    );
  } finally {
    const problems = await purgeGyms(h, gyms, options);
    assert.deepEqual(problems, []);
  }
}

if (invokedDirectly(import.meta.url))
  process.exitCode = await runSuite('verify-gym-streaks', suite, {
    projectDir: process.argv[2],
    expectedApiUrl: process.argv[3],
  });
