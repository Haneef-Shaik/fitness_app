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
} from './gym-fixtures.mjs';
import { sqlOn } from './g18-fixtures.mjs';
import { daysPlan, linkedAdult } from './g19-fixtures.mjs';
import { savePlan } from './g17-fixtures.mjs';
import {
  addDays,
  captures,
  createGymIn,
  dispatchOf,
  instantAt,
  localDateOf,
  memberWith,
  reminderKey,
  remindersOf,
  rowsOf,
  sweepRenewals,
  termOf,
  zoneWithHour,
} from './g20-fixtures.mjs';
import { adminRpc } from './g18-fixtures.mjs';

// G20.api, part 1: once-only renewal reminders in gym local hours (PRD 13.1, 14.2; AC10, AC36). A reminder is planned for D-7, D-3, D0 and
// D+3 around the LAST INCLUDED date (the exclusive end minus one day), queued once per gym/member/membership/purpose/offset on its due
// date between 10:00 and 20:00 gym time, sent only inside 09:00 to 20:00, suppressed when it no longer applies, and never sent late.
// The sweep takes an injected clock (service role only); the claim uses the real clock, so the claim checks pick a time zone whose
// local hour is right for the case at run time. Written BEFORE the migrations (red first): see docs/evidence/G20.api/red.txt.

const read = (name) =>
  JSON.parse(
    readFileSync(new URL(`../../packages/domain/fixtures/${name}`, import.meta.url), 'utf8'),
  );
const SCHEDULE = read('renewal-schedule.v1.json');
const REMINDER_KEYS = [
  'dueDate',
  'lastIncluded',
  'memberId',
  'membershipId',
  'offsetDays',
  'reason',
  'runAfter',
  'scheduleVersion',
  'status',
];

