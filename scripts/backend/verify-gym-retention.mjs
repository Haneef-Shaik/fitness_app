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
  revision,
  today,
} from './gym-fixtures.mjs';
import { adminRpc, sqlOn } from './g18-fixtures.mjs';
import { ageLink, daysPlan, linkedAdult, noonOn, refusal } from './g19-fixtures.mjs';
import {
  addDays,
  alertCmd,
  callsOf,
  coverageOf,
  instantAt,
  lastOpenDates,
  memberWith,
  mondayOf,
  precisionOf,
  remindersOf,
  rowsOf,
  setGym,
  sweepAlerts,
  termOf,
} from './g20-fixtures.mjs';

// G20.api, part 2: absence and praise lists with data-quality confidence, coverage, contact outcomes kept apart from absence verification,
// and evidence-based precision (PRD 15.2, 23.3; AC11, AC41). Lists are operational data only: visits, membership and payments. Written
// BEFORE the migrations (red first): see docs/evidence/G20.api/red.txt.

const read = (name) =>
  JSON.parse(
    readFileSync(new URL(`../../packages/domain/fixtures/${name}`, import.meta.url), 'utf8'),
  );
const CONFIDENCE = read('absence-confidence.v1.json');
const PRECISION = read('absence-precision.v1.json');
const RULES = read('alert-outcome-rules.v1.json');
const ALERT_KEYS = [
  'closedReason',
  'confidence',
  'confidenceReasons',
  'contactAllowed',
  'coverageGaps',
  'createdAt',
  'id',
  'latestOutcome',
  'memberId',
  'milestone',
  'periodEnd',
  'periodStart',
  'rule',
  'ruleVersion',
  'snoozedUntil',
  'status',
];
const OUTCOME_KEYS = ['at', 'basis', 'disposition', 'verification'];

