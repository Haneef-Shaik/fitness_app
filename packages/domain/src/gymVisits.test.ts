import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ELIGIBILITY_REASONS,
  LOCATION_BANDS,
  VISIT_RULES,
  checkinCommandSchema,
  checkinPayloadSchema,
  checkinResultSchema,
  classifyLocationBand,
  myVisitsSchema,
  parsePosterPayload,
  posterCommandSchema,
  posterIssueResultSchema,
  posterPayloadSchema,
  posterReadSchema,
  posterRevokeResultSchema,
  rosterFresh,
  staffVisitsSchema,
  visitEligibilityDecision,
  visitFutureRefused,
  visitImportPayloadSchema,
  visitImportPreviewSchema,
  visitImportResultSchema,
  visitRebuildPayloadSchema,
  visitRebuildResultSchema,
  visitReconcilePayloadSchema,
  visitReconcileResultSchema,
  visitRecordPayloadSchema,
  visitRecordResultSchema,
  visitReviewPayloadSchema,
  visitReviewResultSchema,
  visitTimeReview,
  type VisitEligibilityInput,
} from './gymVisits.ts';
import { GYM_COMMAND_KINDS, gymCanRun, gymPermissions } from './gym.ts';

const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const at = '2026-12-23T09:00:00.000Z';
const ok = (schema: { safeParse(v: unknown): { success: boolean } }, value: unknown) =>
  schema.safeParse(value).success;
const MAC = 'a'.repeat(32);
const poster = `FLP1.${u(1)}.2.${MAC}`;

interface FixtureCase {
  name: string;
  input: VisitEligibilityInput;
  expect: { eligible: boolean; reasons: string[] };
}
const fixture = JSON.parse(
  readFileSync(new URL('../fixtures/visit-eligibility.v1.json', import.meta.url), 'utf8'),
) as { reasonOrder: string[]; cases: FixtureCase[] };

test('the eligibility reference answers every fixture case as the SQL decision does, reasons in the fixed order', () => {
  assert.ok(fixture.cases.length >= 16);
  assert.deepEqual(fixture.reasonOrder, [...ELIGIBILITY_REASONS]);
  for (const c of fixture.cases)
    assert.deepEqual(visitEligibilityDecision(c.input), c.expect, c.name);
});

test('the location band is inside, outside or unknown, and never keeps a coordinate', () => {
  assert.deepEqual([...LOCATION_BANDS], ['inside', 'outside', 'unknown']);
  const good = { distanceMetres: 80, accuracyMetres: 20, readingAgeSeconds: 5 };
  assert.equal(classifyLocationBand(good), 'inside');
  assert.equal(
    classifyLocationBand({ ...good, distanceMetres: 150 }),
    'inside',
    'the radius is inclusive',
  );
  assert.equal(classifyLocationBand({ ...good, distanceMetres: 151 }), 'outside');
  assert.equal(
    classifyLocationBand({ ...good, accuracyMetres: 100 }),
    'inside',
    'accuracy 100 m is acceptable',
  );
  assert.equal(classifyLocationBand({ ...good, accuracyMetres: 101 }), 'unknown');
  assert.equal(
    classifyLocationBand({ ...good, readingAgeSeconds: 60 }),
    'inside',
    'a 60 s reading is acceptable',
  );
  assert.equal(classifyLocationBand({ ...good, readingAgeSeconds: 61 }), 'unknown');
  assert.equal(classifyLocationBand({}), 'unknown', 'a denied or unavailable reading');
  assert.equal(
    classifyLocationBand({ distanceMetres: 10 }),
    'unknown',
    'no accuracy or age is not a reading',
  );
  assert.equal(classifyLocationBand({ ...good, distanceMetres: Number.NaN }), 'unknown');
  assert.equal(classifyLocationBand({ ...good, distanceMetres: -1 }), 'unknown');
  assert.equal(classifyLocationBand({ ...good, readingAgeSeconds: -1 }), 'unknown');
  assert.equal(classifyLocationBand({ ...good, accuracyMetres: -5 }), 'unknown');
  assert.equal(
    classifyLocationBand({ ...good, distanceMetres: 400 }, 500),
    'inside',
    'a gym may set its own radius',
  );
  assert.equal(VISIT_RULES.radiusMetres, 150);
  assert.equal(VISIT_RULES.readingMaxAgeSeconds, 60);
  assert.equal(VISIT_RULES.accuracyMaxMetres, 100);
});

