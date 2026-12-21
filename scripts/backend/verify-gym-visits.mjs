import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { invokedDirectly, projectId } from './local-stack.mjs';
import { runSuite } from './identity-harness.mjs';
import {
  activeAccount,
  createGym,
  grantRole,
  gymCmd,
  noticeVersions,
  ok,
  purgeGyms,
  today,
} from './gym-fixtures.mjs';
import { sqlOn } from './g18-fixtures.mjs';
import { startedWorkout } from './logging-harness.mjs';
import {
  CHECKIN_KEYS,
  checkin,
  daysPlan,
  goodCheckin,
  holdGymLock,
  hoursAgo,
  linkedAdult,
  localDateOf,
  logsHolding,
  minutesFromNow,
  myVisits,
  posterCmd,
  posterOf,
  refusal,
  staffVisits,
  tablesHolding,
  term,
} from './g19-fixtures.mjs';

// G19.api, part 1: the gym poster (server-signed, rotated, revoked), the member's self check-in (valid and tampered posters, the location
// band, off-clock and late attendance), the one counting visit per member and day, raw coordinates (never requested, stored or logged),
// and the rule that an attendance failure never blocks a personal workout. Every account, gym and visit is synthetic.
// Written BEFORE the migrations (red first): see docs/evidence/G19.api/red.txt.

const SENTINEL_LAT = '12.9716001';
const SENTINEL_LNG = '77.5946001';