export async function suite({ h, check, options }) {
  const notices = await noticeVersions(h);
  const gyms = [];
  const sql = sqlOn(options);
  try {
    const make = (label) => activeAccount(h, label, notices);
    const [owner, manager, desk, stranger, otherOwner] = await Promise.all(
      ['owner', 'manager', 'desk', 'stranger', 'other-owner'].map(make),
    );
    const grant = async (gym) => {
      await grantRole(h, gym, manager, 'manager');
      await grantRole(h, gym, desk, 'front_desk');
      return gym;
    };
    const gym = await grant(await createGym(h, owner, gyms));
    const gymPartial = await grant(await createGym(h, owner, gyms));
    const gymSun = await grant(await createGym(h, owner, gyms));
    const gymPraise = await grant(await createGym(h, owner, gyms));
    const gymOther = await createGym(h, otherOwner, gyms);
    const gymEmpty = await grant(await createGym(h, owner, gyms));
    await setGym(h, owner, gym, sql, {
      coverageMode: 'complete',
      openingDays: [0, 1, 2, 3, 4, 5, 6],
    });
    await setGym(h, owner, gymSun, sql, { coverageMode: 'complete' });
    await setGym(h, owner, gymPraise, sql, {
      coverageMode: 'complete',
      openingDays: [0, 1, 2, 3, 4, 5, 6],
    });
    const plan60 = {};
    for (const g of [gym, gymPartial, gymSun, gymPraise])
      plan60[g] = await daysPlan(h, owner, g, 60);
    const plan10 = await daysPlan(h, owner, gym, 10);
    const day = (offset) => today(offset);
    const numberOf = (memberId) =>
      Number(sql(`select number from public.gym_members where id='${memberId}'`));
    let eventSerial = 0;
    /** Counting visits by a device-file import, one command for many rows: [{ memberId, date }]. */
    const visits = async (g, rows) => {
      for (let i = 0; i < rows.length; i += 200) {
        ok(
          await gymCmd(h, owner, g, 'visit.import', {
            deviceId: 'door-g20',
            rows: rows.slice(i, i + 200).map((r) => ({
              externalEventId: `g20-${(eventSerial += 1)}-${randomUUID().slice(0, 8)}`,
              memberNumber: numberOf(r.memberId),
              occurredAt: noonOn(r.date),
            })),
          }),
          'visit.import',
        );
      }
    };
    /** A member with a long term and visits `prior` days before the window opens (the window is the last seven days in an all-days-open gym). */
    const withHistory = async (g, label, { prior = 2, start = -40, plan = plan60[g] } = {}) => {
      const { memberId } = await memberWith(h, owner, g, { name: label });
      const membershipId = await termOf(h, owner, g, memberId, plan, day(start));
      await visits(
        g,
        [12, 10, 9, 15].slice(0, prior).map((n) => ({ memberId, date: day(-n) })),
      );
      return { memberId, membershipId };
    };
    const sweep = async (g, now) => ok(await sweepAlerts(h, g, now), 'alert sweep');
    const calls = async (g = gym, user = owner) => ok(await callsOf(h, user, g), 'gym_calls_v1');
    const allAlerts = (c) => [...c.absenceHigh, ...c.absenceLow, ...c.praise];
    const alertOf = (c, memberId) => allAlerts(c).find((x) => x.memberId === memberId);
    const window7 = lastOpenDates(day(0), [0, 1, 2, 3, 4, 5, 6], 7);
    const mark = (g, date, state = 'complete', user = owner, id = randomUUID()) =>
      alertCmd(h, user, g, 'coverage.mark', { date, state }, id);

    // ---------------------------------------------------------------- the pure rules, one table for the server and the app
    await check(
      'absence confidence gives the fixture answer for every case (the same file the TypeScript reference is tested against)',
      async () => {
        for (const c of CONFIDENCE.cases) {
          const i = c.input;
          const out = JSON.parse(
            sql(
              `select private.absence_confidence('${i.mode}',${i.linked},${i.completeDays},${i.partialDays},${i.unknownDays},${i.priorVisits})::text`,
            ),
          );
          assert.deepEqual(out, c.expect, c.name);
        }
      },
    );
    await check(
      'the outcome rules give the fixture refusal for every case, and precision is exact for every fixture count',
      async () => {
        for (const c of RULES.cases) {
          const i = c.input;
          const out = sql(
            `select coalesce(private.alert_outcome_rule('${i.disposition}','${i.verification}','${i.basis}'),'-')`,
          );
          assert.equal(out, c.expect.refusal ?? '-', c.name);
        }
        for (const c of PRECISION.cases) {
          const i = c.input;
          const out = JSON.parse(
            sql(
              `select private.absence_precision(${i.verifiedAbsence},${i.verifiedFalseAlarm},${i.unknown})::text`,
            ),
          );
          assert.deepEqual(out, c.expect, c.name);
        }
      },
    );

    // ---------------------------------------------------------------- coverage, marked day by day by an owner or manager
    await check(
      'coverage: an owner or manager marks a gym-local day complete or partial; it is audited with the previous state; a desk, a stranger and a partial-mode gym are refused',
      async () => {
        const d = window7[0];
        const first = ok(await mark(gym, d, 'partial'), 'mark partial');
        assert.deepEqual(first, { date: d, state: 'partial', previous: null });
        const second = ok(await mark(gym, d, 'complete', manager), 'manager marks complete');
        assert.deepEqual(second, { date: d, state: 'complete', previous: 'partial' });
        const audit = rowsOf(
          sql,
          `select detail from public.gym_audit where gym_id='${gym}' and kind='coverage.mark' order by created_at`,
        );
        assert.equal(audit.length, 2);
        assert.deepEqual(Object.keys(audit[1].detail).sort(), ['date', 'previous', 'state']);
        assert.equal((await mark(gym, d, 'complete', desk)).status, 403);
        assert.equal((await mark(gym, d, 'complete', stranger)).status, 404);
        const partialMode = await mark(gymPartial, d, 'complete');
        assert.deepEqual(refusal(partialMode), { status: 422, hint: 'coverage_mode_partial' });
        const view = ok(await coverageOf(h, owner, gym, 14), 'gym_coverage_v1');
        assert.equal(view.mode, 'complete');
        assert.equal(view.days.length, 14);
        assert.deepEqual(Object.keys(view.days[0]).sort(), ['date', 'open', 'state']);
        assert.equal(view.days.find((x) => x.date === d).state, 'complete');
        assert.equal((await coverageOf(h, desk, gym)).status, 403);
        assert.equal((await coverageOf(h, stranger, gym)).status, 404);
      },
    );
    await check(
      'coverage: a future day, a day more than 60 days back and an unknown state are refused; a replayed command answers the same and a reused id with another body is refused',
      async () => {
        assert.deepEqual(refusal(await mark(gym, day(1))), {
          status: 422,
          hint: 'coverage_date_invalid',
        });
        assert.deepEqual(
          refusal(await mark(gym, day(0))),
          { status: 422, hint: 'coverage_date_invalid' },
          'today is still being captured',
        );
        assert.equal(
          (await mark(gym, day(-1))).status,
          200,
          'yesterday is the latest day that can be marked',
        );
        assert.deepEqual(refusal(await mark(gym, day(-61))), {
          status: 422,
          hint: 'coverage_date_invalid',
        });
        assert.equal((await mark(gym, day(-60))).status, 200);
        assert.equal((await mark(gym, window7[1], 'maybe')).status, 422);
        const id = randomUUID();
        const a = ok(await mark(gym, window7[1], 'complete', owner, id), 'first');
        const b = ok(await mark(gym, window7[1], 'complete', owner, id), 'replay');
        assert.deepEqual(a, b);
        assert.equal(
          Number(sql(`select count(*) from public.gym_audit where operation_id='${id}'`)),
          1,
          'the replay wrote no second audit row',
        );
        assert.equal(
          (await mark(gym, window7[1], 'partial', owner, id)).status,
          400,
          'a reused id with another body',
        );
      },
    );

    // ---------------------------------------------------------------- absence: the rule, the exclusions, the confidence
    const P = await withHistory(gym, 'Absent unknown coverage');
    await check(
      'absence: no counting visit in the last seven open dates, an adult with an active term of at least 14 days, gives a low-confidence alert while coverage is unknown (Low confidence - attendance may be incomplete)',
      async () => {
        for (const d of window7.slice(2)) ok(await mark(gym, d, 'complete'), 'mark');
        // Two window days are still unmarked or partial: window7[0] is complete from the coverage check, window7[1] complete. Make one unknown.
        sql(
          `delete from private.gym_coverage_days where gym_id='${gym}' and local_date='${window7[3]}'`,
        );
        const out = await sweep(gym);
        assert.ok(out.created >= 1);
        const c = await calls();
        const a = alertOf(c, P.memberId);
        assert.ok(a, 'P is on the list');
        assert.deepEqual(Object.keys(a).sort(), ALERT_KEYS);
        assert.equal(a.rule, 'absence');
        assert.equal(a.ruleVersion, 1);
        assert.equal(a.confidence, 'low');
        assert.deepEqual(a.confidenceReasons, ['capture_unknown', 'prior_visits_ok']);
        assert.deepEqual(a.coverageGaps, [window7[3]], 'the prompt names the unmarked day');
        assert.deepEqual([a.periodStart, a.periodEnd], [window7[0], window7[6]]);
        assert.deepEqual(
          [a.status, a.snoozedUntil, a.closedReason, a.latestOutcome],
          ['open', null, null, null],
        );
        assert.ok(c.absenceLow.some((x) => x.memberId === P.memberId));
        assert.equal(
          c.absenceHigh.some((x) => x.memberId === P.memberId),
          false,
        );
      },
    );
    const mk = {};
    await check(
      'absence: complete capture on all seven open dates and two prior visits is high confidence; one prior visit is low; the alert keeps its evidence period and rule version',
      async () => {
        ok(await mark(gym, window7[3], 'complete'), 'mark the last day');
        mk.q = await withHistory(gym, 'Absent high');
        mk.r = await withHistory(gym, 'Absent few prior', { prior: 1 });
        await sweep(gym);
        const c = await calls();
        const q = alertOf(c, mk.q.memberId);
        assert.deepEqual(
          [q.confidence, q.confidenceReasons],
          ['high', ['capture_complete', 'prior_visits_ok']],
        );
        assert.deepEqual(q.coverageGaps, []);
        const r = alertOf(c, mk.r.memberId);
        assert.deepEqual(
          [r.confidence, r.confidenceReasons],
          ['low', ['capture_complete', 'prior_visits_few']],
        );
        assert.ok(c.absenceHigh.some((x) => x.id === q.id));
        const stillP = alertOf(c, P.memberId);
        assert.equal(stillP.confidence, 'low', 'an alert keeps the confidence it was raised with');
        assert.equal(
          Number(
            sql(
              `select count(*) from private.gym_alerts where gym_id='${gym}' and member_id='${P.memberId}' and rule='absence'`,
            ),
          ),
          1,
          'the sweep raised P once',
        );
      },
    );
    await check(
      'absence: an archived, unknown-age, frozen, short-history, cancelled, lapsed, recently-visiting or term-less member is never on the list',
      async () => {
        const out = {};
        out.archived = await withHistory(gym, 'Excl archived');
        ok(
          await gymCmd(h, owner, gym, 'member.archive', {
            memberId: out.archived.memberId,
            expectedRevision: await revision(h, out.archived.memberId),
            archived: true,
          }),
          'archive',
        );
        const unknownAge = await memberWith(h, owner, gym, { name: 'Excl unknown age' });
        sql(`update public.gym_members set age_status='unknown' where id='${unknownAge.memberId}'`);
        out.unknownAge = { memberId: unknownAge.memberId };
        await termOf(h, owner, gym, unknownAge.memberId, plan60[gym], day(-40));
        await visits(
          gym,
          [12, 10].map((n) => ({ memberId: unknownAge.memberId, date: day(-n) })),
        );
        out.frozen = await withHistory(gym, 'Excl frozen');
        const freezeId = randomUUID();
        ok(
          await freezeCmd(h, owner, gym, 'request', {
            memberId: out.frozen.memberId,
            freezeId,
            membershipId: out.frozen.membershipId,
            startsOn: day(-1),
            endsOn: day(3),
            reason: 'Fixture freeze',
          }),
          'freeze request',
        );
        const pv = ok(
          await freezeCmd(
            h,
            owner,
            gym,
            'approve',
            { memberId: out.frozen.memberId, freezeId, shiftRenewals: false },
            { preview: true },
          ),
          'preview',
        );
        ok(
          await freezeCmd(h, owner, gym, 'approve', {
            memberId: out.frozen.memberId,
            freezeId,
            shiftRenewals: false,
            previewHash: pv.previewHash,
          }),
          'approve',
        );
        out.short = await withHistory(gym, 'Excl short history', { start: -10 });
        out.cancelled = await withHistory(gym, 'Excl cancelled');
        ok(
          await gymCmd(h, owner, gym, 'membership.cancel', {
            memberId: out.cancelled.memberId,
            expectedRevision: await revision(h, out.cancelled.memberId),
            membershipId: out.cancelled.membershipId,
            membershipRevision: Number(
              sql(
                `select revision from public.gym_memberships where id='${out.cancelled.membershipId}'`,
              ),
            ),
            effectiveDate: day(-2),
            reason: 'Fixture cancellation',
          }),
          'cancel',
        );
        out.lapsed = await withHistory(gym, 'Excl lapsed', { start: -40, plan: plan10 });
        out.visited = await withHistory(gym, 'Excl visited');
        await visits(gym, [{ memberId: out.visited.memberId, date: day(-3) }]);
        const noTerm = await memberWith(h, owner, gym, { name: 'Excl no term' });
        out.noTerm = { memberId: noTerm.memberId };
        await sweep(gym);
        const c = await calls();
        for (const [name, x] of Object.entries(out))
          assert.equal(alertOf(c, x.memberId), undefined, `${name} is not alerted`);
        assert.equal(
          Number(
            sql(
              `select count(*) from private.gym_alerts where gym_id='${gym}' and member_id in (${Object.values(
                out,
              )
                .map((x) => `'${x.memberId}'`)
                .join(',')})`,
            ),
          ),
          0,
        );
      },
    );
    await check(
      'absence: closed days are not counted, so the evidence period is the last seven OPEN dates (a gym closed on Sunday)',
      async () => {
        const x = await withHistory(gymSun, 'Sunday closed');
        await sweep(gymSun);
        const a = alertOf(await calls(gymSun), x.memberId);
        const open = lastOpenDates(day(0), [1, 2, 3, 4, 5, 6], 7);
        assert.deepEqual([a.periodStart, a.periodEnd], [open[0], open[6]]);
        assert.equal(
          open.some((d) => new Date(`${d}T00:00:00Z`).getUTCDay() === 0),
          false,
        );
        assert.equal(a.confidence, 'low');
        assert.deepEqual(a.coverageGaps, open, 'no day marked: every open day is a gap');
        // A counting visit on the closed Sunday inside the window is a visit: that member is not absent.
        const sunday = Array.from({ length: 10 }, (_, i) => addDays(open[0], i)).find(
          (d) => new Date(`${d}T00:00:00Z`).getUTCDay() === 0,
        );
        const comes = await withHistory(gymSun, 'Sunday visitor');
        await visits(gymSun, [{ memberId: comes.memberId, date: sunday }]);
        await sweep(gymSun);
        assert.equal(
          alertOf(await calls(gymSun), comes.memberId),
          undefined,
          'a visit on a closed day inside the window counts',
        );
      },
    );
    await check(
      'absence: an app-only (partial) gym never infers absence for an unlinked member, and a linked member is only ever low confidence',
      async () => {
        const unlinked = await memberWith(h, owner, gymPartial, { name: 'Partial unlinked' });
        await termOf(h, owner, gymPartial, unlinked.memberId, plan60[gymPartial], day(-40));
        const linked = await linkedAdult(h, sql, owner, gymPartial, notices, 'Partial linked');
        await termOf(h, owner, gymPartial, linked.memberId, plan60[gymPartial], day(-40));
        await visits(
          gymPartial,
          [12, 10].map((n) => ({ memberId: linked.memberId, date: day(-n) })),
        );
        await sweep(gymPartial);
        const c = await calls(gymPartial);
        assert.equal(
          alertOf(c, unlinked.memberId),
          undefined,
          'no app visits proves nothing about an unlinked member',
        );
        const a = alertOf(c, linked.memberId);
        assert.deepEqual(
          [a.confidence, a.confidenceReasons],
          ['low', ['gym_partial_mode', 'prior_visits_ok']],
        );
        assert.equal(c.absenceHigh.length, 0);
      },
    );
    await check(
      'absence: one alert per member and period: a second sweep adds none, a snooze defaults to 7 days and hides the alert, a resolve suppresses the same period, a later visit closes it',
      async () => {
        const s = await withHistory(gym, 'Lifecycle');
        await sweep(gym);
        await sweep(gym);
        assert.equal(
          Number(
            sql(
              `select count(*) from private.gym_alerts where gym_id='${gym}' and member_id='${s.memberId}'`,
            ),
          ),
          1,
        );
        const a = alertOf(await calls(), s.memberId);
        const snoozed = ok(
          await alertCmd(h, owner, gym, 'alert.snooze', { alertId: a.id }),
          'snooze',
        );
        assert.equal(snoozed.alertId, a.id);
        const seconds = Number(
          sql(
            `select extract(epoch from snoozed_until-now()) from private.gym_alerts where id='${a.id}'`,
          ),
        );
        assert.ok(seconds > 7 * 86400 - 120 && seconds <= 7 * 86400, `seven days: ${seconds}`);
        assert.equal(
          alertOf(await calls(), s.memberId),
          undefined,
          'a snoozed alert leaves the list',
        );
        await sweep(gym);
        assert.equal(
          Number(
            sql(
              `select count(*) from private.gym_alerts where gym_id='${gym}' and member_id='${s.memberId}'`,
            ),
          ),
          1,
          'snoozed: no duplicate',
        );
        sql(
          `update private.gym_alerts set snoozed_until=now()-interval '1 minute' where id='${a.id}'`,
        );
        assert.ok(alertOf(await calls(), s.memberId), 'an expired snooze is back on the list');
        ok(await alertCmd(h, owner, gym, 'alert.resolve', { alertId: a.id }), 'resolve');
        assert.equal(alertOf(await calls(), s.memberId), undefined);
        await sweep(gym);
        assert.equal(
          Number(
            sql(
              `select count(*) from private.gym_alerts where gym_id='${gym}' and member_id='${s.memberId}'`,
            ),
          ),
          1,
          'resolved: the same period raises no duplicate',
        );
        assert.equal(
          (await alertCmd(h, owner, gym, 'alert.snooze', { alertId: a.id })).status,
          422,
          'a resolved alert cannot be snoozed',
        );
        const v = await withHistory(gym, 'Visits later');
        // Raised as of yesterday (its evidence period ends the day before yesterday); a counting visit yesterday, which has passed, closes it.
        await sweep(gym, new Date(Date.now() - 86_400_000).toISOString());
        const av = alertOf(await calls(), v.memberId);
        assert.ok(av, 'the alert was raised as of yesterday');
        await visits(gym, [{ memberId: v.memberId, date: day(-1) }]);
        await sweep(gym);
        assert.equal(alertOf(await calls(), v.memberId), undefined);
        assert.deepEqual(
          rowsOf(sql, `select status,closed_reason from private.gym_alerts where id='${av.id}'`),
          [{ status: 'resolved', closed_reason: 'visited_since' }],
        );
      },
    );

    // ---------------------------------------------------------------- praise
    await check(
      'praise: three participation-eligible visits in the current Monday-to-Sunday week, never two, never one that was not eligible; a streak milestone after consecutive weeks of three',
      async () => {
        const wa = mondayOf(day(-28));
        const w1 = mondayOf(day(-14));
        const w2 = addDays(w1, 7);
        const w3 = addDays(w2, 7);
        const fresh = async (label, start) => {
          const x = await linkedAdult(h, sql, owner, gymPraise, notices, label);
          ageLink(sql, x.memberId, 60);
          await termOf(h, owner, gymPraise, x.memberId, plan60[gymPraise], start ?? day(-45));
          return x;
        };
        const three = await fresh('Praise three');
        const two = await fresh('Praise two');
        const outside = await fresh('Praise third outside the term', addDays(wa, 1));
        const streak = await fresh('Praise streak');
        const streak3 = await fresh('Praise three weeks');
        await visits(
          gymPraise,
          [0, 1, 2].map((n) => ({ memberId: three.memberId, date: addDays(wa, n) })),
        );
        await visits(
          gymPraise,
          [0, 1].map((n) => ({ memberId: two.memberId, date: addDays(wa, n) })),
        );
        await visits(
          gymPraise,
          [0, 1, 2].map((n) => ({ memberId: outside.memberId, date: addDays(wa, n) })),
        );
        for (const w of [w1, w2])
          await visits(
            gymPraise,
            [0, 2, 4].map((n) => ({ memberId: streak.memberId, date: addDays(w, n) })),
          );
        for (const w of [addDays(w1, -7), w1, w2])
          await visits(
            gymPraise,
            [0, 2, 4].map((n) => ({ memberId: streak3.memberId, date: addDays(w, n) })),
          );
        await sweep(gymPraise, instantAt(sql, addDays(wa, 4), '12:00', 'Asia/Kolkata'));
        let c = await calls(gymPraise);
        const p = alertOf(c, three.memberId);
        assert.deepEqual(
          [p.rule, p.periodStart, p.periodEnd, p.confidence],
          ['praise_weekly', wa, addDays(wa, 6), 'not_applicable'],
        );
        assert.deepEqual(
          refusal(
            await alertCmd(h, owner, gymPraise, 'alert.outcome', {
              alertId: p.id,
              disposition: 'contacted',
              verification: 'unknown',
              basis: 'none',
            }),
          ),
          { status: 422, hint: 'outcome_not_for_praise' },
          'praise is not an absence: it takes no outcome',
        );
        assert.equal(alertOf(c, two.memberId), undefined, 'two visits are not praise');
        assert.equal(
          alertOf(c, outside.memberId),
          undefined,
          'a visit outside the term is operational, not participation',
        );
        await sweep(gymPraise, instantAt(sql, addDays(w3, 2), '12:00', 'Asia/Kolkata'));
        c = await calls(gymPraise);
        const m = c.praise.find(
          (x) => x.memberId === streak.memberId && x.rule === 'praise_streak',
        );
        assert.ok(m, 'two closed weeks of three is a streak milestone');
        assert.deepEqual([m.milestone, m.periodStart, m.periodEnd], [2, w2, addDays(w2, 6)]);
        await sweep(gymPraise, instantAt(sql, addDays(w3, 2), '12:00', 'Asia/Kolkata'));
        assert.equal(
          Number(
            sql(
              `select count(*) from private.gym_alerts where gym_id='${gymPraise}' and member_id='${streak.memberId}' and rule='praise_streak'`,
            ),
          ),
          1,
        );
        assert.equal(
          c.absenceHigh.concat(c.absenceLow).some((x) => x.rule !== 'absence'),
          false,
        );
        assert.equal(
          Number(
            sql(
              `select count(*) from private.gym_alerts where gym_id='${gymPraise}' and member_id='${streak3.memberId}' and rule='praise_streak'`,
            ),
          ),
          0,
          'three closed weeks is not a milestone week (2, 4, 8, 12, 26, 52): no streak alert',
        );
      },
    );

    // ---------------------------------------------------------------- outcomes and precision
    const H = [];
    await check(
      'AC41: ten resolved contact outcomes (4 verified absence, 2 verified false alarm, 4 unknown) give precision 4/6 = 66.7% and coverage 6/10; unknown is shown and excluded',
      async () => {
        for (let i = 1; i <= 10; i += 1) H.push(await withHistory(gym, `Precision ${i}`));
        await sweep(gym);
        let c = await calls();
        const ids = H.map((x) => alertOf(c, x.memberId));
        assert.ok(ids.every((x) => x && x.confidence === 'high'));
        await visits(gym, [{ memberId: H[5].memberId, date: window7[2] }]);
        const outcome = (i, disposition, verification, basis, user = owner) =>
          alertCmd(h, user, gym, 'alert.outcome', {
            alertId: ids[i].id,
            disposition,
            verification,
            basis,
          });
        for (const [i, d, v, b] of [
          [0, 'contacted', 'verified_absence', 'member_confirmed_absence'],
          [1, 'contacted', 'verified_absence', 'member_confirmed_absence'],
          [2, 'no_response', 'verified_absence', 'complete_capture'],
          [3, 'no_response', 'verified_absence', 'complete_capture'],
          [4, 'already_attending', 'verified_false_alarm', 'member_confirmed_attendance'],
          [5, 'contacted', 'verified_false_alarm', 'verified_visit'],
          [6, 'contacted', 'unknown', 'none'],
          [7, 'no_response', 'unknown', 'none'],
          [8, 'wrong_number', 'unknown', 'none'],
          [9, 'declined', 'unknown', 'none'],
        ]) {
          const out = ok(await outcome(i, d, v, b), `outcome ${i}`);
          assert.deepEqual(Object.keys(out).sort(), [
            'alertId',
            'at',
            'basis',
            'disposition',
            'outcomeId',
            'verification',
          ]);
        }
        const p = ok(await precisionOf(h, owner, gym), 'precision');
        assert.deepEqual(p.high, {
          alerts: p.high.alerts,
          resolved: 10,
          verifiedAbsence: 4,
          verifiedFalseAlarm: 2,
          unknown: 4,
          precision: { numerator: 4, denominator: 6, percentTenths: 667 },
          coverage: { numerator: 6, denominator: 10 },
        });
        assert.ok(
          p.high.alerts >= 11,
          'the alerts without an outcome are counted as alerts, not as resolved',
        );
        c = await calls();
        const first = alertOf(c, H[0].memberId);
        assert.deepEqual(Object.keys(first.latestOutcome).sort(), OUTCOME_KEYS);
        assert.deepEqual(
          [
            first.latestOutcome.disposition,
            first.latestOutcome.verification,
            first.latestOutcome.basis,
          ],
          ['contacted', 'verified_absence', 'member_confirmed_absence'],
          'contact and verification are separate fields',
        );
      },
    );
    await check(
      'AC41: unknown never moves precision, a later outcome replaces an earlier one, not-contacted is not resolved, and low-confidence alerts are reported apart',
      async () => {
        const c = await calls();
        const lowAlert = alertOf(c, mk.r.memberId);
        ok(
          await alertCmd(h, owner, gym, 'alert.outcome', {
            alertId: lowAlert.id,
            disposition: 'contacted',
            verification: 'verified_absence',
            basis: 'member_confirmed_absence',
          }),
          'low outcome',
        );
        ok(
          await alertCmd(h, owner, gym, 'alert.outcome', {
            alertId: alertOf(c, mk.q.memberId).id,
            disposition: 'not_contacted',
            verification: 'unknown',
            basis: 'none',
          }),
          'not contacted',
        );
        for (let i = 0; i < 3; i += 1)
          ok(
            await alertCmd(h, owner, gym, 'alert.outcome', {
              alertId: alertOf(c, H[6].memberId).id,
              disposition: 'no_response',
              verification: 'unknown',
              basis: 'none',
            }),
            'no response again',
          );
        let p = ok(await precisionOf(h, owner, gym), 'precision');
        assert.deepEqual(
          [p.high.resolved, p.high.verifiedAbsence, p.high.verifiedFalseAlarm, p.high.unknown],
          [10, 4, 2, 4],
          'repeated no-response outcomes change nothing',
        );
        assert.deepEqual(p.high.precision, { numerator: 4, denominator: 6, percentTenths: 667 });
        assert.deepEqual(
          [p.low.resolved, p.low.verifiedAbsence, p.low.precision],
          [1, 1, { numerator: 1, denominator: 1, percentTenths: 1000 }],
        );
        ok(
          await alertCmd(h, owner, gym, 'alert.outcome', {
            alertId: alertOf(c, H[6].memberId).id,
            disposition: 'contacted',
            verification: 'verified_absence',
            basis: 'member_confirmed_absence',
          }),
          'supersede',
        );
        p = ok(await precisionOf(h, owner, gym), 'precision');
        assert.deepEqual(
          [p.high.verifiedAbsence, p.high.unknown, p.high.precision],
          [5, 3, { numerator: 5, denominator: 7, percentTenths: 714 }],
        );
        const none = ok(
          await precisionOf(h, owner, gymPartial),
          'precision of a gym with no outcome',
        );
        assert.deepEqual(
          [none.high.precision, none.high.coverage, none.low.precision],
          [null, null, null],
          'no invented 0%',
        );
        const dated = ok(
          await precisionOf(h, owner, gym, day(2), day(3)),
          'a window with no alerts',
        );
        assert.equal(dated.high.alerts, 0);
        assert.equal(dated.high.precision, null);
      },
    );
    await check(
      'outcomes: every refused combination answers 422 with the rule that was broken and stores nothing; the server verifies capture and visits itself',
      async () => {
        const c = await calls();
        const q = alertOf(c, mk.q.memberId);
        const before = Number(
          sql(`select count(*) from private.gym_alert_outcomes where gym_id='${gym}'`),
        );
        for (const x of RULES.cases.filter((r) => r.expect.refusal)) {
          const out = await alertCmd(h, owner, gym, 'alert.outcome', { alertId: q.id, ...x.input });
          assert.deepEqual(refusal(out), { status: 422, hint: x.expect.refusal }, x.name);
        }
        assert.equal(
          Number(sql(`select count(*) from private.gym_alert_outcomes where gym_id='${gym}'`)),
          before,
        );
        const pAlert = alertOf(c, P.memberId);
        // Capture is read live: P's evidence period has one day nobody marked (it was marked complete later), so it is unmarked again here.
        sql(
          `delete from private.gym_coverage_days where gym_id='${gym}' and local_date='${window7[3]}'`,
        );
        assert.deepEqual(
          refusal(
            await alertCmd(h, owner, gym, 'alert.outcome', {
              alertId: pAlert.id,
              disposition: 'no_response',
              verification: 'verified_absence',
              basis: 'complete_capture',
            }),
          ),
          { status: 422, hint: 'capture_not_complete' },
          'coverage was not complete for P',
        );
        ok(await mark(gym, window7[3], 'complete'), 'mark the day again');
        const noVisit = alertOf(c, H[7].memberId);
        assert.deepEqual(
          refusal(
            await alertCmd(h, owner, gym, 'alert.outcome', {
              alertId: noVisit.id,
              disposition: 'contacted',
              verification: 'verified_false_alarm',
              basis: 'verified_visit',
            }),
          ),
          { status: 422, hint: 'no_verified_visit' },
        );
        // Complete capture is read live: one day re-marked partial withdraws it, marking it complete again restores it.
        const d = window7[4];
        ok(await mark(gym, d, 'partial'), 'withdraw');
        assert.equal(
          (
            await alertCmd(h, owner, gym, 'alert.outcome', {
              alertId: q.id,
              disposition: 'no_response',
              verification: 'verified_absence',
              basis: 'complete_capture',
            })
          ).status,
          422,
        );
        ok(await mark(gym, d, 'complete'), 'restore');
        assert.equal(
          (
            await alertCmd(h, owner, gym, 'alert.outcome', {
              alertId: q.id,
              disposition: 'no_response',
              verification: 'verified_absence',
              basis: 'complete_capture',
            })
          ).status,
          200,
        );
      },
    );
    await check(
      'outcomes: they are append-only, replay by command id, accept no free text, and belong to the gym of the alert',
      async () => {
        const c = await calls();
        const a = alertOf(c, H[8].memberId);
        const id = randomUUID();
        const body = {
          alertId: a.id,
          disposition: 'wrong_number',
          verification: 'unknown',
          basis: 'none',
        };
        const first = ok(await alertCmd(h, owner, gym, 'alert.outcome', body, id), 'first');
        const again = ok(await alertCmd(h, owner, gym, 'alert.outcome', body, id), 'replay');
        assert.deepEqual(first, again);
        assert.equal(
          Number(
            sql(`select count(*) from private.gym_alert_outcomes where id='${first.outcomeId}'`),
          ),
          1,
        );
        assert.equal(
          (await alertCmd(h, owner, gym, 'alert.outcome', { ...body, disposition: 'declined' }, id))
            .status,
          400,
        );
        for (const extra of [{ note: 'called twice' }, { reason: 'x' }, { comment: 'x' }])
          assert.equal(
            (await alertCmd(h, owner, gym, 'alert.outcome', { ...body, ...extra })).status,
            422,
            JSON.stringify(extra),
          );
        assert.match(
          sql.fails(
            `update private.gym_alert_outcomes set disposition='declined' where id='${first.outcomeId}'`,
          ),
          /append-only/,
        );
        assert.match(
          sql.fails(`delete from private.gym_alert_outcomes where id='${first.outcomeId}'`),
          /append-only/,
        );
        assert.equal(
          (await alertCmd(h, owner, gym, 'alert.outcome', { ...body, alertId: randomUUID() }))
            .status,
          404,
        );
        const foreign = alertCmd(h, otherOwner, gymOther, 'alert.outcome', body);
        assert.equal(
          (await foreign).status,
          404,
          'an alert of another gym is not found in this one',
        );
        assert.equal((await alertCmd(h, desk, gym, 'alert.outcome', body)).status, 403);
        assert.equal((await alertCmd(h, stranger, gym, 'alert.outcome', body)).status, 404);
      },
    );

    // ---------------------------------------------------------------- hardening: tenancy, replay ownership, bounds, guards, empty gym
    await check(
      'hardening: snooze, resolve and outcome find no alert of another gym; a command id of another actor or gym is refused; snooze takes 1 to 30 whole days',
      async () => {
        const s = await withHistory(gym, 'Hardening');
        await sweep(gym);
        const a = alertOf(await calls(), s.memberId);
        assert.ok(a, 'control: the alert exists in this gym');
        assert.equal(
          (await alertCmd(h, otherOwner, gymOther, 'alert.snooze', { alertId: a.id })).status,
          404,
          'snooze, another gym',
        );
        assert.equal(
          (await alertCmd(h, otherOwner, gymOther, 'alert.resolve', { alertId: a.id })).status,
          404,
          'resolve, another gym',
        );
        assert.equal(
          (
            await alertCmd(h, otherOwner, gymOther, 'alert.outcome', {
              alertId: a.id,
              disposition: 'contacted',
              verification: 'unknown',
              basis: 'none',
            })
          ).status,
          404,
          'outcome, another gym',
        );
        const id = randomUUID();
        const body = { alertId: a.id, days: 3 };
        const first = ok(await alertCmd(h, owner, gym, 'alert.snooze', body, id), 'snooze 3 days');
        const seconds = Number(
          sql(
            `select extract(epoch from snoozed_until-now()) from private.gym_alerts where id='${a.id}'`,
          ),
        );
        assert.ok(seconds > 3 * 86400 - 120 && seconds <= 3 * 86400, `three days: ${seconds}`);
        assert.equal(
          (await alertCmd(h, manager, gym, 'alert.snooze', body, id)).status,
          400,
          'another actor of the same gym cannot reuse the id',
        );
        assert.equal(
          (await alertCmd(h, otherOwner, gymOther, 'alert.snooze', body, id)).status,
          400,
          'another gym cannot reuse the id',
        );
        assert.deepEqual(
          ok(await alertCmd(h, owner, gym, 'alert.snooze', body, id), 'replay'),
          first,
          'the owner replays it',
        );
        for (const days of [0, 31, -1, 2.5, '7', 365, null])
          assert.equal(
            (await alertCmd(h, owner, gym, 'alert.snooze', { alertId: a.id, days })).status,
            422,
            `days ${JSON.stringify(days)}`,
          );
        for (const days of [1, 30])
          assert.equal(
            (await alertCmd(h, owner, gym, 'alert.snooze', { alertId: a.id, days })).status,
            200,
            `days ${days}`,
          );
        assert.equal(
          (await alertCmd(h, owner, gym, 'alert.snooze', { alertId: a.id, note: 'later' })).status,
          422,
          'no free text on a snooze',
        );
        assert.equal(
          (await alertCmd(h, owner, gym, 'alert.resolve', { alertId: a.id, note: 'x' })).status,
          422,
        );
      },
    );
    await check(
      'hardening: a precision window that ends before it starts, a coverage read of 0 or 91 days, and a sweep with no clock are refused',
      async () => {
        assert.deepEqual(refusal(await precisionOf(h, owner, gym, day(0), day(-3))), {
          status: 422,
          hint: 'window_invalid',
        });
        for (const days of [0, 91, -5])
          assert.deepEqual(
            refusal(await coverageOf(h, owner, gym, days)),
            { status: 422, hint: 'coverage_days' },
            `days ${days}`,
          );
        for (const sweepName of ['gym_alert_sweep_v1', 'gym_renewal_sweep_v1'])
          assert.equal(
            (await adminRpc(h, sweepName, { p_now: null, p_gym: gym })).status,
            400,
            `${sweepName} needs a clock`,
          );
      },
    );
    await check(
      'hardening: a member needs 14 days of history: a term that started 14 days ago is alerted, one that started 13 days ago is not',
      async () => {
        const at14 = await withHistory(gym, 'History 14', { start: -14 });
        const at13 = await withHistory(gym, 'History 13', { start: -13 });
        await sweep(gym);
        const c = await calls();
        assert.ok(alertOf(c, at14.memberId), '14 days of history');
        assert.equal(alertOf(c, at13.memberId), undefined, '13 days of history');
      },
    );
    await check(
      'hardening: a counting visit that arrives late inside the evidence period closes the alert (visited_since); an alert keeps its evidence period against a direct edit',
      async () => {
        const v = await withHistory(gym, 'Late visit');
        await sweep(gym);
        const a = alertOf(await calls(), v.memberId);
        assert.ok(a, 'control: raised');
        assert.match(
          sql.fails(`update private.gym_alerts set period_start=period_start-1 where id='${a.id}'`),
          /keeps its evidence/,
        );
        assert.match(
          sql.fails(`update private.gym_alerts set confidence='low' where id='${a.id}'`),
          /keeps its evidence/,
        );
        assert.match(
          sql.fails(`update private.gym_alerts set rule_version=2 where id='${a.id}'`),
          /keeps its evidence/,
        );
        assert.match(sql.fails(`delete from private.gym_alerts where id='${a.id}'`), /not deleted/);
        assert.match(
          sql.fails(
            `insert into private.gym_alerts(gym_id,member_id,rule,period_start,period_end,confidence,confidence_reasons) select gym_id,member_id,rule,period_start-30,period_end-30,confidence,confidence_reasons from private.gym_alerts where id='${a.id}'`,
          ),
          /gym_alerts_one_live_absence/,
          'two live absence alerts for one member cannot exist',
        );
        await visits(gym, [{ memberId: v.memberId, date: a.periodStart }]);
        await sweep(gym);
        assert.equal(alertOf(await calls(), v.memberId), undefined);
        assert.deepEqual(
          rowsOf(sql, `select status,closed_reason from private.gym_alerts where id='${a.id}'`),
          [{ status: 'resolved', closed_reason: 'visited_since' }],
        );
      },
    );
    await check(
      'hardening: a gym with no members, no terms and no alerts answers every read with empty lists and no figure, not an error',
      async () => {
        const c = ok(await callsOf(h, owner, gymEmpty), 'calls');
        assert.deepEqual(
          [c.overdueRenewals, c.absenceHigh, c.absenceLow, c.praise],
          [[], [], [], []],
        );
        assert.equal(
          c.coverage.days.every((d) => d.state === null),
          true,
        );
        const p = ok(await precisionOf(h, owner, gymEmpty), 'precision');
        assert.deepEqual(
          [p.high.alerts, p.high.precision, p.high.coverage, p.low.precision],
          [0, null, null, null],
        );
        assert.deepEqual(ok(await remindersOf(h, owner, gymEmpty), 'reminders'), { reminders: [] });
        assert.equal(ok(await coverageOf(h, owner, gymEmpty, 7), 'coverage').days.length, 7);
        assert.deepEqual(await sweep(gymEmpty), {
          gyms: 1,
          created: 0,
          closed: 0,
          reopened: 0,
          failedGyms: 0,
        });
      },
    );

    await check(
      'hardening: the 14 days before the window count: a visit 14 days before its first day counts, one 15 days before does not, and the day before it counts',
      async () => {
        const ws = window7[0];
        const mk2 = async (label, dates) => {
          const { memberId } = await memberWith(h, owner, gym, { name: label });
          await termOf(h, owner, gym, memberId, plan60[gym], day(-40));
          await visits(
            gym,
            dates.map((date) => ({ memberId, date })),
          );
          return memberId;
        };
        const a = await mk2('Prior edge counted', [addDays(ws, -14), addDays(ws, -1)]);
        const b = await mk2('Prior edge outside', [addDays(ws, -15), addDays(ws, -1)]);
        const c = await mk2('Prior edge just inside', [addDays(ws, -14), addDays(ws, -13)]);
        await sweep(gym);
        const list = await calls();
        assert.equal(
          alertOf(list, a)?.confidence,
          'high',
          'two prior visits at the edges of the 14 days',
        );
        assert.equal(
          alertOf(list, b)?.confidence,
          'low',
          'the visit 15 days before does not count',
        );
        assert.equal(alertOf(list, c)?.confidence, 'high', 'both inside');
      },
    );
    await check(
      'hardening: an overdue renewal is listed for 60 days after the last included date and not on the 61st',
      async () => {
        const e60 = await withHistory(gym, 'Overdue 60', { start: -69, plan: plan10 });
        const e61 = await withHistory(gym, 'Overdue 61', { start: -70, plan: plan10 });
        const list = await calls();
        assert.equal(
          list.overdueRenewals.find((r) => r.memberId === e60.memberId)?.daysOverdue,
          60,
        );
        assert.equal(
          list.overdueRenewals.some((r) => r.memberId === e61.memberId),
          false,
        );
      },
    );

    // ---------------------------------------------------------------- hardening added after the first green run
    await check(
      'hardening: contactAllowed follows the member utility opt-out on every entry of the list (an opted-out member stays listed, but is not to be contacted)',
      async () => {
        const optOut = (memberId) =>
          sql(
            `insert into private.gym_member_prefs(gym_id,member_id,utility_messages) values('${gym}','${memberId}',false) on conflict(gym_id,member_id) do update set utility_messages=false`,
          );
        const overdueOut = await withHistory(gym, 'Opt-out overdue', { start: -40, plan: plan10 });
        const overdueIn = await withHistory(gym, 'Opt-in overdue', { start: -40, plan: plan10 });
        const absentOut = await withHistory(gym, 'Opt-out absent');
        const absentIn = await withHistory(gym, 'Opt-in absent');
        optOut(overdueOut.memberId);
        optOut(absentOut.memberId);
        await sweep(gym);
        const c = await calls();
        const renewalOf = (m) => c.overdueRenewals.find((r) => r.memberId === m.memberId);
        assert.equal(renewalOf(overdueOut)?.contactAllowed, false, 'opted out: overdue renewal');
        assert.equal(renewalOf(overdueIn)?.contactAllowed, true, 'opted in: overdue renewal');
        assert.equal(alertOf(c, absentOut.memberId)?.contactAllowed, false, 'opted out: absence');
        assert.equal(alertOf(c, absentIn.memberId)?.contactAllowed, true, 'opted in: absence');
        for (const a of allAlerts(c)) assert.equal(typeof a.contactAllowed, 'boolean');
      },
    );
    await check(
      'hardening: a member with an older term and a current term that was cancelled is not alerted (only the cancelled current term excludes them), and a resolved alert is not raised again by the next window',
      async () => {
        const { memberId } = await memberWith(h, owner, gym, { name: 'Cancelled current term' });
        await termOf(h, owner, gym, memberId, plan10, day(-60));
        const current = await termOf(h, owner, gym, memberId, plan60[gym], day(-40));
        await visits(
          gym,
          [12, 10].map((n) => ({ memberId, date: day(-n) })),
        );
        ok(
          await gymCmd(h, owner, gym, 'membership.cancel', {
            memberId,
            expectedRevision: await revision(h, memberId),
            membershipId: current,
            membershipRevision: Number(
              sql(`select revision from public.gym_memberships where id='${current}'`),
            ),
            effectiveDate: day(-2),
            reason: 'Fixture cancellation',
          }),
          'cancel',
        );
        const x = await withHistory(gym, 'Resolved then next window');
        const yesterday = new Date(Date.now() - 86_400_000).toISOString();
        await sweep(gym, yesterday);
        const first = alertOf(await calls(), x.memberId);
        assert.ok(first, 'raised as of yesterday');
        ok(await alertCmd(h, owner, gym, 'alert.resolve', { alertId: first.id }), 'resolve');
        await sweep(gym);
        assert.equal(alertOf(await calls(), memberId), undefined, 'cancelled current term');
        assert.equal(
          Number(
            sql(
              `select count(*) from private.gym_alerts where gym_id='${gym}' and member_id='${x.memberId}' and rule='absence'`,
            ),
          ),
          1,
          "today's window overlaps the resolved period, so it raises nothing new",
        );
      },
    );
    await check(
      'hardening: an offboarded gym refuses every alert command with 423 and the sweeps skip it',
      async () => {
        const off = await createGym(h, owner, gyms);
        sql(`update public.gyms set offboarded_at=now() where id='${off}'`);
        for (const [kind, payload] of [
          ['coverage.mark', { date: day(-1), state: 'complete' }],
          ['alert.resolve', { alertId: randomUUID() }],
          ['alert.snooze', { alertId: randomUUID() }],
          [
            'alert.outcome',
            {
              alertId: randomUUID(),
              disposition: 'contacted',
              verification: 'unknown',
              basis: 'none',
            },
          ],
        ])
          assert.equal((await alertCmd(h, owner, off, kind, payload)).status, 423, kind);
        assert.equal(ok(await sweepAlerts(h, off, new Date().toISOString()), 'sweep').gyms, 0);
      },
    );

    // ---------------------------------------------------------------- the list itself
    await check(
      "Today's calls: owner and manager only, strict keys, an overdue renewal listed until it is renewed, never for a cancelled or archived term",
      async () => {
        const overdue = await withHistory(gym, 'Overdue renewal', { start: -40, plan: plan10 });
        const renewed = await withHistory(gym, 'Renewed after lapse', { start: -40, plan: plan10 });
        await termOf(h, owner, gym, renewed.memberId, plan60[gym], day(-30));
        const c = await calls();
        assert.deepEqual(Object.keys(c).sort(), [
          'absenceHigh',
          'absenceLow',
          'asOf',
          'coverage',
          'overdueRenewals',
          'praise',
        ]);
        assert.equal(c.asOf, day(0));
        const row = c.overdueRenewals.find((r) => r.memberId === overdue.memberId);
        assert.deepEqual(row, {
          memberId: overdue.memberId,
          membershipId: overdue.membershipId,
          lastIncluded: day(-31),
          daysOverdue: 31,
          contactAllowed: true,
        });
        assert.equal(
          c.overdueRenewals.some((r) => r.memberId === renewed.memberId),
          false,
        );
        assert.deepEqual(Object.keys(c.coverage).sort(), ['days', 'mode']);
        for (const list of [c.absenceHigh, c.absenceLow, c.praise])
          for (const a of list) assert.deepEqual(Object.keys(a).sort(), ALERT_KEYS);
        assert.ok(
          c.absenceHigh.every((a, i, all) => i === 0 || all[i - 1].periodEnd >= a.periodEnd),
        );
        assert.equal((await calls(gym, manager)).asOf, day(0));
        assert.equal((await callsOf(h, desk, gym)).status, 403);
        assert.equal((await callsOf(h, stranger, gym)).status, 404);
        assert.equal((await precisionOf(h, desk, gym)).status, 403);
        assert.equal((await precisionOf(h, stranger, gym)).status, 404);
      },
    );
    await check(
      'the sweep is a service-role call: a signed-in owner, an anonymous caller and a stranger cannot run it',
      async () => {
        for (const user of [owner, manager, stranger])
          assert.equal((await h.rpc('gym_alert_sweep_v1', { p_gym: gym }, user.token)).status, 403);
        assert.notEqual(
          (
            await h.call('/rest/v1/rpc/gym_alert_sweep_v1', {
              method: 'POST',
              body: { p_gym: gym },
            })
          ).status,
          200,
        );
      },
    );
  } finally {
    const problems = await purgeGyms(h, gyms, options);
    if (problems.length) throw new Error(`Fixture cleanup needs attention: ${problems.join('; ')}`);
  }
}

export const main = (options) => runSuite('gym retention alerts', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