test('time review: a clock more than ten minutes off, or a sync more than 72 hours late; the bounds themselves are fine', () => {
  const t0 = Date.parse(at);
  const iso = (ms: number) => new Date(ms).toISOString();
  const base = { occurredAt: iso(t0 - 60_000), receivedAt: at, clientNow: at };
  assert.equal(visitTimeReview(base), null);
  assert.equal(
    visitTimeReview({ ...base, clientNow: iso(t0 + 600_000) }),
    null,
    'exactly ten minutes',
  );
  assert.equal(visitTimeReview({ ...base, clientNow: iso(t0 + 600_001) }), 'clock_skew');
  assert.equal(visitTimeReview({ ...base, clientNow: iso(t0 - 600_001) }), 'clock_skew');
  assert.equal(
    visitTimeReview({ ...base, occurredAt: iso(t0 - 72 * 3_600_000) }),
    null,
    'exactly 72 hours',
  );
  assert.equal(visitTimeReview({ ...base, occurredAt: iso(t0 - 72 * 3_600_000 - 1) }), 'late_sync');
  assert.equal(
    visitTimeReview({ occurredAt: iso(t0 - 80 * 3_600_000), receivedAt: at }),
    'late_sync',
    'no client clock given',
  );
  assert.equal(
    visitTimeReview({ occurredAt: 'soon', receivedAt: at }),
    'clock_skew',
    'an unreadable time is questionable',
  );
  assert.equal(visitFutureRefused(iso(t0 + 300_000), at), false, 'five minutes ahead is the bound');
  assert.equal(visitFutureRefused(iso(t0 + 300_001), at), true);
  assert.equal(visitFutureRefused('soon', at), true);
});

test('a roster cache older than 24 hours at the visit cannot create a staff visit', () => {
  const t0 = Date.parse(at);
  const iso = (ms: number) => new Date(ms).toISOString();
  assert.equal(rosterFresh(iso(t0 - 24 * 3_600_000), at), true);
  assert.equal(rosterFresh(iso(t0 - 24 * 3_600_000 - 1), at), false);
  assert.equal(rosterFresh(iso(t0 + 1000), at), true, 'a sync after the visit is fresh');
  assert.equal(rosterFresh('yesterday', at), false);
});

test('the poster payload names a gym and a version only, with a 32 hex character MAC', () => {
  assert.equal(ok(posterPayloadSchema, poster), true);
  assert.deepEqual(parsePosterPayload(poster), { gymId: u(1), version: 2, mac: MAC });
  for (const bad of [
    '',
    'hello',
    `${poster}.${u(2)}`,
    ` ${poster} `,
    poster.replace('FLP1', 'flp1'),
    poster.slice(0, -1),
    `${poster}a`,
    `FLP1.${u(1)}.0.${MAC}`,
    `FLP1.${u(1)}.-1.${MAC}`,
    `FLP1.not-a-uuid.2.${MAC}`,
    `FLP1.${u(1)}.2.${'g'.repeat(32)}`,
  ]) {
    assert.equal(ok(posterPayloadSchema, bad), false, bad);
    assert.equal(parsePosterPayload(bad), null, bad);
  }
});

test('the check-in request is strict: a band, two clocks, an optional poster, and no coordinate of any kind', () => {
  const body = { visitId: u(3), occurredAt: at, clientNow: at, poster, locationBand: 'inside' };
  assert.equal(ok(checkinPayloadSchema, body), true);
  assert.equal(
    ok(checkinPayloadSchema, { ...body, poster: undefined }),
    true,
    'a manual check-in has no poster',
  );
  for (const extra of [
    { latitude: 12.97 },
    { longitude: 77.59 },
    { lat: 1, lng: 2 },
    { coords: { latitude: 1, longitude: 2 } },
    { location: { lat: 1 } },
    { distanceMetres: 12 },
    { accuracyMetres: 12 },
    { geo: [1, 2] },
  ])
    assert.equal(ok(checkinPayloadSchema, { ...body, ...extra }), false, JSON.stringify(extra));
  assert.equal(ok(checkinPayloadSchema, { ...body, locationBand: 'near' }), false);
  assert.equal(ok(checkinPayloadSchema, { ...body, occurredAt: 'yesterday' }), false);
  assert.equal(ok(checkinPayloadSchema, { ...body, clientNow: undefined }), false);
  assert.equal(ok(checkinPayloadSchema, { ...body, poster: 'FLP1.bad' }), false);
  assert.equal(
    ok(checkinCommandSchema, { id: u(4), gymId: u(1), kind: 'visit.checkin', payload: body }),
    true,
  );
  assert.equal(
    ok(checkinCommandSchema, { id: u(4), gymId: u(1), kind: 'visit.record', payload: body }),
    false,
  );
});