export async function suite({ h, check, options }) {
  const notices = await noticeVersions(h);
  const gyms = [];
  const sql = sqlOn(options);
  const replayId = projectId(
    readFileSync(join(options.projectDir, 'supabase/config.toml'), 'utf8'),
  );
  try {
    const make = (label) => activeAccount(h, label, notices);
    const [owner, manager, desk, stranger, otherOwner] = await Promise.all(
      ['owner', 'manager', 'desk', 'stranger', 'other-owner'].map(make),
    );
    const gym = await createGym(h, owner, gyms);
    await grantRole(h, gym, manager, 'manager');
    await grantRole(h, gym, desk, 'front_desk');
    const gymB = await createGym(h, otherOwner, gyms);
    const plan = await daysPlan(h, owner, gym, 30);
    const planB = await daysPlan(h, otherOwner, gymB, 30);

    // Linked adults. Each has a running term unless the name says otherwise.
    const people = {};
    for (const label of [
      'inside',
      'outside',
      'denied',
      'manual',
      'skew',
      'late',
      'lapsed',
      'dup',
      'upgrade',
      'ties',
      'capped',
    ]) {
      people[label] = await linkedAdult(h, sql, owner, gym, notices, `Visit ${label}`);
      if (label !== 'lapsed') await term(h, owner, gym, people[label].memberId, plan, today(-10));
    }
    const linkedB = await linkedAdult(h, sql, otherOwner, gymB, notices, 'Other gym member');
    await term(h, otherOwner, gymB, linkedB.memberId, planB, today(-10));
    const visitRows = (memberId) =>
      Number(sql(`select count(*) from public.gym_visits where member_id='${memberId}'`));
    const commandRows = () =>
      Number(sql(`select count(*) from public.gym_commands where gym_id='${gym}'`));

    // ---------------------------------------------------------------- the poster
    let p1;
    let p2;
    await check(
      'poster: owner and manager issue a signed poster that names the gym and a version and no member',
      async () => {
        const first = ok(await posterCmd(h, owner, gym, 'poster.issue'), 'poster.issue');
        assert.deepEqual(Object.keys(first).sort(), ['issuedAt', 'payload', 'version']);
        assert.equal(first.version, 1);
        assert.match(first.payload, new RegExp(`^FLP1\\.${gym}\\.1\\.[0-9a-f]{32}$`));
        const id = randomUUID();
        const second = ok(
          await posterCmd(h, manager, gym, 'poster.issue', {}, id),
          'manager issues',
        );
        assert.equal(second.version, 2, 'a rotation is a new version');
        assert.deepEqual(
          ok(await posterCmd(h, manager, gym, 'poster.issue', {}, id)),
          second,
          'a replay answers the same',
        );
        assert.notEqual(second.payload, first.payload);
        assert.equal(
          sql(`select count(*) from private.gym_poster_keys where gym_id='${gym}'`),
          '2',
          'the replay did not issue a third version',
        );
        p1 = first.payload;
        p2 = second.payload;
      },
    );
    await check(
      'poster: front desk, a linked member, a stranger and another gym cannot issue or revoke',
      async () => {
        assert.deepEqual(refusal(await posterCmd(h, desk, gym, 'poster.issue')).status, 403);
        assert.equal((await posterCmd(h, people.inside.user, gym, 'poster.issue')).status, 403);
        assert.equal((await posterCmd(h, stranger, gym, 'poster.issue')).status, 404);
        assert.equal((await posterCmd(h, otherOwner, gym, 'poster.issue')).status, 404);
        assert.equal((await posterCmd(h, desk, gym, 'poster.revoke', { version: 1 })).status, 403);
        assert.equal(
          (await posterCmd(h, owner, gym, 'poster.issue', { healthSharing: true })).status,
          403,
        );
      },
    );
    await check(
      'poster: every staff role reads the current poster and the version list, with no secret; a member and a stranger cannot',
      async () => {
        for (const user of [owner, manager, desk]) {
          const out = ok(await posterOf(h, user, gym), 'gym_poster_v1');
          assert.deepEqual(Object.keys(out).sort(), ['current', 'gymId', 'versions']);
          assert.equal(out.current.version, 2);
          assert.equal(out.current.payload, p2);
          assert.deepEqual(Object.keys(out.versions[0]).sort(), [
            'issuedAt',
            'revokedAt',
            'version',
          ]);
          assert.equal(JSON.stringify(out).includes('secret'), false);
        }
        assert.equal((await posterOf(h, people.inside.user, gym)).status, 403);
        assert.equal((await posterOf(h, stranger, gym)).status, 404);
      },
    );
    await check(
      'poster: the secret lives in a private table that no signed-in role reads',
      async () => {
        assert.equal(
          sql(`select to_regclass('private.gym_poster_keys') is not null`),
          't',
          'the table exists',
        );
        assert.notEqual(
          (await h.call('/rest/v1/gym_poster_keys?select=*', { token: owner.token })).status,
          200,
        );
        assert.equal(
          sql(
            `select count(*) from information_schema.role_table_grants where table_schema='private' and table_name='gym_poster_keys' and grantee in ('anon','authenticated','public')`,
          ),
          '0',
        );
      },
    );

    await check(
      'empty states: a gym with no poster, a member with no visits and a gym with no visits answer with empty lists, not an error',
      async () => {
        const gymC = await createGym(h, otherOwner, gyms);
        assert.deepEqual(ok(await h.rpc('gym_poster_v1', { p_gym: gymC }, otherOwner.token)), {
          gymId: gymC,
          current: null,
          versions: [],
        });
        assert.deepEqual(ok(await staffVisits(h, otherOwner, gymC)), { visits: [] });
        const fresh = await linkedAdult(h, sql, owner, gym, notices, 'No visits yet');
        assert.deepEqual(ok(await myVisits(h, fresh.user, gym)), { visits: [] });
      },
    );
    await check(
      'a person cannot fill the tables: the 21st self check-in of one day is refused with too_many_checkins and stores nothing; a replay of an earlier one still answers',
      async () => {
        const member = people.capped;
        const first = goodCheckin(p2);
        const firstId = randomUUID();
        ok(await checkin(h, member.user, gym, first, firstId), 'first');
        for (let i = 1; i < 20; i += 1)
          ok(await checkin(h, member.user, gym, goodCheckin(p2)), `event ${i + 1}`);
        assert.equal(visitRows(member.memberId), 20);
        const over = await checkin(h, member.user, gym, goodCheckin(p2));
        assert.deepEqual(refusal(over), { status: 422, hint: 'too_many_checkins' });
        assert.equal(visitRows(member.memberId), 20);
        assert.equal(
          ok(await checkin(h, member.user, gym, first, firstId), 'replay').eventId,
          first.visitId,
        );
      },
    );

    // ---------------------------------------------------------------- tampering and revocation
    await check(
      'tampered poster: another MAC, another version, another gym, a short or foreign string, and a payload with a member in it are each refused and store nothing',
      async () => {
        const member = people.inside;
        const posterB = ok(
          await posterCmd(h, otherOwner, gymB, 'poster.issue'),
          'gym B poster',
        ).payload;
        const flip = (text, at) =>
          `${text.slice(0, at)}${text[at] === '0' ? '1' : '0'}${text.slice(at + 1)}`;
        const macAt = p2.length - 1;
        const bad = {
          'a changed MAC': flip(p2, macAt),
          'a changed first MAC character': flip(p2, p2.length - 32),
          'a version that was never issued': p2.replace(/\.2\./, '.9.'),
          'the version of another poster': p2.replace(/\.2\./, '.1.'),
          "another gym's poster": posterB,
          'this gym named inside the other gym MAC': posterB.replace(gymB, gym),
          "another gym's name around this gym's MAC": p2.replace(gym, gymB),
          'a truncated MAC': p2.slice(0, -1),
          'a long MAC': `${p2}0`,
          'an upper-case prefix swapped': p2.replace('FLP1', 'flp1'),
          'plain text': 'hello',
          'a member in the payload': `${p2}.${member.memberId}`,
          'an empty string': '',
          'whitespace around': ` ${p2} `,
        };
        const commands = commandRows();
        const visits = visitRows(member.memberId);
        for (const [label, poster] of Object.entries(bad)) {
          const out = await checkin(h, member.user, gym, goodCheckin(poster));
          assert.deepEqual(refusal(out), { status: 422, hint: 'poster_invalid' }, label);
        }
        assert.equal(visitRows(member.memberId), visits, 'no refused scan saved a visit');
        assert.equal(commandRows(), commands, 'no refused scan left a command row');
      },
    );
    await check(
      'revoked poster: a cached poster is accepted only if it is not revoked at sync, while the newer one keeps working',
      async () => {
        ok(await posterCmd(h, owner, gym, 'poster.revoke', { version: 1 }), 'revoke v1');
        const out = await checkin(h, people.inside.user, gym, goodCheckin(p1));
        assert.deepEqual(refusal(out), { status: 422, hint: 'poster_revoked' });
        const again = ok(
          await posterCmd(h, owner, gym, 'poster.revoke', { version: 1 }),
          'revoke is idempotent',
        );
        assert.equal(again.version, 1);
        assert.equal(
          (await posterCmd(h, owner, gym, 'poster.revoke', { version: 99 })).status,
          404,
        );
        const listed = ok(await posterOf(h, desk, gym), 'list').versions.find(
          (v) => v.version === 1,
        );
        assert.ok(listed.revokedAt, 'the list says it is revoked');
        assert.equal(
          ok(await posterOf(h, desk, gym)).current.version,
          2,
          'the current poster is the newest unrevoked one',
        );
      },
    );

    // ---------------------------------------------------------------- the self check-in and its evidence classes
    await check(
      'self check-in: a valid poster, inside the band, is self verified, counts, is eligible, and answers exactly the decided keys',
      async () => {
        const out = ok(await checkin(h, people.inside.user, gym, goodCheckin(p2)), 'check-in');
        assert.deepEqual(Object.keys(out).sort(), CHECKIN_KEYS);
        assert.equal(out.verification, 'self_verified');
        assert.equal(out.eligible, true);
        assert.deepEqual(out.reasons, []);
        assert.equal(out.counted, true);
        assert.equal(out.duplicate, false);
        assert.equal(out.eligibilityVersion, 1);
        assert.equal(out.visitId, out.eventId);
        assert.equal(out.localDate, localDateOf(out.occurredAt));
      },
    );
    await check(
      'self check-in: outside the radius, location denied or unavailable, or no poster at all each save an UNVERIFIED visit that does not rank',
      async () => {
        const cases = [
          ['outside', people.outside, { poster: p2, locationBand: 'outside' }],
          ['denied', people.denied, { poster: p2, locationBand: 'unknown' }],
          ['manual', people.manual, { poster: undefined, locationBand: 'inside' }],
        ];
        for (const [label, who, body] of cases) {
          const out = ok(
            await checkin(
              h,
              who.user,
              gym,
              goodCheckin(body.poster, { locationBand: body.locationBand }),
            ),
            label,
          );
          assert.equal(out.verification, 'unverified', label);
          assert.equal(out.eligible, false, label);
          assert.deepEqual(out.reasons, ['unverified'], label);
          assert.equal(out.counted, true, `${label}: it is still the operational visit of the day`);
        }
        assert.equal(visitRows(people.denied.memberId), 1, 'the denied-location visit was saved');
      },
    );
    await check(
      'self check-in: the valid scan of a lapsed member is kept as an operational visit that cannot rank',
      async () => {
        const out = ok(await checkin(h, people.lapsed.user, gym, goodCheckin(p2)), 'lapsed');
        assert.equal(out.verification, 'self_verified');
        assert.equal(out.eligible, false);
        assert.deepEqual(out.reasons, ['no_active_membership']);
        assert.equal(visitRows(people.lapsed.memberId), 1, 'the operational record is retained');
      },
    );
    await check(
      'off-clock and late attendance need review and do not rank: a clock 11 minutes off, or a sync 73 hours late; 9 minutes and 71 hours are fine',
      async () => {
        const skewed = ok(
          await checkin(
            h,
            people.skew.user,
            gym,
            goodCheckin(p2, { clientNow: minutesFromNow(11) }),
          ),
          'skewed clock',
        );
        assert.equal(skewed.verification, 'needs_review');
        assert.equal(skewed.eligible, false);
        assert.deepEqual(skewed.reasons, ['time_review']);
        assert.equal(skewed.counted, true, 'the operational record counts for the day');
        const near = ok(
          await checkin(
            h,
            people.skew.user,
            gym,
            goodCheckin(p2, {
              occurredAt: hoursAgo(30),
              clientNow: minutesFromNow(-9),
            }),
          ),
          'nine minutes',
        );
        assert.equal(near.verification, 'self_verified', 'nine minutes off is inside the bound');
        const late = ok(
          await checkin(h, people.late.user, gym, goodCheckin(p2, { occurredAt: hoursAgo(73) })),
          'late',
        );
        assert.equal(late.verification, 'needs_review');
        assert.equal(
          late.localDate,
          localDateOf(hoursAgo(73)),
          'the original time and date survive the late sync',
        );
        const fresh = ok(
          await checkin(h, people.late.user, gym, goodCheckin(p2, { occurredAt: hoursAgo(71) })),
          'fresh enough',
        );
        assert.equal(fresh.verification, 'self_verified');
      },
    );
    await check(
      'future times: more than five minutes ahead is refused and stores nothing; four minutes ahead is accepted',
      async () => {
        const member = people.upgrade;
        const before = visitRows(member.memberId);
        const out = await checkin(
          h,
          member.user,
          gym,
          goodCheckin(p2, { occurredAt: minutesFromNow(6) }),
        );
        assert.deepEqual(refusal(out), { status: 422, hint: 'future_time' });
        assert.equal(visitRows(member.memberId), before);
        const near = ok(
          await checkin(
            h,
            member.user,
            gym,
            goodCheckin(p2, { occurredAt: minutesFromNow(4), locationBand: 'unknown' }),
          ),
          'four minutes ahead',
        );
        assert.equal(near.verification, 'unverified');
      },
    );
    await check(
      'check-in input is strict: an unknown band, a missing clock, extra keys, a bad time and a bad visit id are each 422',
      async () => {
        const member = people.dup;
        const bad = [
          { locationBand: 'near' },
          { locationBand: undefined },
          { locationBand: null },
          { visitId: null },
          { clientNow: undefined },
          { occurredAt: 'yesterday' },
          { visitId: 'not-a-uuid' },
          { extra: 'x' },
          { distanceMetres: 12 },
        ];
        for (const patch of bad) {
          const out = await checkin(h, member.user, gym, { ...goodCheckin(p2), ...patch });
          assert.equal(out.status, 422, JSON.stringify(patch));
        }
        assert.equal(visitRows(member.memberId), 0);
      },
    );

    // ---------------------------------------------------------------- one counting visit per day
    await check(
      'dedupe: a second scan the same day returns the existing visit, keeps its own event for audit, and does not inflate the count',
      async () => {
        const member = people.dup;
        const instant = new Date().toISOString();
        const first = ok(
          await checkin(h, member.user, gym, goodCheckin(p2, { occurredAt: instant })),
          'first',
        );
        const id = randomUUID();
        const body = goodCheckin(p2, { occurredAt: instant });
        const second = ok(await checkin(h, member.user, gym, body, id), 'second');
        assert.equal(second.duplicate, true);
        assert.equal(second.counted, false);
        assert.equal(second.visitId, first.visitId, 'the answer names the counting visit');
        assert.notEqual(second.eventId, first.eventId);
        assert.deepEqual(
          ok(await checkin(h, member.user, gym, body, id)),
          second,
          'a replay answers the same',
        );
        const day = first.localDate;
        assert.equal(visitRows(member.memberId), 2, 'the extra event is retained for audit');
        assert.equal(
          sql(
            `select count(*) from private.gym_visit_days where member_id='${member.memberId}' and local_date='${day}'`,
          ),
          '1',
        );
        const listed = ok(
          await staffVisits(h, owner, gym, { member: member.memberId }),
          'staff list',
        );
        assert.equal(
          listed.visits.filter((v) => v.counted).length,
          1,
          'staff see one counting visit',
        );
        assert.equal(listed.visits.length, 2);
        const mine = ok(await myVisits(h, member.user, gym), 'my visits');
        assert.equal(mine.visits.filter((v) => v.counted).length, 1);
        const dash = ok(await h.rpc('gym_dashboard_v1', { p_gym: gym }, owner.token));
        assert.equal(
          String(dash.visitsToday),
          sql(
            `select count(distinct member_id) from public.gym_visits where gym_id='${gym}' and local_date=(now() at time zone 'Asia/Kolkata')::date`,
          ),
        );
      },
    );
    await check(
      'dedupe: the highest evidence wins, and a weaker later event never displaces it',
      async () => {
        const member = people.upgrade;
        const day = today();
        const instant = new Date().toISOString();
        const weak = ok(
          await checkin(
            h,
            member.user,
            gym,
            goodCheckin(undefined, { occurredAt: instant, locationBand: 'unknown' }),
          ),
          'weak',
        );
        assert.equal(weak.verification, 'unverified');
        const strong = ok(
          await checkin(h, member.user, gym, goodCheckin(p2, { occurredAt: instant })),
          'strong',
        );
        assert.equal(strong.counted, true, 'the stronger evidence becomes the counting visit');
        assert.equal(strong.duplicate, true);
        assert.equal(strong.visitId, strong.eventId);
        const weaker = ok(
          await checkin(
            h,
            member.user,
            gym,
            goodCheckin(undefined, { occurredAt: instant, locationBand: 'outside' }),
          ),
          'weaker again',
        );
        assert.equal(weaker.counted, false);
        assert.equal(weaker.visitId, strong.eventId, 'the counting visit did not move back');
        const counting = sql(
          `select visit_id from private.gym_visit_days where member_id='${member.memberId}' and local_date='${localDateOf(instant)}'`,
        );
        assert.equal(counting, strong.eventId);
        assert.ok(day);
        // A staff mark is stronger than a self check-in.
        const staff = ok(
          await gymCmd(h, desk, gym, 'visit.record', {
            memberId: member.memberId,
            visitId: randomUUID(),
            occurredAt: instant,
          }),
          'staff mark',
        );
        assert.equal(staff.verification, 'staff_verified');
        assert.equal(staff.counted, true);
        assert.equal(
          sql(
            `select visit_id from private.gym_visit_days where member_id='${member.memberId}' and local_date='${localDateOf(instant)}'`,
          ),
          staff.id,
        );
      },
    );
    await check(
      'dedupe: among equal evidence the earliest occurrence is the counting visit, even when it arrives last',
      async () => {
        const member = people.ties;
        let later = minutesFromNow(-5);
        let earlier = minutesFromNow(-25);
        if (localDateOf(later) !== localDateOf(earlier)) {
          later = minutesFromNow(-1);
          earlier = minutesFromNow(-2);
        }
        const first = ok(
          await checkin(h, member.user, gym, goodCheckin(p2, { occurredAt: later })),
          'later occurrence, received first',
        );
        assert.equal(first.counted, true);
        const second = ok(
          await checkin(h, member.user, gym, goodCheckin(p2, { occurredAt: earlier })),
          'earlier occurrence, received last',
        );
        assert.equal(second.verification, 'self_verified');
        assert.equal(second.counted, true, 'the earlier occurrence is the counting visit');
        assert.equal(second.visitId, second.eventId);
        assert.equal(
          sql(
            `select visit_id from private.gym_visit_days where member_id='${member.memberId}' and local_date='${localDateOf(later)}'`,
          ),
          second.eventId,
        );
        assert.equal(visitRows(member.memberId), 2, 'both events are kept');
      },
    );
    await check(
      'a visit id that belongs to another gym answers 404 and never says it exists; the same id replayed by the same member is idempotent',
      async () => {
        const foreign = ok(
          await posterCmd(h, otherOwner, gymB, 'poster.issue'),
          'poster B',
        ).payload;
        const taken = randomUUID();
        ok(
          await checkin(h, linkedB.user, gymB, goodCheckin(foreign, { visitId: taken })),
          'gym B visit',
        );
        const out = await checkin(h, people.dup.user, gym, goodCheckin(p2, { visitId: taken }));
        assert.equal(out.status, 404);
        const own = randomUUID();
        const first = ok(
          await checkin(
            h,
            people.skew.user,
            gym,
            goodCheckin(p2, { visitId: own, occurredAt: hoursAgo(50) }),
          ),
          'first',
        );
        const again = ok(
          await checkin(
            h,
            people.skew.user,
            gym,
            goodCheckin(p2, { visitId: own, occurredAt: hoursAgo(50) }),
          ),
          'same visit id, new command id',
        );
        assert.equal(again.eventId, first.eventId);
        assert.equal(sql(`select count(*) from public.gym_visits where id='${own}'`), '1');
      },
    );
    await check(
      'who may check in: an unlinked register row, a stranger, staff who are not linked and another gym member answer 404; an unlinked person who had a link says link_revoked',
      async () => {
        const unlinked = await linkedAdult(h, sql, owner, gym, notices, 'Soon unlinked');
        await term(h, owner, gym, unlinked.memberId, plan, today(-3));
        ok(await checkin(h, unlinked.user, gym, goodCheckin(p2)), 'while linked');
        assert.equal((await checkin(h, stranger, gym, goodCheckin(p2))).status, 404);
        assert.equal((await checkin(h, owner, gym, goodCheckin(p2))).status, 404);
        assert.equal(
          (await checkin(h, linkedB.user, gym, goodCheckin(p2))).status,
          404,
          "another gym's member",
        );
        ok(await h.rpc('gym_unlink_v1', { p_gym: gym }, unlinked.user.token), 'unlink');
        assert.deepEqual(
          refusal(
            await checkin(h, unlinked.user, gym, goodCheckin(p2, { occurredAt: hoursAgo(1) })),
          ),
          { status: 403, hint: 'link_revoked' },
          'a self visit whose link was withdrawn before the sync needs authorized review',
        );
        assert.equal((await myVisits(h, stranger, gym)).status, 404);
      },
    );

    // ---------------------------------------------------------------- raw coordinates
    await check(
      'raw coordinates are refused wherever they hide (also nested), and a refused request leaves no trace in any table or container log',
      async () => {
        const member = people.late;
        const shapes = {
          latitude: { latitude: Number(SENTINEL_LAT), longitude: Number(SENTINEL_LNG) },
          'lat and lng': { lat: Number(SENTINEL_LAT), lng: Number(SENTINEL_LNG) },
          'lat and lon': { lat: Number(SENTINEL_LAT), lon: Number(SENTINEL_LNG) },
          coords: { coords: { a: Number(SENTINEL_LAT), b: Number(SENTINEL_LNG) } },
          'nested location': { device: { location: { latitude: Number(SENTINEL_LAT) } } },
          'geo in an array': { extras: [{ geo: [Number(SENTINEL_LAT), Number(SENTINEL_LNG)] }] },
          position: { position: `${SENTINEL_LAT},${SENTINEL_LNG}` },
          'a coordinate pair as text': { note: `${SENTINEL_LAT},${SENTINEL_LNG}` },
        };
        const commands = commandRows();
        const visits = visitRows(member.memberId);
        for (const [label, extra] of Object.entries(shapes)) {
          const body = { ...goodCheckin(p2, { visitId: randomUUID() }), ...extra };
          const out = await checkin(h, member.user, gym, body);
          assert.deepEqual(
            refusal(out),
            { status: 422, hint: 'raw_location_refused' },
            `check-in: ${label}`,
          );
          assert.equal(
            JSON.stringify(out.data).includes(SENTINEL_LAT),
            false,
            `${label}: the answer echoes it`,
          );
          const staff = await gymCmd(h, desk, gym, 'visit.record', {
            memberId: people.denied.memberId,
            visitId: randomUUID(),
            occurredAt: new Date().toISOString(),
            ...extra,
          });
          assert.deepEqual(
            refusal(staff),
            { status: 422, hint: 'raw_location_refused' },
            `staff visit: ${label}`,
          );
          const imported = await gymCmd(h, owner, gym, 'visit.import', {
            deviceId: 'door-1',
            rows: [
              { externalEventId: randomUUID(), memberNumber: 1, occurredAt: hoursAgo(5), ...extra },
            ],
          });
          assert.deepEqual(
            refusal(imported),
            { status: 422, hint: 'raw_location_refused' },
            `import: ${label}`,
          );
        }
        assert.equal(visitRows(member.memberId), visits);
        assert.equal(commandRows(), commands, 'no refused request left a command or audit row');
        assert.deepEqual(tablesHolding(sql, SENTINEL_LAT), [], 'no table holds the latitude');
        assert.deepEqual(tablesHolding(sql, SENTINEL_LNG), [], 'no table holds the longitude');
        const probe = `LOGPROBE${randomUUID().replaceAll('-', '')}`;
        await h.call(`/rest/v1/gyms?select=id&code=eq.${probe}`, { token: owner.token });
        assert.notDeepEqual(
          logsHolding(replayId, probe),
          [],
          'the log sweep can see a request that was made (control)',
        );
        assert.deepEqual(
          logsHolding(replayId, SENTINEL_LAT),
          [],
          'no container log holds the latitude',
        );
        assert.deepEqual(
          logsHolding(replayId, SENTINEL_LNG),
          [],
          'no container log holds the longitude',
        );
      },
    );
    await check(
      'a visit row, its evidence and every answer carry no coordinate-like column: only the band is stored',
      async () => {
        const columns = sql(
          `select string_agg(table_schema||'.'||table_name||'.'||column_name,',') from information_schema.columns where table_schema in ('public','private') and table_name in ('gym_visits','gym_visit_meta','gym_visit_days','gym_visit_eligibility','gym_visit_reconciliations') and column_name ~* '(lat|lng|lon|coord|geo|position|distance|accuracy)'`,
        );
        assert.equal(columns, '', `coordinate-like columns: ${columns}`);
        const band = sql(
          `select string_agg(distinct location_band,',' order by location_band) from private.gym_visit_meta where gym_id='${gym}'`,
        );
        assert.match(band, /^(inside|outside|unknown)(,(inside|outside|unknown))*$/);
      },
    );

    // ---------------------------------------------------------------- an attendance failure never blocks a personal workout
    await check(
      'an attendance failure never blocks a personal workout: after refused, rejected and revoked-link check-ins the same account still starts a workout',
      async () => {
        const failing = await linkedAdult(h, sql, owner, gym, notices, 'Workout fixture');
        const member = { ...failing.user, timezone: 'Asia/Kolkata' };
        assert.equal((await checkin(h, failing.user, gym, goodCheckin('FLP1.bad'))).status, 422);
        assert.equal(
          (await checkin(h, failing.user, gym, goodCheckin(p2, { occurredAt: minutesFromNow(30) })))
            .status,
          422,
        );
        assert.equal(
          (await checkin(h, failing.user, gym, { ...goodCheckin(p2), latitude: 1.5 })).status,
          422,
        );
        assert.equal(
          (await checkin(h, failing.user, gym, goodCheckin(p1))).status,
          422,
          'a revoked poster',
        );
        ok(await h.rpc('gym_unlink_v1', { p_gym: gym }, failing.user.token), 'unlink');
        assert.equal(
          (await checkin(h, failing.user, gym, goodCheckin(p2))).status,
          403,
          'a withdrawn link',
        );
        const workout = await startedWorkout(h, member);
        assert.ok(workout.id, 'the workout started');
        // While another session holds the gym's lock (every visit write waits for it) a personal workout still starts at once.
        const another = await linkedAdult(h, sql, owner, gym, notices, 'Workout during the lock');
        const holder = holdGymLock(options, gym, 4);
        await holder.ready;
        const started = Date.now();
        const second = await startedWorkout(h, { ...another.user, timezone: 'Asia/Kolkata' });
        assert.ok(second.id, 'a second workout started');
        assert.ok(Date.now() - started < 3000, 'a personal workout never waits for attendance');
        await holder.done;
      },
    );
    await check(
      "a check-in that was applied is answered again, from the stored result, after the member's link ends; a new one is link_revoked",
      async () => {
        const person = await linkedAdult(h, sql, owner, gym, notices, 'Replay after unlink');
        await term(h, owner, gym, person.memberId, plan, today(-10));
        const body = goodCheckin(p2);
        const id = randomUUID();
        const first = ok(await checkin(h, person.user, gym, body, id), 'applied');
        ok(await h.rpc('gym_unlink_v1', { p_gym: gym }, person.user.token), 'unlink');
        assert.deepEqual(ok(await checkin(h, person.user, gym, body, id), 'replay'), first);
        assert.deepEqual(refusal(await checkin(h, person.user, gym, goodCheckin(p2))), {
          status: 403,
          hint: 'link_revoked',
        });
      },
    );
    await check(
      'no function or trigger on a personal logging table reaches the visit tables, so attendance can never sit inside a personal write',
      async () => {
        assert.equal(
          sql(`select to_regclass('private.gym_visit_meta') is not null`),
          't',
          'the visit tables exist',
        );
        const reaching = sql(
          `select string_agg(c.relname||':'||p.proname,',') from pg_trigger t join pg_proc p on p.oid=t.tgfoid join pg_class c on c.oid=t.tgrelid where not t.tgisinternal and c.relnamespace='public'::regnamespace and exists(select 1 from information_schema.columns k where k.table_schema='public' and k.table_name=c.relname and k.column_name='owner_id') and p.prosrc ~* '(gym_visit|gym_checkin|visit_meta|private\\.gym_)'`,
        );
        assert.equal(reaching, '', `personal triggers that reach gym visit code: ${reaching}`);
        const functions = sql(
          `select string_agg(p.proname,',') from pg_proc p where p.pronamespace in ('public'::regnamespace,'private'::regnamespace) and p.proname ~ '^(apply_operation|personal_|workout_|session_|set_)' and p.prosrc ~* '(gym_visit|gym_checkin|visit_meta)'`,
        );
        assert.equal(
          functions,
          '',
          `personal write functions that reach gym visit code: ${functions}`,
        );
      },
    );
  } finally {
    const problems = await purgeGyms(h, gyms, options);
    if (problems.length) throw new Error(`Fixture cleanup needs attention: ${problems.join('; ')}`);
  }
}

export const main = (options) => runSuite('gym visits', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