export async function suite({ h, check, options }) {
  const notices = await noticeVersions(h);
  const gyms = [];
  const sql = sqlOn(options);
  try {
    const make = (label) => activeAccount(h, label, notices);
    const [owner, manager, desk, stranger] = await Promise.all(
      ['owner', 'manager', 'desk', 'stranger'].map(make),
    );
    const grant = async (gym) => {
      await grantRole(h, gym, manager, 'manager');
      await grantRole(h, gym, desk, 'front_desk');
      return gym;
    };
    const gymFin = await grant(await createGym(h, owner, gyms));
    const gymWin = await grant(await createGym(h, owner, gyms));
    const gymNy = await grant(await createGymIn(h, owner, gyms, 'America/New_York'));
    const planMonth = await savePlan(h, owner, gymFin, {});
    const plan30 = {
      [gymWin]: await daysPlan(h, owner, gymWin, 30),
      [gymNy]: await daysPlan(h, owner, gymNy, 30),
    };
    const reminders = async (gym, memberId) =>
      ok(await remindersOf(h, owner, gym, memberId), 'gym_renewal_reminders_v1').reminders;
    const byOffset = (list) => Object.fromEntries(list.map((r) => [r.offsetDays, r]));
    const sweep = async (gym, now) => ok(await sweepRenewals(h, gym, now), 'renewal sweep');
    /** A member with a phone and a 30-day term whose LAST INCLUDED date is `last` (so it starts 29 days before). */
    const endingOn = async (gym, last, label = 'Ends') => {
      const { memberId } = await memberWith(h, owner, gym, { name: label });
      const membershipId = await termOf(h, owner, gym, memberId, plan30[gym], addDays(last, -29));
      return { memberId, membershipId, last };
    };
    const key = (gym, x, offset) => reminderKey(gym, x.memberId, x.membershipId, offset);

    // ---------------------------------------------------------------- finance: the dates
    await check(
      'AC36: the reminder dates follow the finance rule for every fixture term (31 January to 28 February included, a leap day, a year end)',
      async () => {
        assert.ok(SCHEDULE.cases.length >= 8);
        for (const c of SCHEDULE.cases) {
          const ends = sql(
            `select private.membership_end('${c.startsOn}'::date,${c.durationValue},'${c.durationUnit}')::text`,
          );
          assert.equal(ends, c.endsOn, `${c.name}: the exclusive end`);
          for (const offset of SCHEDULE.offsets) {
            const due = sql(`select private.renewal_due('${ends}'::date,${offset})::text`);
            assert.equal(due, c.reminders[String(offset)], `${c.name}: D${offset}`);
          }
        }
      },
    );

    const jan = await (async () => {
      const { memberId } = await memberWith(h, owner, gymFin, { name: 'January 31' });
      const membershipId = await termOf(h, owner, gymFin, memberId, planMonth, '2027-01-31');
      return { memberId, membershipId };
    })();
    await check(
      'AC36: a monthly term sold on 31 January 2027 is valid through 28 February (stored end 1 March); the reminders are planned for 21 Feb, 25 Feb, 28 Feb and 3 Mar',
      async () => {
        assert.equal(
          sql(`select ends_on::text from public.gym_memberships where id='${jan.membershipId}'`),
          '2027-03-01',
          'finance stored the exclusive end 1 March',
        );
        const early = await sweep(gymFin, '2027-02-14T05:00:00Z');
        assert.equal(early.queued, 0);
        assert.deepEqual(
          await reminders(gymFin, jan.memberId),
          [],
          'a term that ends in two weeks has no reminder rows yet',
        );
        await sweep(gymFin, '2027-02-21T05:00:00Z');
        const list = await reminders(gymFin, jan.memberId);
        assert.deepEqual(
          list.map((r) => [r.offsetDays, r.dueDate, r.lastIncluded]),
          [
            [-7, '2027-02-21', '2027-02-28'],
            [-3, '2027-02-25', '2027-02-28'],
            [0, '2027-02-28', '2027-02-28'],
            [3, '2027-03-03', '2027-02-28'],
          ],
        );
        for (const r of list) assert.deepEqual(Object.keys(r).sort(), REMINDER_KEYS);
      },
    );

    await check(
      'AC10: one logical dispatch per due key: the same sweep twice, and the next day, queue the D-7 reminder once, at 10:00 gym time',
      async () => {
        const k = reminderKey(gymFin, jan.memberId, jan.membershipId, -7);
        const rows = dispatchOf(sql, k);
        assert.equal(rows.length, 1, 'D-7 was queued by the 21 February sweep');
        assert.equal(rows[0].status, 'queued');
        assert.equal(new Date(rows[0].run_after).toISOString(), '2027-02-21T04:30:00.000Z');
        assert.equal(rows[0].purpose, 'renewal');
        const again = await sweep(gymFin, '2027-02-21T05:00:00Z');
        assert.equal(again.queued, 0, 'the same instant again queues nothing');
        const later = await sweep(gymFin, '2027-02-21T11:00:00Z');
        assert.equal(later.queued, 0);
        const nextDay = await sweep(gymFin, '2027-02-22T05:00:00Z');
        assert.equal(nextDay.queued, 0, 'the next day does not queue D-7 again');
        assert.equal(dispatchOf(sql, k).length, 1);
        assert.equal(
          Number(
            sql(
              `select count(*) from private.message_dispatches where gym_id='${gymFin}' and member_id='${jan.memberId}'`,
            ),
          ),
          1,
        );
      },
    );

    await check(
      'AC10: each due date queues exactly its own offset, and the message names the last included date, not the stored end',
      async () => {
        for (const [now, offset] of [
          ['2027-02-25T05:00:00Z', -3],
          ['2027-02-28T05:00:00Z', 0],
          ['2027-03-03T05:00:00Z', 3],
        ]) {
          const out = await sweep(gymFin, now);
          assert.equal(out.queued, 1, `${now} queues one reminder`);
          const rows = dispatchOf(sql, reminderKey(gymFin, jan.memberId, jan.membershipId, offset));
          assert.equal(rows.length, 1, `D${offset}`);
          assert.equal(
            rows[0].body,
            'Your Disposable tenancy fixture membership runs to 28 February 2027. Please renew at the front desk to keep your place.',
          );
        }
        const keys = rowsOf(
          sql,
          `select logical_key from private.message_dispatches where member_id='${jan.memberId}' order by run_after`,
        ).map((r) => r.logical_key);
        assert.deepEqual(
          keys,
          [-7, -3, 0, 3].map((o) => reminderKey(gymFin, jan.memberId, jan.membershipId, o)),
          'gym/member/membership/purpose/offset, no date and no version in the key',
        );
        const list = byOffset(await reminders(gymFin, jan.memberId));
        // Nothing claimed them (their run times are in 2027), so each earlier reminder was suppressed by the next day's sweep rather than left to
        // be sent late; only the reminder of the last sweep day is still queued.
        assert.deepEqual(
          [-7, -3, 0, 3].map((o) => [list[o].status, list[o].reason]),
          [
            ['suppressed', 'PAST_DUE'],
            ['suppressed', 'PAST_DUE'],
            ['suppressed', 'PAST_DUE'],
            ['queued', null],
          ],
        );
        const renewal = await termOf(h, owner, gymFin, jan.memberId, planMonth, '2027-03-01');
        assert.equal(
          sql(`select ends_on::text from public.gym_memberships where id='${renewal}'`),
          '2027-04-01',
          'the renewal starts on the previous exclusive end and is valid through 31 March',
        );
      },
    );

    // ---------------------------------------------------------------- the window, at the sweep
    const a = await endingOn(gymWin, '2027-04-30', 'Window A');
    const b = await endingOn(gymWin, '2027-05-01', 'Window B');
    const c = await endingOn(gymWin, '2027-05-02', 'Window C');
    await check(
      'AC10: the reminder is queued from 10:00 to just before 20:00 gym time (Asia/Kolkata), not at 09:59:59 and not at 20:00:00',
      async () => {
        const before = await sweep(gymWin, '2027-04-23T04:29:59Z');
        assert.equal(before.queued, 0, '09:59:59 IST');
        assert.equal(dispatchOf(sql, key(gymWin, a, -7)).length, 0);
        const at = await sweep(gymWin, '2027-04-23T04:30:00Z');
        assert.equal(at.queued, 1, '10:00:00 IST');
        assert.equal(
          new Date(dispatchOf(sql, key(gymWin, a, -7))[0].run_after).toISOString(),
          '2027-04-23T04:30:00.000Z',
        );
        assert.equal((await sweep(gymWin, '2027-04-24T14:29:59Z')).queued, 1, '19:59:59 IST');
        assert.equal(dispatchOf(sql, key(gymWin, b, -7)).length, 1);
        assert.equal((await sweep(gymWin, '2027-04-25T14:30:00Z')).queued, 0, '20:00:00 IST');
        assert.equal(dispatchOf(sql, key(gymWin, c, -7)).length, 0);
      },
    );
    await check(
      'AC10: a reminder missed for the whole window is skipped, never sent late (the next day marks it skipped)',
      async () => {
        assert.equal(byOffset(await reminders(gymWin, c.memberId))[-7].status, 'planned');
        const next = await sweep(gymWin, '2027-04-26T05:00:00Z');
        assert.equal(next.queued, 0);
        const d7 = byOffset(await reminders(gymWin, c.memberId))[-7];
        assert.deepEqual([d7.status, d7.reason], ['skipped', 'PAST_DUE']);
        assert.equal(dispatchOf(sql, key(gymWin, c, -7)).length, 0, 'no D-7 dispatch ever exists');
        assert.equal((await sweep(gymWin, '2027-05-20T05:00:00Z')).queued, 0);
        assert.equal(dispatchOf(sql, key(gymWin, c, -7)).length, 0);
      },
    );
    await check(
      'AC10: a term imported late sends no backdated reminder: the offsets already past are skipped and the later ones are planned',
      async () => {
        const imp = await endingOn(gymWin, '2027-05-15', 'Imported late');
        await sweep(gymWin, '2027-05-10T05:00:00Z');
        const list = byOffset(await reminders(gymWin, imp.memberId));
        assert.deepEqual(
          [-7, -3, 0, 3].map((o) => [list[o].status, list[o].reason]),
          [
            ['skipped', 'PAST_DUE'],
            ['planned', null],
            ['planned', null],
            ['planned', null],
          ],
        );
        assert.equal(dispatchOf(sql, key(gymWin, imp, -7)).length, 0);
        assert.equal(
          (await sweep(gymWin, '2027-05-12T05:00:00Z')).queued,
          1,
          'D-3 is due and queued',
        );
        assert.equal(dispatchOf(sql, key(gymWin, imp, -7)).length, 0, 'D-7 still never exists');
        assert.equal(dispatchOf(sql, key(gymWin, imp, -3)).length, 1);
      },
    );

    // ---------------------------------------------------------------- time zones
    await check(
      'AC10: the due date is the gym-local date, not the UTC date: 00:30 IST on the 24th is the 23rd in UTC and sends nothing for the 23rd',
      async () => {
        const onTime = await endingOn(gymWin, '2027-06-30', 'Midnight on time');
        assert.equal(
          (await sweep(gymWin, '2027-06-23T05:00:00Z')).queued,
          1,
          '10:30 IST on the 23rd: D-7 is queued',
        );
        // A second member is first seen only after midnight gym time: 19:00Z on the 23rd is already the 24th in India.
        const late = await endingOn(gymWin, '2027-06-30', 'Midnight late');
        const crossing = await sweep(gymWin, '2027-06-23T19:00:00Z');
        assert.equal(crossing.queued, 0, 'by UTC it is still the 23rd, but the gym is on the 24th');
        const row = byOffset(await reminders(gymWin, late.memberId))[-7];
        assert.deepEqual(
          [row.status, row.reason, row.dueDate],
          ['skipped', 'PAST_DUE', '2027-06-23'],
        );
        assert.equal(dispatchOf(sql, key(gymWin, late, -7)).length, 0);
        assert.equal(dispatchOf(sql, key(gymWin, onTime, -7)).length, 1);
      },
    );
    await check(
      'AC10: a gym in a daylight-saving zone (America/New_York): 10:00 EST is 15:00Z, 10:00 EDT on 14 March 2027 is 14:00Z',
      async () => {
        const x = await endingOn(gymNy, '2027-03-11', 'New York');
        await sweep(gymNy, '2027-03-04T16:00:00Z');
        const d7 = dispatchOf(sql, key(gymNy, x, -7));
        assert.equal(d7.length, 1);
        assert.equal(new Date(d7[0].run_after).toISOString(), '2027-03-04T15:00:00.000Z', 'EST');
        assert.equal((await sweep(gymNy, '2027-03-14T13:59:59Z')).queued, 0, '09:59:59 EDT');
        assert.equal((await sweep(gymNy, '2027-03-14T14:00:00Z')).queued, 1, '10:00:00 EDT');
        const d3 = dispatchOf(sql, key(gymNy, x, 3));
        assert.equal(new Date(d3[0].run_after).toISOString(), '2027-03-14T14:00:00.000Z', 'EDT');
        assert.equal(
          (await sweep(gymNy, '2027-03-14T22:30:00Z')).queued,
          0,
          '18:30 EDT: nothing new',
        );
      },
    );
    await check(
      'AC10: a gym in a daylight-saving zone on the fall-back day (7 November 2027): 10:00 EDT is 14:00Z before, 10:00 EST is 15:00Z on the day',
      async () => {
        const x = await endingOn(gymNy, '2027-11-07', 'New York fall back');
        await sweep(gymNy, '2027-10-31T14:00:00Z');
        const d7 = dispatchOf(sql, key(gymNy, x, -7));
        assert.equal(new Date(d7[0].run_after).toISOString(), '2027-10-31T14:00:00.000Z', 'EDT');
        assert.equal((await sweep(gymNy, '2027-11-07T14:59:59Z')).queued, 0, '09:59:59 EST');
        assert.equal((await sweep(gymNy, '2027-11-07T15:00:00Z')).queued, 1, '10:00:00 EST');
        const d0 = dispatchOf(sql, key(gymNy, x, 0));
        assert.equal(new Date(d0[0].run_after).toISOString(), '2027-11-07T15:00:00.000Z', 'EST');
      },
    );
    await check(
      'AC10: the sending window is [09:00, 20:00) gym time, tested at fixed instants in two zones across the clock change',
      async () => {
        const open = (zone, at) =>
          sql(`select private.renewal_window_open('${zone}','${at}'::timestamptz)`);
        for (const [zone, at, want] of [
          ['Asia/Kolkata', '2027-02-21T03:29:59Z', 'f'],
          ['Asia/Kolkata', '2027-02-21T03:30:00Z', 't'],
          ['Asia/Kolkata', '2027-02-21T14:29:59Z', 't'],
          ['Asia/Kolkata', '2027-02-21T14:30:00Z', 'f'],
          ['America/New_York', '2027-03-13T13:59:59Z', 'f'],
          ['America/New_York', '2027-03-13T14:00:00Z', 't'],
          ['America/New_York', '2027-03-14T12:59:59Z', 'f'],
          ['America/New_York', '2027-03-14T13:00:00Z', 't'],
          ['America/New_York', '2027-03-14T23:59:59Z', 't'],
          ['America/New_York', '2027-03-15T00:00:00Z', 'f'],
        ])
          assert.equal(open(zone, at), want, `${zone} ${at}`);
      },
    );

    // ---------------------------------------------------------------- the real clock: sent once, only inside the window
    const zoneIn = zoneWithHour(sql, 12, 16);
    const gymIn = await grant(await createGymIn(h, owner, gyms, zoneIn));
    plan30[gymIn] = await daysPlan(h, owner, gymIn, 30);
    const localToday = (zone) => localDateOf(new Date(), zone);
    /** A queued D-7 reminder due today in the gym's zone (the term's last included date is today + 7). */
    const dueToday = async (gym, zone, label) => {
      const x = await endingOn(gym, addDays(localToday(zone), 7), label);
      const out = await sweep(gym, new Date().toISOString());
      return { ...x, out };
    };
    const claimAll = async () =>
      ok(
        await adminRpc(h, 'message_dispatch_test_v1', {
          p_worker: 'g20-renewals',
          p_limit: 100,
          p_scenario: 'accept',
        }),
        'dispatch',
      );

    await check(
      'AC10: replays send nothing twice: queue, send, then sweep and send again, and the provider holds one message for the key',
      async () => {
        const x = await dueToday(gymIn, zoneIn, 'Sent once');
        assert.equal(x.out.queued, 1);
        await claimAll();
        const k = key(gymIn, x, -7);
        assert.equal(dispatchOf(sql, k)[0].status, 'sent');
        assert.equal(captures(sql, k), 1);
        await claimAll();
        assert.equal((await sweep(gymIn, new Date().toISOString())).queued, 0);
        await claimAll();
        assert.equal(captures(sql, k), 1, 'still one message for the key');
        assert.equal(dispatchOf(sql, k).length, 1);
        const row = dispatchOf(sql, k)[0];
        assert.deepEqual([row.class, row.purpose], ['utility', 'renewal']);
        assert.equal(byOffset(await reminders(gymIn, x.memberId))[-7].status, 'sent');
      },
    );
    await check(
      'AC10: no marketing: every reminder uses a utility template, and a marketing purpose to a gym-supplied number is refused by the guard',
      async () => {
        const bad = sql(
          `select count(*) from private.message_dispatches d join private.message_templates t on t.purpose=d.purpose and t.language=d.template_language and t.version=d.template_version where d.purpose='renewal' and d.logical_key ~ '/renewal/' and t.class<>'utility'`,
        );
        assert.equal(bad, '0');
        const reminderCount = Number(
          sql(
            `select count(*) from private.message_dispatches where purpose='renewal' and logical_key ~ '/renewal/'`,
          ),
        );
        assert.ok(reminderCount >= 4, 'control: the sweeps above queued reminders to look at');
        const refused = sql.fails(
          `select private.message_purpose_guard('renewal','marketing','gym_supplied')`,
        );
        assert.match(refused, /marketing/i);
        const sources = rowsOf(
          sql,
          `select distinct recipient_source from private.message_dispatches where logical_key ~ '/renewal/'`,
        ).map((r) => r.recipient_source);
        assert.ok(sources.every((s) => s !== 'member_marketing_opt_in'));
      },
    );

    const zoneLate = zoneWithHour(sql, 21, 22);
    const zoneEarly = zoneWithHour(sql, 1, 5);
    const gymLate = await grant(await createGymIn(h, owner, gyms, zoneLate));
    const gymEarly = await grant(await createGymIn(h, owner, gyms, zoneEarly));
    plan30[gymLate] = await daysPlan(h, owner, gymLate, 30);
    plan30[gymEarly] = await daysPlan(h, owner, gymEarly, 30);
    await check(
      'AC10: a reminder queued earlier is not sent after 20:00 gym time, and the next day it is suppressed, not sent late',
      async () => {
        const x = await endingOn(gymLate, addDays(localToday(zoneLate), 7), 'After hours');
        const noon = instantAt(sql, localToday(zoneLate), '12:00', zoneLate);
        assert.equal((await sweep(gymLate, noon)).queued, 1);
        await claimAll();
        const k = key(gymLate, x, -7);
        assert.equal(
          dispatchOf(sql, k)[0].status,
          'queued',
          'claimed after 20:00 local: left queued',
        );
        assert.equal(captures(sql, k), 0);
        assert.ok(
          new Date(dispatchOf(sql, k)[0].run_after) > new Date(),
          'a deferred reminder leaves the head of the queue, so it cannot starve other messages',
        );
        const tomorrow = instantAt(sql, addDays(localToday(zoneLate), 1), '12:00', zoneLate);
        await sweep(gymLate, tomorrow);
        const row = dispatchOf(sql, k)[0];
        assert.deepEqual([row.status, row.reason], ['suppressed', 'PAST_DUE']);
        await claimAll();
        assert.equal(captures(sql, k), 0);
      },
    );
    await check(
      'AC10: a reminder is not sent before 09:00 gym time even when its run time has passed',
      async () => {
        const x = await endingOn(gymEarly, addDays(localToday(zoneEarly), 7), 'Before hours');
        const noon = instantAt(sql, localToday(zoneEarly), '12:00', zoneEarly);
        assert.equal((await sweep(gymEarly, noon)).queued, 1);
        const k = key(gymEarly, x, -7);
        sql(
          `update private.message_dispatches set run_after=now()-interval '1 hour' where logical_key='${k}'`,
        );
        await claimAll();
        assert.equal(
          dispatchOf(sql, k)[0].status,
          'queued',
          'local time is before 09:00: left queued',
        );
        assert.equal(captures(sql, k), 0);
      },
    );

    await check(
      'AC10: a reminder nobody claimed on its day is suppressed at the claim of a later day (PAST_DUE), even inside the window, and nothing is sent',
      async () => {
        // The term is valid through five days from today, so its D-7 reminder was due two days ago. It was queued then; the scheduler was down since.
        const x = await endingOn(gymIn, addDays(localToday(zoneIn), 5), 'Missed claim');
        const k = key(gymIn, x, -7);
        const then = instantAt(sql, addDays(localToday(zoneIn), -2), '12:00', zoneIn);
        assert.equal((await sweep(gymIn, then)).queued >= 1, true);
        assert.equal(dispatchOf(sql, k)[0].status, 'queued');
        sql(
          `update private.message_dispatches set run_after=now()-interval '1 hour' where logical_key='${k}'`,
        );
        await claimAll();
        const row = dispatchOf(sql, k)[0];
        assert.deepEqual([row.status, row.reason], ['suppressed', 'PAST_DUE']);
        assert.equal(captures(sql, k), 0);
      },
    );

    await check(
      'AC10: the claim gate decides at fixed gym-time instants: 08:59:59 and 20:00:00 wait, 09:00:00 and 19:59:59 send, the next day is past due, the day before waits',
      async () => {
        const today = localToday(zoneIn);
        const x = await endingOn(gymIn, addDays(today, 7), 'Gate edges');
        await sweep(gymIn, new Date().toISOString());
        const id = sql(
          `select id from private.message_dispatches where logical_key='${key(gymIn, x, -7)}'`,
        );
        const gate = (date, time) =>
          sql(
            `select coalesce(private.renewal_gate('${id}','${instantAt(sql, date, time, zoneIn)}'::timestamptz),'send')`,
          );
        for (const [date, time, want] of [
          [today, '08:59:59', 'DEFER'],
          [today, '09:00:00', 'send'],
          [today, '19:59:59', 'send'],
          [today, '20:00:00', 'DEFER'],
          [addDays(today, 1), '12:00:00', 'PAST_DUE'],
          [addDays(today, -1), '12:00:00', 'DEFER'],
        ])
          assert.equal(gate(date, time), want, `${date} ${time}`);
      },
    );

    // ---------------------------------------------------------------- invalidated reminders are suppressed
    const queued = async (label, after = async () => {}) => {
      const x = await endingOn(gymIn, addDays(localToday(zoneIn), 7), label);
      assert.equal((await sweep(gymIn, new Date().toISOString())).queued >= 1, true);
      const k = key(gymIn, x, -7);
      assert.equal(dispatchOf(sql, k)[0].status, 'queued');
      await after(x);
      await claimAll();
      return { x, k, row: dispatchOf(sql, k)[0] };
    };
    await check(
      'AC10: a renewal before the claim suppresses the reminder (RENEWED) and nothing is sent',
      async () => {
        const out = await queued('Renewed', async (x) => {
          await termOf(h, owner, gymIn, x.memberId, plan30[gymIn], addDays(x.last, 1));
        });
        assert.deepEqual([out.row.status, out.row.reason], ['suppressed', 'RENEWED']);
        assert.equal(captures(sql, out.k), 0);
      },
    );
    await check(
      'AC10: a cancellation, an archive and a freeze that covers the day each suppress the reminder with their own reason',
      async () => {
        const cancelled = await queued('Cancelled', async (x) => {
          ok(
            await gymCmd(h, owner, gymIn, 'membership.cancel', {
              memberId: x.memberId,
              expectedRevision: await revision(h, x.memberId),
              membershipId: x.membershipId,
              membershipRevision: Number(
                sql(`select revision from public.gym_memberships where id='${x.membershipId}'`),
              ),
              effectiveDate: localToday(zoneIn),
              reason: 'Fixture cancellation',
            }),
            'cancel',
          );
        });
        assert.deepEqual([cancelled.row.status, cancelled.row.reason], ['suppressed', 'CANCELLED']);
        const archived = await queued('Archived', async (x) => {
          ok(
            await gymCmd(h, owner, gymIn, 'member.archive', {
              memberId: x.memberId,
              expectedRevision: await revision(h, x.memberId),
              archived: true,
            }),
            'archive',
          );
        });
        assert.deepEqual([archived.row.status, archived.row.reason], ['suppressed', 'ARCHIVED']);
        const frozen = await queued('Frozen', async (x) => {
          const freezeId = randomUUID();
          ok(
            await freezeCmd(h, owner, gymIn, 'request', {
              memberId: x.memberId,
              freezeId,
              membershipId: x.membershipId,
              startsOn: localToday(zoneIn),
              endsOn: addDays(localToday(zoneIn), 3),
              reason: 'Fixture freeze',
            }),
            'freeze request',
          );
          const pv = ok(
            await freezeCmd(
              h,
              owner,
              gymIn,
              'approve',
              { memberId: x.memberId, freezeId, shiftRenewals: false },
              { preview: true },
            ),
            'preview',
          );
          ok(
            await freezeCmd(h, owner, gymIn, 'approve', {
              memberId: x.memberId,
              freezeId,
              shiftRenewals: false,
              previewHash: pv.previewHash,
            }),
            'approve',
          );
        });
        assert.deepEqual([frozen.row.status, frozen.row.reason], ['suppressed', 'FROZEN']);
        for (const o of [cancelled, archived, frozen]) assert.equal(captures(sql, o.k), 0);
      },
    );
    await check(
      'AC10: a member who opted out of utility messages, and a register row with no phone, get no reminder (OPTED_OUT, NO_PHONE)',
      async () => {
        const linked = await linkedAdult(h, sql, owner, gymIn, notices, 'Opted out');
        const mid = await termOf(
          h,
          owner,
          gymIn,
          linked.memberId,
          plan30[gymIn],
          addDays(localToday(zoneIn), -22),
        );
        ok(
          await h.rpc('gym_utility_set_v1', { p_gym: gymIn, p_enabled: false }, linked.user.token),
          'opt out',
        );
        const nophone = await memberWith(h, owner, gymIn, { name: 'No phone', phone: false });
        const nid = await termOf(
          h,
          owner,
          gymIn,
          nophone.memberId,
          plan30[gymIn],
          addDays(localToday(zoneIn), -22),
        );
        await sweep(gymIn, new Date().toISOString());
        await claimAll();
        const ko = reminderKey(gymIn, linked.memberId, mid, -7);
        const kn = reminderKey(gymIn, nophone.memberId, nid, -7);
        assert.deepEqual(
          [dispatchOf(sql, ko)[0].status, dispatchOf(sql, ko)[0].reason],
          ['suppressed', 'OPTED_OUT'],
        );
        assert.deepEqual(
          [dispatchOf(sql, kn)[0].status, dispatchOf(sql, kn)[0].reason],
          ['suppressed', 'NO_PHONE'],
        );
        assert.equal(captures(sql, ko) + captures(sql, kn), 0);
      },
    );
    await check(
      'AC10: the sweep itself suppresses the unsent offsets of a renewed term (void RENEWED) and the queued one (suppressed RENEWED), before any claim',
      async () => {
        const x = await endingOn(gymIn, addDays(localToday(zoneIn), 7), 'Early renewal');
        await sweep(gymIn, new Date().toISOString());
        await termOf(h, owner, gymIn, x.memberId, plan30[gymIn], addDays(x.last, 1));
        await sweep(gymIn, new Date().toISOString());
        const old = (await reminders(gymIn, x.memberId)).filter(
          (r) => r.membershipId === x.membershipId,
        );
        const map = byOffset(old);
        assert.deepEqual([map[-7].status, map[-7].reason], ['suppressed', 'RENEWED']);
        for (const o of [-3, 0, 3])
          assert.deepEqual([map[o].status, map[o].reason], ['void', 'RENEWED']);
        assert.equal(captures(sql, key(gymIn, x, -7)), 0);
      },
    );

    // ---------------------------------------------------------------- an end-date change moves only what is unsent
    const approveFreeze = async (gym, x, startsOn, endsOn) => {
      const freezeId = randomUUID();
      ok(
        await freezeCmd(h, owner, gym, 'request', {
          memberId: x.memberId,
          freezeId,
          membershipId: x.membershipId,
          startsOn,
          endsOn,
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
          { memberId: x.memberId, freezeId, shiftRenewals: false },
          { preview: true },
        ),
        'preview',
      );
      ok(
        await freezeCmd(h, owner, gym, 'approve', {
          memberId: x.memberId,
          freezeId,
          shiftRenewals: false,
          previewHash: pv.previewHash,
        }),
        'approve',
      );
    };
    const endsOn = (x) =>
      sql(`select ends_on::text from public.gym_memberships where id='${x.membershipId}'`);
    await check(
      'AC36: a freeze that moves the end date reschedules the unsent offsets (new dates, version 2) and leaves the sent one alone',
      async () => {
        const x = await endingOn(gymIn, addDays(localToday(zoneIn), 7), 'Moved');
        await sweep(gymIn, new Date().toISOString());
        await claimAll();
        const k = key(gymIn, x, -7);
        assert.equal(dispatchOf(sql, k)[0].status, 'sent');
        const before = endsOn(x);
        await approveFreeze(
          gymIn,
          x,
          addDays(localToday(zoneIn), 1),
          addDays(localToday(zoneIn), 4),
        );
        const shift = Number(
          sql(
            `select (ends_on-'${before}'::date) from public.gym_memberships where id='${x.membershipId}'`,
          ),
        );
        assert.ok(shift > 0, 'the freeze moved the end date');
        await sweep(gymIn, new Date().toISOString());
        await sweep(gymIn, new Date().toISOString());
        const map = byOffset(await reminders(gymIn, x.memberId));
        assert.equal(map[-7].status, 'sent');
        assert.equal(
          map[-7].lastIncluded,
          x.last,
          'the sent offset keeps the date it was sent for',
        );
        assert.equal(map[-7].scheduleVersion, 1);
        const newLast = addDays(x.last, shift);
        for (const o of [-3, 0, 3]) {
          assert.equal(map[o].lastIncluded, newLast, `D${o} follows the new last included date`);
          assert.equal(map[o].dueDate, addDays(newLast, o));
          assert.equal(map[o].scheduleVersion, 2);
        }
        assert.equal(dispatchOf(sql, k).length, 1, 'no second D-7');
        assert.equal(captures(sql, k), 1);
      },
    );
    await check(
      'AC36: a queued, unclaimed reminder is moved to its new date by the same dispatch row (same key, new run time, version 2)',
      async () => {
        const x = await endingOn(gymIn, addDays(localToday(zoneIn), 7), 'Queued moved');
        await sweep(gymIn, new Date().toISOString());
        const k = key(gymIn, x, -7);
        const first = dispatchOf(sql, k)[0];
        assert.equal(first.status, 'queued');
        await approveFreeze(
          gymIn,
          x,
          addDays(localToday(zoneIn), 1),
          addDays(localToday(zoneIn), 4),
        );
        await sweep(gymIn, new Date().toISOString());
        const rows = dispatchOf(sql, k);
        assert.equal(rows.length, 1);
        assert.equal(rows[0].status, 'queued');
        const moved = addDays(endsOn(x), -1);
        const newDue = addDays(moved, -7);
        assert.equal(
          new Date(rows[0].run_after).toISOString(),
          instantAt(sql, newDue, '10:00', zoneIn),
          'the run time is 10:00 gym time on the new due date',
        );
        const gymName = sql(`select name from public.gyms where id='${gymIn}'`);
        const words = new Date(`${moved}T12:00:00Z`).toLocaleDateString('en-GB', {
          day: 'numeric',
          month: 'long',
          year: 'numeric',
          timeZone: 'UTC',
        });
        assert.equal(
          rows[0].body,
          `Your ${gymName} membership runs to ${words}. Please renew at the front desk to keep your place.`,
          'the message was written again for the new last included date',
        );
        await claimAll();
        assert.equal(captures(sql, k), 0, 'not due yet: nothing is sent');
        assert.equal(byOffset(await reminders(gymIn, x.memberId))[-7].scheduleVersion, 2);
      },
    );

    await check(
      'AC36: an offset skipped because its day had passed follows a moved end date and is planned again for its new day (version 2)',
      async () => {
        const x = await endingOn(gymIn, addDays(localToday(zoneIn), 6), 'Skipped then moved');
        await sweep(gymIn, new Date().toISOString());
        const before = byOffset(await reminders(gymIn, x.memberId));
        assert.deepEqual(
          [before[-7].status, before[-7].reason],
          ['skipped', 'PAST_DUE'],
          'first seen late: D-7 had passed',
        );
        const was = endsOn(x);
        await approveFreeze(
          gymIn,
          x,
          addDays(localToday(zoneIn), 1),
          addDays(localToday(zoneIn), 6),
        );
        const shift = Number(
          sql(
            `select (ends_on-'${was}'::date) from public.gym_memberships where id='${x.membershipId}'`,
          ),
        );
        assert.ok(
          shift >= 2,
          'the freeze moved the end date by enough to put D-7 back in the future',
        );
        await sweep(gymIn, new Date().toISOString());
        const after = byOffset(await reminders(gymIn, x.memberId));
        const newLast = addDays(x.last, shift);
        assert.deepEqual(
          [after[-7].status, after[-7].reason],
          ['planned', null],
          'D-7 is due again, in the future',
        );
        assert.equal(after[-7].dueDate, addDays(newLast, -7));
        assert.ok(after[-7].dueDate > localToday(zoneIn));
        assert.equal(after[-7].scheduleVersion, 2);
      },
    );
    await check(
      'AC10: the sweep plans a term only from 7 days before its last included date until 3 days after: 8 days out and 4 days back have no reminders',
      async () => {
        const today = localToday(zoneIn);
        const spans = [
          [8, 0],
          [7, 4],
          [-3, 4],
          [-4, 0],
        ];
        const made = [];
        for (const [ahead] of spans)
          made.push(await endingOn(gymIn, addDays(today, ahead), `Horizon ${ahead}`));
        await sweep(gymIn, new Date().toISOString());
        const counts = [];
        for (const x of made) counts.push((await reminders(gymIn, x.memberId)).length);
        assert.deepEqual(
          counts,
          spans.map(([, n]) => n),
        );
        const edge = byOffset(await reminders(gymIn, made[2].memberId));
        assert.deepEqual(
          [edge[3].dueDate, edge[3].status],
          [today, 'queued'],
          'D+3 of a term that ended 3 days ago is due today',
        );
      },
    );
    await check(
      'AC10: a message the adapter refuses is recorded on the reminder (void MESSAGE_REFUSED) and does not stop the sweep',
      async () => {
        const x = await endingOn(gymIn, addDays(localToday(zoneIn), 7), 'Refused');
        const y = await endingOn(gymIn, addDays(localToday(zoneIn), 7), 'Refused too');
        sql(`update private.message_templates set active=false where purpose='renewal'`);
        let out;
        try {
          out = await sweep(gymIn, new Date().toISOString());
        } finally {
          sql(`update private.message_templates set active=true where purpose='renewal'`);
        }
        assert.ok(out.refused >= 2, 'both refusals were counted');
        for (const m of [x, y]) {
          const r = byOffset(await reminders(gymIn, m.memberId))[-7];
          assert.deepEqual([r.status, r.reason], ['void', 'MESSAGE_REFUSED']);
        }
        assert.equal(dispatchOf(sql, key(gymIn, x, -7)).length, 0, 'nothing was queued');
      },
    );
    await check(
      'AC10: an archived member is voided by the sweep itself on the due day (void ARCHIVED), inside the window, and nothing is queued',
      async () => {
        const x = await endingOn(gymIn, addDays(localToday(zoneIn), 7), 'Archived before queue');
        await sweep(gymIn, instantAt(sql, localToday(zoneIn), '08:00', zoneIn));
        assert.equal(
          byOffset(await reminders(gymIn, x.memberId))[-7].status,
          'planned',
          'planned before 10:00',
        );
        sql(`update public.gym_members set archived=true where id='${x.memberId}'`);
        await sweep(gymIn, instantAt(sql, localToday(zoneIn), '12:00', zoneIn));
        const r = byOffset(await reminders(gymIn, x.memberId))[-7];
        assert.deepEqual([r.status, r.reason], ['void', 'ARCHIVED']);
        assert.equal(dispatchOf(sql, key(gymIn, x, -7)).length, 0);
      },
    );
    await check(
      'AC10: a reminder whose end date moved after it was queued is held at the claim, not sent for the old date, until a sweep moves it',
      async () => {
        const x = await endingOn(gymIn, addDays(localToday(zoneIn), 7), 'Stale date');
        await sweep(gymIn, new Date().toISOString());
        const k = key(gymIn, x, -7);
        assert.equal(dispatchOf(sql, k)[0].status, 'queued');
        await approveFreeze(
          gymIn,
          x,
          addDays(localToday(zoneIn), 1),
          addDays(localToday(zoneIn), 4),
        );
        await claimAll();
        assert.equal(dispatchOf(sql, k)[0].status, 'queued', 'held, not sent and not suppressed');
        assert.equal(captures(sql, k), 0);
        await sweep(gymIn, new Date().toISOString());
        assert.equal(byOffset(await reminders(gymIn, x.memberId))[-7].scheduleVersion, 2);
      },
    );
    await check(
      'AC10: a phone number changed or cleared after the reminder was queued is not sent to the old number (PHONE_CHANGED)',
      async () => {
        const changed = await endingOn(gymIn, addDays(localToday(zoneIn), 7), 'Phone changed');
        const cleared = await endingOn(gymIn, addDays(localToday(zoneIn), 7), 'Phone cleared');
        await sweep(gymIn, new Date().toISOString());
        sql(`update public.gym_members set phone='+919123456780' where id='${changed.memberId}'`);
        sql(`update public.gym_members set phone=null where id='${cleared.memberId}'`);
        await claimAll();
        for (const m of [changed, cleared]) {
          const row = dispatchOf(sql, key(gymIn, m, -7))[0];
          assert.deepEqual([row.status, row.reason], ['suppressed', 'PHONE_CHANGED']);
          assert.equal(captures(sql, key(gymIn, m, -7)), 0);
        }
      },
    );
    await check(
      'AC10: one gym that fails does not stop the sweep of the others: the failure is counted, and the other gyms are still swept',
      async () => {
        const x = await endingOn(
          gymWin,
          addDays(localToday('Asia/Kolkata'), 7),
          'Other gym member',
        );
        sql(`update public.gyms set timezone='Not/AZone' where id='${gymNy}'`);
        let out;
        try {
          out = ok(
            await adminRpc(h, 'gym_renewal_sweep_v1', {
              p_now: new Date().toISOString(),
              p_gym: null,
            }),
            'fleet sweep',
          );
        } finally {
          sql(`update public.gyms set timezone='America/New_York' where id='${gymNy}'`);
        }
        assert.ok(out.failedGyms >= 1, 'the broken gym is counted');
        assert.ok(byOffset(await reminders(gymWin, x.memberId))[-7], 'the other gym was swept');
      },
    );

    // ---------------------------------------------------------------- who may see what
    await check(
      'the reminder list is for the owner and a manager only, carries no name, number or text, and a sweep is a service-role call',
      async () => {
        const { memberId } = await memberWith(h, owner, gymFin, { name: 'SENTINEL-NAME-RENEWAL' });
        const phoneDigits = sql(
          `select substr(phone,4) from public.gym_members where id='${memberId}'`,
        );
        await termOf(h, owner, gymFin, memberId, planMonth, '2027-08-31');
        await sweep(gymFin, '2027-09-23T05:00:00Z');
        for (const who of [owner, manager]) {
          const out = ok(await remindersOf(h, who, gymFin, memberId), 'list');
          assert.ok(out.reminders.length === 4);
          const text = JSON.stringify(out);
          assert.equal(text.includes('SENTINEL-NAME'), false);
          assert.equal(text.includes(phoneDigits), false);
          assert.equal(/membership runs|front desk/.test(text), false, 'no message text');
          assert.deepEqual(Object.keys(out), ['reminders']);
        }
        assert.equal((await remindersOf(h, desk, gymFin, memberId)).status, 403);
        assert.equal(
          (await remindersOf(h, owner, gymFin, randomUUID())).status,
          404,
          'a member id that is not in this gym',
        );
        assert.equal((await remindersOf(h, stranger, gymFin, memberId)).status, 404);
        const linked = await linkedAdult(h, sql, owner, gymFin, notices, 'Member reader');
        assert.ok(
          [403, 404].includes((await remindersOf(h, linked.user, gymFin, linked.memberId)).status),
        );
        for (const user of [owner, manager, stranger])
          assert.equal(
            (
              await h.rpc(
                'gym_renewal_sweep_v1',
                { p_now: '2027-09-23T05:00:00Z', p_gym: gymFin },
                user.token,
              )
            ).status,
            403,
            'a signed-in user cannot run the sweep',
          );
        assert.ok(
          [401, 403].includes(
            (
              await h.call('/rest/v1/rpc/gym_renewal_sweep_v1', {
                method: 'POST',
                body: { p_gym: gymFin },
              })
            ).status,
          ),
          'an anonymous caller is refused',
        );
      },
    );
  } finally {
    const problems = await purgeGyms(h, gyms, options);
    if (problems.length) throw new Error(`Fixture cleanup needs attention: ${problems.join('; ')}`);
  }
}

export const main = (options) => runSuite('gym renewal reminders', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
