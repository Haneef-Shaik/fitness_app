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
  noticeVersions,
  ok,
  purgeGyms,
} from './gym-fixtures.mjs';
import { sqlOn } from './g18-fixtures.mjs';
import { daysPlan, minutesFromNow } from './g19-fixtures.mjs';
import {
  addDays,
  ageEvent,
  at,
  challengeCmd,
  challengesOf,
  closeOpen,
  createChallenge,
  day,
  join,
  joinAt,
  keys,
  leave,
  memberCmd,
  mondayOf,
  noonOn,
  player,
  refused,
  rowFor,
  setDates,
  standingsAt,
  standingsOf,
  termFor,
  visits,
  visitsOn,
} from './g22-fixtures.mjs';

// G22.api, part 1: challenges and standings (PRD 17; AC25, AC39). Written BEFORE the migrations (red first): see
// docs/evidence/G22.api/red.txt.

const ranking = JSON.parse(
  readFileSync(
    new URL('../../packages/domain/fixtures/challenge-ranking.v1.json', import.meta.url),
    'utf8',
  ),
);

const names = JSON.parse(
  readFileSync(
    new URL('../../packages/domain/fixtures/challenge-display-name.v1.json', import.meta.url),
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
    /** A challenge that has been running for twenty days, so visits of the last days fall inside it. */
    const running = (g = gym, extra = {}) => {
      closeOpen(sql, g, owner.id);
      return createChallenge(h, owner, g, { startsOn: day(-20), endsOn: day(10), ...extra });
    };
    const staffBoard = async (g, challengeId) =>
      ok(await standingsOf(h, owner, g, challengeId), 'standings');
    const myBoard = async (p, g, challengeId) =>
      ok(await standingsOf(h, p.user, g, challengeId), 'standings');

    await check(
      'the SQL ranking equals the fixture: count, then the time reached, then the stable id',
      async () => {
        for (const c of ranking.cases) {
          const out = JSON.parse(
            sql(`select private.challenge_ranked('${JSON.stringify(c.entries)}'::jsonb)`),
          );
          assert.deepEqual(
            out.map((e) => e.id),
            c.order,
            c.name,
          );
          assert.deepEqual(
            out.map((e) => e.rank),
            c.order.map((_, i) => i + 1),
            c.name,
          );
        }
      },
    );

    await check(
      'the SQL board name and alias rules equal the fixture: never a digit, an address or a control character',
      async () => {
        const literal = (v) => (v === null ? 'null' : `$f$${v}$f$`);
        for (const c of names.cases)
          assert.equal(
            sql(`select private.challenge_display_name(${literal(c.name)},${literal(c.alias)})`),
            c.expected,
            `${c.name} / ${c.alias}`,
          );
        for (const a of names.aliases)
          assert.equal(
            sql(`select private.challenge_alias_valid(${literal(a.alias)})`),
            a.valid ? 't' : 'f',
            JSON.stringify(a.alias),
          );
      },
    );

    await check(
      'challenge setup: an owner creates the default monthly challenge and a manager one of their own; a front desk, a member and a stranger are refused',
      async () => {
        const g = await newGym();
        const month = sql(
          `select date_trunc('month', now() at time zone 'Asia/Kolkata')::date||' '||(date_trunc('month', now() at time zone 'Asia/Kolkata')+interval '1 month')::date`,
        ).split(' ');
        const id = randomUUID();
        const commandId = randomUUID();
        const out = ok(
          await challengeCmd(h, owner, g.gym, 'challenge.create', { challengeId: id }, commandId),
          'create',
        );
        assert.deepEqual(out, {
          challengeId: id,
          title: 'monthly',
          startsOn: month[0],
          endsOn: month[1],
          target: 12,
        });
        assert.deepEqual(
          ok(
            await challengeCmd(h, owner, g.gym, 'challenge.create', { challengeId: id }, commandId),
            'replay',
          ),
          out,
        );
        const reused = await challengeCmd(
          h,
          owner,
          g.gym,
          'challenge.create',
          { challengeId: randomUUID() },
          commandId,
        );
        assert.equal(reused.ok, false);
        assert.equal(reused.data.code, '22023', 'a reused command id with another payload');
        const payload = () => ({
          challengeId: randomUUID(),
          title: 'summer',
          startsOn: day(0),
          endsOn: day(7),
          target: 3,
        });
        ok(await challengeCmd(h, manager, g.gym, 'challenge.create', payload()), 'manager');
        refused(
          await challengeCmd(h, desk, g.gym, 'challenge.create', payload()),
          403,
          /owner or a manager/,
          'front desk',
        );
        const member = await add({}, g);
        refused(
          await challengeCmd(h, member.user, g.gym, 'challenge.create', payload()),
          403,
          /staff role/,
          'linked member',
        );
        refused(
          await challengeCmd(h, stranger, g.gym, 'challenge.create', payload()),
          404,
          /Gym record not found/,
          'stranger',
        );
        refused(
          await challengeCmd(h, desk, g.gym, 'challenge.close', { challengeId: id }),
          403,
          /owner or a manager/,
          'front desk close',
        );
      },
    );

    await check(
      'challenge rules: bad dates, targets, titles, free text, points and a sixth open challenge are refused',
      async () => {
        const g = await newGym();
        const base = () => ({ challengeId: randomUUID(), startsOn: day(0), endsOn: day(10) });
        const bad = async (change, hint, what) =>
          refused(
            await challengeCmd(h, owner, g.gym, 'challenge.create', { ...base(), ...change }),
            422,
            hint,
            what,
          );
        await bad({ endsOn: day(0) }, 'challenge_dates_invalid', 'empty range');
        await bad(
          { startsOn: day(-10), endsOn: day(0) },
          'challenge_dates_invalid',
          'already over',
        );
        await bad({ endsOn: day(93) }, 'challenge_dates_invalid', 'longer than 92 days');
        await bad({ startsOn: day(400), endsOn: day(410) }, 'challenge_dates_invalid', 'too far');
        await bad({ endsOn: undefined }, 'challenge_dates_invalid', 'one date only');
        await bad({ startsOn: '2026-02-30' }, 'invalid_input', 'no such date');
        await bad({ target: 0 }, 'challenge_target_invalid', 'no target');
        await bad({ target: 11 }, 'challenge_target_invalid', 'more than the days');
        await bad({ target: '3' }, 'invalid_input', 'target as text');
        await bad({ title: 'Win a car' }, 'challenge_title_invalid', 'staff-typed title');
        for (const key of ['name', 'points', 'bonus', 'memberIds', 'description'])
          await bad({ [key]: 1 }, 'invalid_input', `key ${key}`);
        const one = base();
        const short = { challengeId: randomUUID(), startsOn: day(0), endsOn: day(5) };
        const made = ok(await challengeCmd(h, owner, g.gym, 'challenge.create', short), 'short');
        assert.equal(made.target, 5, 'the default target never exceeds the days');
        const long = { challengeId: randomUUID(), startsOn: day(0), endsOn: day(92) };
        ok(await challengeCmd(h, owner, g.gym, 'challenge.create', long), '92 days');
        for (const x of [short, long])
          ok(
            await challengeCmd(h, owner, g.gym, 'challenge.close', { challengeId: x.challengeId }),
            'close',
          );
        ok(await challengeCmd(h, owner, g.gym, 'challenge.create', one), 'positive control');
        refused(
          await challengeCmd(h, owner, g.gym, 'challenge.create', one),
          422,
          'challenge_exists',
          'same challenge id',
        );
        for (let i = 0; i < 4; i += 1)
          ok(await challengeCmd(h, owner, g.gym, 'challenge.create', base()), `open ${i + 2}`);
        refused(
          await challengeCmd(h, owner, g.gym, 'challenge.create', base()),
          422,
          'too_many_challenges',
          'sixth open',
        );
        ok(
          await challengeCmd(h, owner, g.gym, 'challenge.close', { challengeId: one.challengeId }),
          'close one',
        );
        ok(await challengeCmd(h, owner, g.gym, 'challenge.create', base()), 'room again');
      },
    );

    await check(
      'no staff command enrols a member or awards anything: only a member enrols themselves',
      async () => {
        const c = await running();
        const member = await add();
        const body = { challengeId: c.challengeId, noticeVersion: 'dev' };
        refused(
          await challengeCmd(h, owner, gym, 'challenge.join', body),
          422,
          'invalid_input',
          'staff route join',
        );
        refused(
          await challengeCmd(h, owner, gym, 'challenge.award', {
            challengeId: c.challengeId,
            memberId: member.memberId,
          }),
          422,
          'invalid_input',
          'award',
        );
        refused(
          await memberCmd(h, owner, gym, 'challenge.join', body),
          404,
          /Gym record not found/,
          'an owner who is not a linked member',
        );
        refused(
          await memberCmd(h, member.user, gym, 'challenge.join', {
            ...body,
            memberId: member.memberId,
          }),
          422,
          'invalid_input',
          'a member id in the payload',
        );
        refused(
          await memberCmd(h, member.user, gym, 'challenge.join', { challengeId: c.challengeId }),
          422,
          'invalid_input',
          'no notice version',
        );
        assert.equal(rowFor(await staffBoard(gym, c.challengeId), member.memberId), undefined);
        await join(h, member.user, gym, c.challengeId);
        assert.equal(rowFor(await staffBoard(gym, c.challengeId), member.memberId).count, 0);
        refused(
          await memberCmd(h, member.user, gym, 'challenge.join', body),
          422,
          'already_enrolled',
          'second join',
        );
        const gone = await add();
        sql(`update public.gym_members set archived=true where id='${gone.memberId}'`);
        refused(
          await memberCmd(h, gone.user, gym, 'challenge.join', body),
          422,
          'archived',
          'an archived register entry',
        );
      },
    );

    await check(
      'AC25: only opted-in members are listed; a member who has not opted in sees the totals and no rows',
      async () => {
        const c = await running();
        const a = await add({ accountName: 'Asha Menon' });
        const b = await add({ accountName: 'Bala Nair' });
        await joinAt(h, sql, a, gym, c.challengeId, at(day(-10), '00:00'));
        await visitsOn(h, sql, owner, gym, a.memberId, [day(-3)]);
        await visitsOn(h, sql, owner, gym, b.memberId, [day(-3), day(-2)]);
        const staff = await staffBoard(gym, c.challengeId);
        assert.deepEqual(
          staff.rows.map((r) => r.memberId),
          [a.memberId],
        );
        assert.equal(staff.you, null);
        const mine = await myBoard(a, gym, c.challengeId);
        assert.equal(mine.you.count, 1);
        assert.equal(mine.you.rank, 1);
        assert.deepEqual(mine.rows, [{ rank: 1, displayName: 'Asha M.', count: 1, isYou: true }]);
        const other = await myBoard(b, gym, c.challengeId);
        assert.deepEqual(other.rows, []);
        assert.equal(other.you, null);
        assert.deepEqual(other.summary, {
          participants: 1,
          countedVisits: 1,
          reachedTarget: 0,
        });
        refused(
          await standingsOf(h, stranger, gym, c.challengeId),
          404,
          /Gym record not found/,
          'stranger',
        );
        refused(
          await standingsOf(h, desk, gym, c.challengeId),
          403,
          /owner or a manager/,
          'front desk',
        );
        ok(await standingsOf(h, manager, gym, c.challengeId), 'manager');
        const other2 = await newGym();
        refused(
          await standingsOf(h, owner, other2.gym, c.challengeId),
          404,
          /Challenge not found/,
          'a challenge of another gym',
        );
      },
    );

    await check(
      'AC25 tie rule: more visits first, equal counts by the time they were reached, equal times by the stable id',
      async () => {
        const g = await newGym();
        const c = await running(g.gym);
        const people = [];
        for (let i = 0; i < 6; i += 1) people.push(await add({}, g));
        const [l, e, t, x, y, n] = people;
        for (const p of people)
          await joinAt(h, sql, p, g.gym, c.challengeId, at(day(-15), '00:00'));
        await visitsOn(h, sql, owner, g.gym, l.memberId, [day(-9), day(-5)]);
        await visitsOn(h, sql, owner, g.gym, e.memberId, [day(-9), day(-6)]);
        await visitsOn(h, sql, owner, g.gym, t.memberId, [day(-4), day(-3), day(-2)]);
        await visitsOn(h, sql, owner, g.gym, x.memberId, [day(-7)]);
        await visitsOn(h, sql, owner, g.gym, y.memberId, [day(-7)]);
        const board = await staffBoard(g.gym, c.challengeId);
        const tied = [x.memberId, y.memberId].sort();
        assert.deepEqual(
          board.rows.map((r) => r.memberId),
          [t.memberId, e.memberId, l.memberId, ...tied, n.memberId],
        );
        assert.deepEqual(
          board.rows.map((r) => r.rank),
          [1, 2, 3, 4, 5, 6],
        );
        assert.deepEqual(
          board.rows.map((r) => r.count),
          [3, 2, 2, 1, 1, 0],
        );
        assert.equal(board.rule, ranking.rule);
        assert.equal(board.rows[1].reachedAt.startsWith(day(-6)), true);
        assert.equal(board.rows[5].reachedAt, null);
      },
    );

    await check(
      'a visit before the opt-in earns nothing, and a date counts once however many visits it has',
      async () => {
        const c = await running();
        const p = await add();
        await joinAt(h, sql, p, gym, c.challengeId, at(day(-3), '12:00'));
        await visits(h, sql, owner, gym, p.memberId, [
          at(day(-4), '12:00'),
          at(day(-3), '11:00'),
          at(day(-3), '18:00'),
          at(day(-2), '12:00'),
          at(day(-2), '18:00'),
        ]);
        const mine = await myBoard(p, gym, c.challengeId);
        assert.equal(
          mine.you.count,
          2,
          'the scan after the opt-in earns its date; the 4th does not',
        );
        assert.equal(
          Date.parse(mine.you.reachedAt),
          Date.parse(at(day(-2), '12:00')),
          'the first visit of the date is when it was earned',
        );
      },
    );

    await check('only visits from the start date up to before the end date count', async () => {
      const c = await running(gym, { startsOn: day(-5), endsOn: day(10) });
      const p = await add();
      await joinAt(h, sql, p, gym, c.challengeId, at(day(-30), '00:00'));
      await visitsOn(h, sql, owner, gym, p.memberId, [day(-7), day(-6), day(-5), day(-4), day(-2)]);
      assert.equal((await myBoard(p, gym, c.challengeId)).you.count, 3);
      setDates(sql, c.challengeId, day(-5), day(-2));
      assert.equal(
        standingsAt(sql, gym, c.challengeId, at(day(-2), '12:00'), p.memberId).you.count,
        2,
        'the end date is excluded',
      );
      const status = (instant) =>
        standingsAt(sql, gym, c.challengeId, instant, p.memberId).challenge.status;
      assert.equal(status(at(day(-3), '23:59')), 'active', 'open until the last minute');
      assert.equal(status(at(day(-2), '00:00')), 'closed', 'closed from midnight gym time');
    });

    await check(
      'AC25: opting out removes the standing at once, and a rejoin counts only visits after the new opt-in, never twice',
      async () => {
        const c = await running();
        const p = await add();
        const q = await add();
        await joinAt(h, sql, p, gym, c.challengeId, at(day(-10), '00:00'));
        await joinAt(h, sql, q, gym, c.challengeId, at(day(-10), '00:00'));
        await visitsOn(h, sql, owner, gym, p.memberId, [day(-9), day(-8)]);
        await visitsOn(h, sql, owner, gym, q.memberId, [day(-9)]);
        assert.equal((await myBoard(p, gym, c.challengeId)).you.count, 2);
        await leave(h, p.user, gym, c.challengeId);
        const after = await staffBoard(gym, c.challengeId);
        assert.equal(rowFor(after, p.memberId), undefined, 'the row is gone at once');
        assert.ok(rowFor(after, q.memberId), 'the other member stays');
        assert.equal((await myBoard(p, gym, c.challengeId)).you, null);
        refused(
          await memberCmd(h, p.user, gym, 'challenge.leave', { challengeId: c.challengeId }),
          422,
          'not_enrolled',
          'second leave',
        );
        await join(h, p.user, gym, c.challengeId);
        ageEvent(sql, c.challengeId, p.memberId, at(day(-5), '00:00'));
        assert.equal((await myBoard(p, gym, c.challengeId)).you.count, 0, 'no restored credit');
        await visitsOn(h, sql, owner, gym, p.memberId, [day(-4)]);
        const rejoined = await myBoard(p, gym, c.challengeId);
        assert.equal(rejoined.you.count, 1);
        assert.equal(rejoined.rows.filter((r) => r.isYou).length, 1);
      },
    );

    await check(
      'AC39 and AC25 with the PRD dates: 10 to 13 October, a term that ends on the 15th, a renewal later and a backdated freeze over the 11th',
      async () => {
        const g = await newGym();
        const short = await daysPlan(h, owner, g.gym, 45);
        const c = await createChallenge(h, owner, g.gym, { target: 2 });
        const mk = () =>
          player(h, sql, owner, g.gym, notices, { plan: short, startsOn: '2026-09-01' });
        const stays = await mk();
        const rejoins = await mk();
        await joinAt(h, sql, stays, g.gym, c.challengeId, at('2026-10-10', '10:00'));
        await joinAt(h, sql, rejoins, g.gym, c.challengeId, at('2026-10-10', '10:00'));
        await leave(h, rejoins.user, g.gym, c.challengeId);
        ageEvent(sql, c.challengeId, rejoins.memberId, at('2026-10-12', '09:00'));
        await join(h, rejoins.user, g.gym, c.challengeId);
        ageEvent(sql, c.challengeId, rejoins.memberId, at('2026-10-13', '08:00'));
        setDates(sql, c.challengeId, '2026-10-01', '2026-11-01');
        for (const p of [stays, rejoins])
          await visitsOn(h, sql, owner, g.gym, p.memberId, [
            '2026-10-11',
            '2026-10-13',
            '2026-10-20',
          ]);
        const board = (instant, viewer) =>
          standingsAt(sql, g.gym, c.challengeId, instant, viewer, !viewer);
        const gone = board(at('2026-10-12', '18:00'));
        assert.equal(rowFor(gone, rejoins.memberId), undefined, 'opted out on the 12th');
        assert.ok(rowFor(gone, stays.memberId));
        const nov = at('2026-11-05', '12:00');
        const before = board(nov);
        assert.equal(rowFor(before, stays.memberId).count, 2, 'the 11th and 13th, not the 20th');
        assert.equal(rowFor(before, rejoins.memberId).count, 1, 'only the 13th after the rejoin');
        assert.equal(before.challenge.status, 'closed');
        assert.deepEqual(before.summary, {
          participants: 2,
          countedVisits: 3,
          reachedTarget: 1,
        });
        await termFor(h, owner, g.gym, stays.memberId, g.plan, day(0));
        assert.equal(rowFor(board(nov), stays.memberId).count, 2, 'a renewal changes nothing');
        const membershipId = sql(
          `select id from public.gym_memberships where member_id='${stays.memberId}' and starts_on='2026-09-01'`,
        );
        const freezeId = randomUUID();
        const freeze = {
          memberId: stays.memberId,
          freezeId,
          membershipId,
          startsOn: '2026-10-11',
          endsOn: '2026-10-12',
          reason: 'Fixture backdated freeze',
        };
        ok(await freezeCmd(h, owner, g.gym, 'request', freeze), 'request');
        const approve = { memberId: stays.memberId, freezeId, shiftRenewals: false };
        const preview = ok(
          await freezeCmd(h, owner, g.gym, 'approve', approve, { preview: true }),
          'preview',
        );
        ok(
          await freezeCmd(h, owner, g.gym, 'approve', {
            ...approve,
            previewHash: preview.previewHash,
          }),
          'approve',
        );
        const frozen = board(nov);
        assert.equal(rowFor(frozen, stays.memberId).count, 1, 'the 11th is gone');
        const mine = board(nov, stays.memberId);
        assert.deepEqual(mine.you.adjustments, [
          { localDate: '2026-10-11', cause: 'backdated_freeze', reasons: ['frozen'] },
        ]);
        assert.equal(frozen.summary.countedVisits, 2);
      },
    );

    await check(
      'an opt-out before the close leaves the totals too, and so do the visits after it',
      async () => {
        const c = await running();
        const p = await add();
        const q = await add();
        await joinAt(h, sql, p, gym, c.challengeId, at(day(-10), '00:00'));
        await joinAt(h, sql, q, gym, c.challengeId, at(day(-10), '00:00'));
        await visitsOn(h, sql, owner, gym, p.memberId, [day(-4)]);
        await visitsOn(h, sql, owner, gym, q.memberId, [day(-4)]);
        await leave(h, p.user, gym, c.challengeId);
        await visitsOn(h, sql, owner, gym, p.memberId, [day(-3)]);
        const expected = { participants: 1, countedVisits: 1, reachedTarget: 0 };
        assert.deepEqual((await staffBoard(gym, c.challengeId)).summary, expected);
        const listed = ok(await challengesOf(h, owner, gym), 'list').challenges.find(
          (x) => x.id === c.challengeId,
        );
        assert.equal(listed.participants, 1);
        assert.equal(listed.countedVisits, 1);
      },
    );

    await check(
      "another gym's challenge is not found, even by the owner of both gyms",
      async () => {
        const mineGym = await newGym();
        const theirs = await newGym();
        const c = await running(theirs.gym);
        const p = await add({}, mineGym);
        refused(
          await challengeCmd(h, owner, mineGym.gym, 'challenge.close', {
            challengeId: c.challengeId,
          }),
          404,
          /Challenge not found/,
          'close',
        );
        refused(
          await challengeCmd(h, owner, mineGym.gym, 'challenge.create', {
            challengeId: c.challengeId,
          }),
          404,
          /Gym record not found/,
          'create with a taken id',
        );
        for (const kind of ['challenge.join', 'challenge.leave'])
          refused(
            await memberCmd(h, p.user, mineGym.gym, kind, {
              challengeId: c.challengeId,
              ...(kind === 'challenge.join' ? { noticeVersion: 'dev' } : {}),
            }),
            404,
            /Challenge not found/,
            kind,
          );
        ok(
          await challengeCmd(h, owner, theirs.gym, 'challenge.close', {
            challengeId: c.challengeId,
          }),
          'positive control',
        );
      },
    );

    await check(
      'closing: an early close stops counting and keeps the totals, a later opt-out removes the row and keeps them, and nobody joins after',
      async () => {
        const c = await running();
        const p = await add();
        const q = await add();
        const late = await add();
        await joinAt(h, sql, p, gym, c.challengeId, at(day(-10), '00:00'));
        await joinAt(h, sql, q, gym, c.challengeId, at(day(-10), '00:00'));
        await visitsOn(h, sql, owner, gym, p.memberId, [day(-3)]);
        await visitsOn(h, sql, owner, gym, q.memberId, [day(-2)]);
        const commandId = randomUUID();
        const closed = ok(
          await challengeCmd(
            h,
            owner,
            gym,
            'challenge.close',
            { challengeId: c.challengeId },
            commandId,
          ),
          'close',
        );
        assert.equal(closed.challengeId, c.challengeId);
        assert.deepEqual(
          ok(
            await challengeCmd(
              h,
              owner,
              gym,
              'challenge.close',
              { challengeId: c.challengeId },
              commandId,
            ),
            'replay',
          ),
          closed,
        );
        refused(
          await challengeCmd(
            h,
            manager,
            gym,
            'challenge.close',
            { challengeId: c.challengeId },
            commandId,
          ),
          400,
          '22023',
          "another actor with the owner's command id",
        );
        await visits(h, sql, owner, gym, p.memberId, [minutesFromNow(2)]);
        const board = await staffBoard(gym, c.challengeId);
        assert.equal(board.challenge.status, 'closed');
        assert.equal(rowFor(board, p.memberId).count, 1, 'a visit after the close does not count');
        assert.deepEqual(board.summary, { participants: 2, countedVisits: 2, reachedTarget: 0 });
        refused(
          await memberCmd(h, late.user, gym, 'challenge.join', {
            challengeId: c.challengeId,
            noticeVersion: 'dev',
          }),
          422,
          'challenge_closed',
          'join after close',
        );
        refused(
          await challengeCmd(h, owner, gym, 'challenge.close', { challengeId: c.challengeId }),
          422,
          'challenge_closed',
          'close twice',
        );
        await leave(h, p.user, gym, c.challengeId);
        const after = await staffBoard(gym, c.challengeId);
        assert.equal(rowFor(after, p.memberId), undefined);
        assert.equal(rowFor(after, q.memberId).rank, 1);
        assert.deepEqual(after.summary, { participants: 2, countedVisits: 2, reachedTarget: 0 });
        refused(
          await memberCmd(h, p.user, gym, 'challenge.join', {
            challengeId: c.challengeId,
            noticeVersion: 'dev',
          }),
          422,
          'challenge_closed',
          'rejoin after close',
        );
      },
    );

    await check(
      'a challenge past its end date is closed without any command, and its dates and target cannot be edited',
      async () => {
        const c = await running();
        const p = await add();
        setDates(sql, c.challengeId, day(-20), day(0));
        const listed = ok(await challengesOf(h, owner, gym), 'list').challenges.find(
          (x) => x.id === c.challengeId,
        );
        assert.equal(listed.status, 'closed');
        assert.notEqual(listed.closedAt, null);
        refused(
          await memberCmd(h, p.user, gym, 'challenge.join', {
            challengeId: c.challengeId,
            noticeVersion: 'dev',
          }),
          422,
          'challenge_closed',
          'join an ended challenge',
        );
        for (const change of ['ends_on=ends_on+30', 'target=1', 'starts_on=starts_on-30'])
          assert.match(
            sql.fails(`update private.gym_challenges set ${change} where id='${c.challengeId}'`),
            /dates and target do not change/,
          );
      },
    );

    await check(
      'the challenge list: every key pinned, the member sees their own opt-in, staff see none of it',
      async () => {
        const g = await newGym();
        const c = await running(g.gym);
        const p = await add({}, g);
        await join(h, p.user, g.gym, c.challengeId, { alias: 'Night Owl' });
        const mine = ok(await challengesOf(h, p.user, g.gym), 'member list');
        assert.deepEqual(keys(mine), ['challenges', 'viewer']);
        assert.equal(mine.viewer, 'member');
        assert.deepEqual(keys(mine.challenges[0]), [
          'closedAt',
          'countedVisits',
          'endsOn',
          'id',
          'participants',
          'reachedTarget',
          'startsOn',
          'status',
          'target',
          'title',
          'you',
        ]);
        assert.deepEqual(keys(mine.challenges[0].you), ['alias', 'enrolled', 'joinedAt']);
        assert.equal(mine.challenges[0].you.alias, 'Night Owl');
        assert.equal((await myBoard(p, g.gym, c.challengeId)).rows[0].displayName, 'Night Owl');
        const staff = ok(await challengesOf(h, manager, g.gym), 'staff list');
        assert.equal(staff.viewer, 'staff');
        assert.equal(staff.challenges[0].you, null);
        assert.equal(staff.challenges[0].participants, 1);
        refused(await challengesOf(h, stranger, g.gym), 404, /Gym record not found/, 'stranger');
        refused(await challengesOf(h, desk, g.gym), 403, /owner or a manager/, 'front desk');
        for (const alias of ['Owl 7', 'a@b', 'x'])
          refused(
            await memberCmd(h, p.user, g.gym, 'challenge.join', {
              challengeId: c.challengeId,
              noticeVersion: 'dev',
              alias,
            }),
            422,
            'alias_invalid',
            `alias ${alias}`,
          );
      },
    );

    await check(
      'an offboarded gym takes no new challenge or opt-in, and a member can still opt out',
      async () => {
        const g = await newGym();
        const c = await running(g.gym);
        const p = await add({}, g);
        const q = await add({}, g);
        await join(h, p.user, g.gym, c.challengeId);
        sql(
          `set session_replication_role=replica; update public.gyms set offboarded_at=now() where id='${g.gym}'; set session_replication_role=origin`,
        );
        refused(
          await challengeCmd(h, owner, g.gym, 'challenge.create', {
            challengeId: randomUUID(),
            startsOn: day(0),
            endsOn: day(5),
          }),
          423,
          'PT423',
          'create',
        );
        refused(
          await challengeCmd(h, owner, g.gym, 'challenge.close', { challengeId: c.challengeId }),
          423,
          'PT423',
          'close',
        );
        refused(
          await memberCmd(h, q.user, g.gym, 'challenge.join', {
            challengeId: c.challengeId,
            noticeVersion: 'dev',
          }),
          423,
          'PT423',
          'join',
        );
        refused(
          await memberCmd(h, q.user, g.gym, 'streak.freeze', {
            weekStart: addDays(mondayOf(day(0)), -7),
          }),
          423,
          'PT423',
          'streak freeze',
        );
        await leave(h, p.user, g.gym, c.challengeId);
        assert.equal(noonOn(day(0)).slice(0, 10), day(0));
      },
    );
  } finally {
    const problems = await purgeGyms(h, gyms, options);
    assert.deepEqual(problems, []);
  }
}

if (invokedDirectly(import.meta.url))
  process.exitCode = await runSuite('verify-gym-challenges', suite, {
    projectDir: process.argv[2],
    expectedApiUrl: process.argv[3],
  });