const record = {
  id: u(5),
  localDate: '2026-12-23',
  verification: 'self_verified',
  eligible: true,
  reasons: [],
  eligibilityVersion: 1,
  counted: true,
  duplicate: false,
};
test('the answers carry exactly the decided keys', () => {
  const checkin = { ...record, eventId: u(5), visitId: u(5), occurredAt: at };
  delete (checkin as { id?: string }).id;
  assert.equal(ok(checkinResultSchema, checkin), true);
  assert.equal(ok(checkinResultSchema, { ...checkin, actorId: u(9) }), false, 'no extra key');
  assert.equal(
    ok(checkinResultSchema, { ...checkin, reasons: ['mystery'] }),
    false,
    'reasons are a closed set',
  );
  assert.equal(ok(checkinResultSchema, { ...checkin, eligibilityVersion: 0 }), false);
  assert.equal(ok(visitRecordResultSchema, record), true);
  assert.equal(ok(visitRecordResultSchema, { ...record, verification: 'self' }), false);
  assert.equal(
    ok(visitReviewResultSchema, {
      id: u(5),
      decision: 'accept',
      review: 'accepted',
      eligible: true,
      reasons: [],
      eligibilityVersion: 2,
    }),
    true,
  );
  assert.equal(
    ok(visitReviewResultSchema, {
      id: u(5),
      decision: 'accept',
      review: 'accepted',
      eligible: true,
      reasons: [],
      eligibilityVersion: 2,
      memberId: u(9),
    }),
    false,
  );
  assert.equal(ok(visitRebuildResultSchema, { memberId: u(6), examined: 3, changed: 0 }), true);
  assert.equal(ok(visitRebuildResultSchema, { memberId: u(6), examined: 3 }), false);
  assert.equal(
    ok(visitReconcileResultSchema, { ...record, decision: 'accept', originalOperationId: u(7) }),
    true,
  );
  assert.equal(
    ok(visitReconcileResultSchema, { id: null, decision: 'reject', originalOperationId: u(7) }),
    true,
  );
  assert.equal(
    ok(visitReconcileResultSchema, { id: null, decision: 'accept', originalOperationId: u(7) }),
    false,
    'an acceptance has a visit',
  );
  assert.equal(
    ok(visitImportResultSchema, {
      created: 3,
      counted: 2,
      duplicateEvents: 1,
      unknownMembers: 1,
      invalid: 2,
    }),
    true,
  );
  assert.equal(
    ok(visitImportResultSchema, {
      created: -1,
      counted: 0,
      duplicateEvents: 0,
      unknownMembers: 0,
      invalid: 0,
    }),
    false,
  );
});

test('poster commands and answers', () => {
  assert.equal(
    ok(posterCommandSchema, { id: u(1), gymId: u(2), kind: 'poster.issue', payload: {} }),
    true,
  );
  assert.equal(
    ok(posterCommandSchema, {
      id: u(1),
      gymId: u(2),
      kind: 'poster.issue',
      payload: { revokePrevious: true },
    }),
    true,
  );
  assert.equal(
    ok(posterCommandSchema, {
      id: u(1),
      gymId: u(2),
      kind: 'poster.revoke',
      payload: { version: 1 },
    }),
    true,
  );
  assert.equal(
    ok(posterCommandSchema, {
      id: u(1),
      gymId: u(2),
      kind: 'poster.revoke',
      payload: { version: 0 },
    }),
    false,
  );
  assert.equal(
    ok(posterCommandSchema, { id: u(1), gymId: u(2), kind: 'poster.revoke', payload: {} }),
    false,
  );
  assert.equal(ok(posterIssueResultSchema, { version: 1, payload: poster, issuedAt: at }), true);
  assert.equal(
    ok(posterIssueResultSchema, { version: 1, payload: poster, issuedAt: at, secret: 'x' }),
    false,
  );
  assert.equal(ok(posterRevokeResultSchema, { version: 1, revokedAt: at }), true);
  const read = {
    gymId: u(2),
    current: { version: 2, payload: poster, issuedAt: at },
    versions: [
      { version: 1, issuedAt: at, revokedAt: at },
      { version: 2, issuedAt: at, revokedAt: null },
    ],
  };
  assert.equal(ok(posterReadSchema, read), true);
  assert.equal(ok(posterReadSchema, { ...read, current: null }), true);
  assert.equal(
    ok(posterReadSchema, {
      ...read,
      versions: [{ version: 1, issuedAt: at, revokedAt: null, secret: 'x' }],
    }),
    false,
  );
});

