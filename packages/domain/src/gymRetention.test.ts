import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ABSENCE_CONFIDENCE_REASONS,
  ALERT_BASES,
  ALERT_DISPOSITIONS,
  ALERT_REFUSALS,
  ALERT_ROUTE_HINTS,
  ALERT_VERIFICATIONS,
  RENEWAL_OFFSETS,
  RETENTION_RULES,
  absenceConfidence,
  absencePrecision,
  alertCommandResultSchema,
  alertCommandSchema,
  alertOutcomeRefusal,
  callsSchema,
  coverageReadSchema,
  lastOpenDates,
  membershipLastIncluded,
  precisionReadSchema,
  renewalLogicalKey,
  renewalReminderDates,
  renewalRemindersSchema,
  renewalWindowOpen,
  weekStart,
} from './gymRetention.ts';
import { GYM_COMMAND_KINDS } from './gym.ts';

const read = (name: string) =>
  JSON.parse(readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8'));
const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

test('the renewal schedule reference answers every fixture case as the SQL finance rule does (31 January to 28 February included)', () => {
  const f = read('renewal-schedule.v1.json') as {
    offsets: number[];
    cases: {
      name: string;
      startsOn: string;
      durationValue: number;
      durationUnit: 'days' | 'months';
      endsOn: string;
      lastIncluded: string;
      reminders: Record<string, string>;
    }[];
  };
  assert.deepEqual(f.offsets, [...RENEWAL_OFFSETS]);
  assert.ok(f.cases.length >= 8);
  for (const c of f.cases) {
    const last = membershipLastIncluded(c.startsOn, c.durationValue, c.durationUnit);
    assert.equal(last, c.lastIncluded, c.name);
    const dates = renewalReminderDates(last);
    assert.deepEqual(
      Object.fromEntries(dates.map((d) => [String(d.offsetDays), d.dueDate])),
      c.reminders,
      c.name,
    );
  }
  const jan31 = f.cases[0]!;
  assert.equal(jan31.startsOn, '2027-01-31');
  assert.equal(jan31.lastIncluded, '2027-02-28');
});

test('a malformed start date or duration is refused, not guessed', () => {
  assert.throws(() => membershipLastIncluded('2027-02-30', 1, 'months'), /date/);
  assert.throws(() => membershipLastIncluded('31/01/2027', 1, 'months'), /date/);
  assert.throws(() => membershipLastIncluded('2027-01-31', 0, 'months'), /duration/);
  assert.throws(() => membershipLastIncluded('2027-01-31', 1.5, 'days'), /duration/);
  assert.throws(() => renewalReminderDates('2027-13-01'), /date/);
});

test('the reminder key names gym, member, membership, purpose and offset and nothing that changes', () => {
  const key = renewalLogicalKey({
    gymId: u(1),
    memberId: u(2),
    membershipId: u(3),
    offsetDays: -7,
  });
  assert.equal(key, `${u(1)}/${u(2)}/${u(3)}/renewal/-7`);
  assert.equal(
    renewalLogicalKey({ gymId: u(1), memberId: u(2), membershipId: u(3), offsetDays: 3 }),
    `${u(1)}/${u(2)}/${u(3)}/renewal/3`,
  );
  assert.throws(
    () => renewalLogicalKey({ gymId: u(1), memberId: u(2), membershipId: u(3), offsetDays: 2 }),
    /offset/,
  );
});

test('dispatch is allowed from 09:00 up to, not including, 20:00 gym time', () => {
  assert.equal(RETENTION_RULES.windowStartHour, 9);
  assert.equal(RETENTION_RULES.windowEndHour, 20);
  assert.equal(RETENTION_RULES.dispatchHour, 10);
  assert.equal(renewalWindowOpen(8 * 60 + 59), false);
  assert.equal(renewalWindowOpen(9 * 60), true);
  assert.equal(renewalWindowOpen(10 * 60), true);
  assert.equal(renewalWindowOpen(19 * 60 + 59), true);
  assert.equal(renewalWindowOpen(20 * 60), false);
  assert.equal(renewalWindowOpen(23 * 60 + 59), false);
  assert.equal(renewalWindowOpen(0), false);
  assert.throws(() => renewalWindowOpen(-1), /minute/);
  assert.throws(() => renewalWindowOpen(24 * 60), /minute/);
});

test('absence confidence gives the fixture answer for every case, reasons in the fixed order', () => {
  const f = read('absence-confidence.v1.json') as {
    reasonOrder: string[];
    cases: {
      name: string;
      input: Parameters<typeof absenceConfidence>[0];
      expect: ReturnType<typeof absenceConfidence>;
    }[];
  };
  assert.deepEqual(f.reasonOrder, [...ABSENCE_CONFIDENCE_REASONS]);
  assert.ok(f.cases.length >= 12);
  for (const c of f.cases) assert.deepEqual(absenceConfidence(c.input), c.expect, c.name);
  assert.throws(
    () =>
      absenceConfidence({
        mode: 'complete',
        linked: true,
        completeDays: 3,
        partialDays: 0,
        unknownDays: 0,
        priorVisits: 2,
      }),
    /seven/,
  );
});

test('the outcome rules give the fixture refusal for every case, in the fixed order', () => {
  const f = read('alert-outcome-rules.v1.json') as {
    dispositions: string[];
    verifications: string[];
    bases: string[];
    refusalOrder: string[];
    cases: {
      name: string;
      input: Parameters<typeof alertOutcomeRefusal>[0];
      expect: { refusal: string | null };
    }[];
  };
  assert.deepEqual(f.dispositions, [...ALERT_DISPOSITIONS]);
  assert.deepEqual(f.verifications, [...ALERT_VERIFICATIONS]);
  assert.deepEqual(f.bases, [...ALERT_BASES]);
  assert.deepEqual(f.refusalOrder, [...ALERT_REFUSALS]);
  assert.ok(f.cases.length >= 28);
  for (const c of f.cases) assert.equal(alertOutcomeRefusal(c.input), c.expect.refusal, c.name);
  // Every refusal in the order is produced by at least one case, so none is dead.
  for (const refusal of f.refusalOrder)
    assert.ok(
      f.cases.some((c) => c.expect.refusal === refusal),
      refusal,
    );
});

test('precision is verified absence over verified absence plus verified false alarm; unknown is excluded and shown', () => {
  const f = read('absence-precision.v1.json') as {
    cases: {
      name: string;
      input: Parameters<typeof absencePrecision>[0];
      expect: ReturnType<typeof absencePrecision>;
    }[];
  };
  assert.ok(f.cases.length >= 8);
  for (const c of f.cases) assert.deepEqual(absencePrecision(c.input), c.expect, c.name);
  const prd = absencePrecision({ verifiedAbsence: 4, verifiedFalseAlarm: 2, unknown: 4 });
  assert.deepEqual(prd.precision, { numerator: 4, denominator: 6, percentTenths: 667 });
  assert.deepEqual(prd.coverage, { numerator: 6, denominator: 10 });
  assert.throws(
    () => absencePrecision({ verifiedAbsence: -1, verifiedFalseAlarm: 0, unknown: 0 }),
    /count/,
  );
  assert.throws(
    () => absencePrecision({ verifiedAbsence: 1.5, verifiedFalseAlarm: 0, unknown: 0 }),
    /count/,
  );
});

test('the last seven open dates skip closed days and never include today', () => {
  // 2027-02-24 is a Wednesday. Open Monday to Saturday (dow 1..6): Sunday 21 February is closed.
  const open = lastOpenDates('2027-02-24', [1, 2, 3, 4, 5, 6], 7);
  assert.deepEqual(open, [
    '2027-02-16',
    '2027-02-17',
    '2027-02-18',
    '2027-02-19',
    '2027-02-20',
    '2027-02-22',
    '2027-02-23',
  ]);
  assert.deepEqual(lastOpenDates('2027-02-24', [0, 1, 2, 3, 4, 5, 6], 3), [
    '2027-02-21',
    '2027-02-22',
    '2027-02-23',
  ]);
  assert.deepEqual(lastOpenDates('2027-03-01', [1], 2), ['2027-02-15', '2027-02-22']);
  assert.deepEqual(lastOpenDates('2027-02-24', [], 7), []);
  assert.deepEqual(lastOpenDates('2027-02-24', [1, 2, 3, 4, 5, 6], 0), []);
});

test('the week starts on Monday', () => {
  assert.equal(weekStart('2027-02-22'), '2027-02-22');
  assert.equal(weekStart('2027-02-28'), '2027-02-22');
  assert.equal(weekStart('2027-03-01'), '2027-03-01');
  assert.equal(weekStart('2026-12-21'), '2026-12-21');
  assert.throws(() => weekStart('nope'), /date/);
});

test('alert commands are strict: no free text, one kind each, ids and codes only', () => {
  const base = { id: u(1), gymId: u(2) };
  const good = [
    { kind: 'coverage.mark', payload: { date: '2027-02-20', state: 'complete' } },
    {
      kind: 'alert.outcome',
      payload: {
        alertId: u(3),
        disposition: 'contacted',
        verification: 'verified_absence',
        basis: 'member_confirmed_absence',
      },
    },
    { kind: 'alert.snooze', payload: { alertId: u(3) } },
    { kind: 'alert.snooze', payload: { alertId: u(3), days: 14 } },
    { kind: 'alert.resolve', payload: { alertId: u(3) } },
  ];
  for (const c of good)
    assert.equal(alertCommandSchema.safeParse({ ...base, ...c }).success, true, c.kind);
  const bad: [string, unknown][] = [
    ['unknown kind', { kind: 'alert.note', payload: {} }],
    [
      'a note on an outcome',
      { kind: 'alert.outcome', payload: { ...good[1]!.payload, note: 'x' } },
    ],
    [
      'a free-text reason on a resolve',
      { kind: 'alert.resolve', payload: { alertId: u(3), reason: 'called' } },
    ],
    ['snooze for no days', { kind: 'alert.snooze', payload: { alertId: u(3), days: 0 } }],
    ['snooze for a year', { kind: 'alert.snooze', payload: { alertId: u(3), days: 365 } }],
    [
      'coverage of a bad state',
      { kind: 'coverage.mark', payload: { date: '2027-02-20', state: 'x' } },
    ],
    [
      'coverage of a bad date',
      { kind: 'coverage.mark', payload: { date: '2027-02-30', state: 'complete' } },
    ],
    [
      'an outcome with an unknown disposition',
      { kind: 'alert.outcome', payload: { ...good[1]!.payload, disposition: 'ghosted' } },
    ],
  ];
  for (const [name, c] of bad)
    assert.equal(alertCommandSchema.safeParse({ ...base, ...(c as object) }).success, false, name);
});

test('the gym command kinds are not widened by the retention commands (they have their own route)', () => {
  for (const kind of ['coverage.mark', 'alert.outcome', 'alert.snooze', 'alert.resolve'])
    assert.equal((GYM_COMMAND_KINDS as readonly string[]).includes(kind), false, kind);
});

test('the read answers are strict and carry no name, number or note', () => {
  const alert = {
    id: u(10),
    memberId: u(11),
    rule: 'absence',
    ruleVersion: 1,
    periodStart: '2027-02-16',
    periodEnd: '2027-02-23',
    confidence: 'high',
    confidenceReasons: ['capture_complete', 'prior_visits_ok'],
    coverageGaps: [],
    contactAllowed: true,
    milestone: null,
    status: 'open',
    snoozedUntil: null,
    closedReason: null,
    createdAt: '2027-02-24T05:00:00.000Z',
    latestOutcome: null,
  };
  const calls = {
    asOf: '2027-02-24',
    coverage: {
      mode: 'complete',
      days: [{ date: '2027-02-23', state: 'complete' }],
    },
    overdueRenewals: [],
    absenceHigh: [alert],
    absenceLow: [],
    praise: [],
  };
  assert.equal(callsSchema.safeParse(calls).success, true);
  assert.equal(callsSchema.safeParse({ ...calls, extra: 1 }).success, false);
  // The opt-out flag is mandatory on every entry: an app must never have to guess whether a member may be contacted.
  const { contactAllowed: _omitted, ...withoutFlag } = alert;
  assert.equal(callsSchema.safeParse({ ...calls, absenceHigh: [withoutFlag] }).success, false);
  const renewal = {
    memberId: u(11),
    membershipId: u(12),
    lastIncluded: '2027-02-20',
    daysOverdue: 4,
  };
  assert.equal(
    callsSchema.safeParse({ ...calls, overdueRenewals: [{ ...renewal, contactAllowed: false }] })
      .success,
    true,
  );
  assert.equal(callsSchema.safeParse({ ...calls, overdueRenewals: [renewal] }).success, false);
  assert.equal(
    callsSchema.safeParse({ ...calls, absenceHigh: [{ ...alert, name: 'Someone' }] }).success,
    false,
  );
  assert.equal(
    callsSchema.safeParse({ ...calls, absenceHigh: [{ ...alert, phone: '+919000000000' }] })
      .success,
    false,
  );
  const reminders = {
    reminders: [
      {
        memberId: u(11),
        membershipId: u(12),
        offsetDays: -7,
        lastIncluded: '2027-02-28',
        dueDate: '2027-02-21',
        runAfter: '2027-02-21T04:30:00.000Z',
        scheduleVersion: 1,
        status: 'planned',
        reason: null,
      },
    ],
  };
  assert.equal(renewalRemindersSchema.safeParse(reminders).success, true);
  assert.equal(
    renewalRemindersSchema.safeParse({
      reminders: [{ ...reminders.reminders[0], body: 'Your membership runs to 28 February' }],
    }).success,
    false,
  );
  const precision = {
    from: null,
    to: null,
    high: {
      alerts: 10,
      resolved: 10,
      verifiedAbsence: 4,
      verifiedFalseAlarm: 2,
      unknown: 4,
      precision: { numerator: 4, denominator: 6, percentTenths: 667 },
      coverage: { numerator: 6, denominator: 10 },
    },
    low: {
      alerts: 0,
      resolved: 0,
      verifiedAbsence: 0,
      verifiedFalseAlarm: 0,
      unknown: 0,
      precision: null,
      coverage: null,
    },
  };
  assert.equal(precisionReadSchema.safeParse(precision).success, true);
  assert.equal(
    precisionReadSchema.safeParse({
      ...precision,
      high: { ...precision.high, precision: { numerator: 4, denominator: 6 } },
    }).success,
    false,
  );
});

// Real answers captured from the disposable replay by scripts/backend/capture-g20-samples.mjs while the three retention suites ran
// (synthetic data: ids, dates, counts and fixed codes only). If the server's shape and the published contract ever differ, this is where it shows.
interface Sample {
  rpc: string;
  kind?: string;
  data: unknown;
}
const samples = (
  JSON.parse(
    readFileSync(new URL('../fixtures/gym-retention-samples.v1.json', import.meta.url), 'utf8'),
  ) as { samples: Sample[] }
).samples;
const sampleSchemas: Record<string, { safeParse(v: unknown): { success: boolean } }[]> = {
  'gym_calls_v1|': [callsSchema],
  'gym_coverage_v1|': [coverageReadSchema],
  'gym_alert_precision_v1|': [precisionReadSchema],
  'gym_renewal_reminders_v1|': [renewalRemindersSchema],
  'gym_alert_command_v1|coverage.mark': [alertCommandResultSchema],
  'gym_alert_command_v1|alert.outcome': [alertCommandResultSchema],
  'gym_alert_command_v1|alert.snooze': [alertCommandResultSchema],
  'gym_alert_command_v1|alert.resolve': [alertCommandResultSchema],
};
test('every real server answer captured from the replay parses under the published schema', () => {
  assert.ok(samples.length >= 12);
  const seen = new Set<string>();
  for (const { rpc, kind, data } of samples) {
    const key = `${rpc}|${kind ?? ''}`;
    seen.add(key);
    const schemas = sampleSchemas[key];
    assert.ok(schemas, `no schema for ${key}`);
    assert.ok(
      schemas.some((schema) => schema.safeParse(data).success),
      `${key}: ${JSON.stringify(data).slice(0, 200)}`,
    );
  }
  assert.deepEqual([...seen].sort(), Object.keys(sampleSchemas).sort(), 'every route is sampled');
  const text = JSON.stringify(samples);
  for (const word of ['"name"', '"phone"', '"notes"', '"body"', '"tags"', '"email"'])
    assert.equal(text.includes(word), false, `no ${word} in a sample`);
  const calls = samples
    .filter((x) => x.rpc === 'gym_calls_v1')
    .map((x) => x.data as Record<string, unknown[]>);
  assert.ok(
    calls.some((d) => (d.absenceHigh ?? []).length > 0),
    'a high-confidence absence is sampled',
  );
  assert.ok(
    calls.some((d) => (d.absenceLow ?? []).length > 0),
    'a low-confidence absence is sampled',
  );
  assert.ok(
    calls.some((d) => (d.praise ?? []).length > 0),
    'praise is sampled',
  );
  assert.ok(
    calls.some((d) => (d.overdueRenewals ?? []).length > 0),
    'an overdue renewal is sampled',
  );
});

test('every hint the retention routes answer with is published, and every published hint is answered by a route or the outcome rule', () => {
  const sql = ['20261224090000_g20_retention_state.sql', '20261224090100_g20_retention_engine.sql']
    .map((f) => readFileSync(new URL(`../../../supabase/migrations/${f}`, import.meta.url), 'utf8'))
    .join('\n');
  const used = new Set([...sql.matchAll(/hint='([a-z_]+)'/g)].map((m) => m[1]));
  for (const hint of used) assert.ok(ALERT_ROUTE_HINTS.includes(hint as never), hint);
  for (const hint of ALERT_ROUTE_HINTS)
    assert.ok(used.has(hint) || sql.includes(`'${hint}'`), `${hint} is never answered`);
});