test('staff commands: record, review, rebuild, reconcile and import are strict and carry no coordinate', () => {
  const rec = { memberId: u(6), visitId: u(5), occurredAt: at };
  assert.equal(ok(visitRecordPayloadSchema, rec), true);
  assert.equal(ok(visitRecordPayloadSchema, { ...rec, clientNow: at, rosterSyncedAt: at }), true);
  assert.equal(ok(visitRecordPayloadSchema, { ...rec, latitude: 1 }), false);
  assert.equal(ok(visitReviewPayloadSchema, { visitId: u(5), decision: 'reject' }), true);
  assert.equal(ok(visitReviewPayloadSchema, { visitId: u(5), decision: 'ignore' }), false);
  assert.equal(ok(visitRebuildPayloadSchema, { memberId: u(6), cause: 'age_correction' }), true);
  assert.equal(ok(visitRebuildPayloadSchema, { memberId: u(6), cause: 'because' }), false);
  const rc = {
    visitId: u(5),
    memberId: u(6),
    originalOperationId: u(7),
    originalActorId: u(8),
    occurredAt: at,
    decision: 'accept',
  };
  assert.equal(ok(visitReconcilePayloadSchema, rc), true);
  assert.equal(ok(visitReconcilePayloadSchema, { ...rc, decision: 'maybe' }), false);
  const row = { externalEventId: 'E-1', memberNumber: 7, occurredAt: at };
  assert.equal(ok(visitImportPayloadSchema, { deviceId: 'door-1', rows: [row] }), true);
  assert.equal(ok(visitImportPayloadSchema, { deviceId: 'door 1!', rows: [row] }), false);
  assert.equal(ok(visitImportPayloadSchema, { deviceId: 'door-1', rows: [] }), false);
  assert.equal(
    ok(visitImportPayloadSchema, {
      deviceId: 'door-1',
      rows: Array.from({ length: VISIT_RULES.importMaxRows + 1 }, () => row),
    }),
    false,
  );
  assert.equal(
    ok(visitImportPayloadSchema, { deviceId: 'door-1', rows: [{ ...row, lat: 1 }] }),
    false,
  );
  assert.equal(
    ok(visitImportPayloadSchema, { deviceId: 'door-1', rows: [{ ...row, memberNumber: 0 }] }),
    false,
  );
  const preview = {
    rows: [{ index: 0, status: 'new' }],
    counts: {
      new: 1,
      sameDay: 0,
      duplicateEvent: 0,
      unknownMember: 0,
      invalidTime: 0,
      futureTime: 0,
      invalidRow: 0,
    },
  };
  assert.equal(ok(visitImportPreviewSchema, preview), true);
  assert.equal(
    ok(visitImportPreviewSchema, { ...preview, rows: [{ index: 0, status: 'odd' }] }),
    false,
  );
});

test('the member sees a pinned set of keys per visit; staff see the evidence', () => {
  const mine = {
    id: u(5),
    occurredAt: at,
    localDate: '2026-12-23',
    receivedAt: at,
    source: 'self',
    verification: 'self_verified',
    counted: true,
    eligible: true,
    eligibilityVersion: 1,
    reasons: [],
    review: null,
  };
  assert.equal(ok(myVisitsSchema, { visits: [mine] }), true);
  assert.equal(
    ok(myVisitsSchema, { visits: [{ ...mine, deviceId: 'door-1' }] }),
    false,
    'no device id',
  );
  assert.equal(ok(myVisitsSchema, { visits: [{ ...mine, actorId: u(1) }] }), false, 'no actor');
  assert.equal(
    ok(myVisitsSchema, { visits: [{ ...mine, externalEventId: 'E-1' }] }),
    false,
    'no external event',
  );
  const staff = {
    ...mine,
    memberId: u(6),
    locationBand: 'inside',
    posterVersion: 2,
    deviceId: null,
    externalEventId: null,
    actorId: u(1),
    reconciledFrom: null,
    versions: [{ version: 1, eligible: true, reasons: [], cause: 'occurrence', at }],
  };
  assert.equal(ok(staffVisitsSchema, { visits: [staff] }), true);
  assert.equal(
    ok(staffVisitsSchema, {
      visits: [{ ...staff, reconciledFrom: { operationId: u(7), actorId: u(8) } }],
    }),
    true,
  );
  assert.equal(
    ok(staffVisitsSchema, {
      visits: [
        { ...staff, versions: [{ version: 1, eligible: true, reasons: [], cause: 'whim', at }] },
      ],
    }),
    false,
  );
});

test('the gym command surface lists the new visit kinds, and only owner and manager may review, rebuild, reconcile and import', () => {
  for (const kind of ['visit.review', 'visit.rebuild', 'visit.reconcile', 'visit.import'])
    assert.ok((GYM_COMMAND_KINDS as readonly string[]).includes(kind), kind);
  for (const kind of ['visit.review', 'visit.rebuild', 'visit.reconcile', 'visit.import']) {
    assert.deepEqual(gymPermissions.gym_command_v1[kind as 'visit.review'], ['owner', 'manager']);
    assert.equal(gymCanRun('gym_command_v1', kind, 'front_desk'), false, kind);
    assert.equal(gymCanRun('gym_command_v1', kind, 'member'), false, kind);
  }
  assert.equal(gymCanRun('gym_command_v1', 'visit.record', 'front_desk'), true);
});

// Real answers captured from the disposable replay by scripts/backend/capture-g19-samples.mjs while the three visit suites ran
// (synthetic data; the signing part of every poster text is replaced). If the server's shape and the published contract ever differ,
// this is where it shows.
interface Sample {
  rpc: string;
  kind?: string;
  data: unknown;
}
const samples = (
  JSON.parse(
    readFileSync(new URL('../fixtures/gym-visit-samples.v1.json', import.meta.url), 'utf8'),
  ) as { samples: Sample[] }
).samples;
const sampleSchemas: Record<string, { safeParse(v: unknown): { success: boolean } }[]> = {
  'gym_checkin_v1|visit.checkin': [checkinResultSchema],
  'gym_command_v1|visit.record': [visitRecordResultSchema],
  'gym_command_v1|visit.review': [visitReviewResultSchema],
  'gym_command_v1|visit.rebuild': [visitRebuildResultSchema],
  'gym_command_v1|visit.reconcile': [visitReconcileResultSchema],
  'gym_command_v1|visit.import': [visitImportResultSchema],
  'gym_my_visits_v1|': [myVisitsSchema],
  'gym_poster_command_v1|poster.issue': [posterIssueResultSchema],
  'gym_poster_command_v1|poster.revoke': [posterRevokeResultSchema],
  'gym_poster_v1|': [posterReadSchema],
  'gym_visit_import_preview_v1|': [visitImportPreviewSchema],
  'gym_visits_v1|': [staffVisitsSchema],
};
test('every real server answer captured from the replay parses under the published schema', () => {
  assert.ok(samples.length >= 30);
  const seen = new Set<string>();
  for (const { rpc, kind, data } of samples) {
    const key = `${rpc}|${kind ?? ''}`;
    seen.add(key);
    const schemas = sampleSchemas[key];
    assert.ok(schemas, `no schema for ${key}`);
    assert.ok(
      schemas.some((schema) => ok(schema, data)),
      `${key}: ${JSON.stringify(data).slice(0, 200)}`,
    );
  }
  assert.deepEqual([...seen].sort(), Object.keys(sampleSchemas).sort(), 'every route is sampled');
  assert.equal(
    JSON.stringify(samples).includes('"secret"'),
    false,
    'no signing secret in a sample',
  );
  const answer = (rpc: string, when: (data: Record<string, unknown>) => boolean) =>
    samples.some((x) => x.rpc === rpc && when(x.data as Record<string, unknown>));
  assert.ok(
    answer('gym_poster_v1', (d) => d.current === null),
    'a gym with no poster is sampled',
  );
  assert.ok(
    answer('gym_my_visits_v1', (d) => Array.isArray(d.visits) && d.visits.length === 0),
    'a member with no visits is sampled',
  );
  assert.ok(
    answer('gym_visits_v1', (d) => Array.isArray(d.visits) && d.visits.length === 0),
    'a gym with no visits is sampled',
  );
});
