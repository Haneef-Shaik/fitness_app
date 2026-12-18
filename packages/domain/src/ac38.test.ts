import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { z } from 'zod';
import { addDays, adherence, localDateAt } from './calculations.ts';
import {
  completedLate,
  effectiveStatus,
  mayCount,
  startIsNotInFuture,
  statusAfterRelease,
  type OccurrenceState,
} from './plans.ts';
import { relinkProblem, weekBounds } from './relink.ts';

// One fixture file drives this test and scripts/backend/verify-schedule.mjs (AC38, PRD 6.3). The expectations live only in
// the fixture; this file is the TypeScript model of the rules (packages/domain/src/plans.ts) running it.
const fixtureUrl = new URL('../fixtures/ac38-occurrences.v1.json', import.meta.url);
const key = z.string().regex(/^[a-z0-9]+$/);
const after = z.strictObject({
  completed: z.boolean().optional(),
  late: z.boolean().optional(),
  status: z.enum(['pending', 'completed', 'missed', 'cancelled']).optional(),
  session: key.nullable().optional(),
});
const expectation = z.enum(['ok', 'refused', 'conflict']);
const afterMap = z.record(key, after).optional();
const step = z.discriminatedUnion('do', [
  z.strictObject({
    do: z.literal('start'),
    session: key,
    at: z.strictObject({ date: z.string(), time: z.string(), offset: z.string() }),
    occurrence: key.nullable(),
    expect: expectation,
    after: afterMap,
  }),
  z.strictObject({ do: z.literal('finish'), session: key, expect: expectation, after: afterMap }),
  z.strictObject({ do: z.literal('discard'), session: key, expect: expectation, after: afterMap }),
  z.strictObject({ do: z.literal('delete'), session: key, expect: expectation, after: afterMap }),
  z.strictObject({ do: z.literal('restore'), session: key, expect: expectation, after: afterMap }),
  z.strictObject({
    do: z.literal('relink'),
    session: key,
    to: key,
    expect: expectation,
    after: afterMap,
    weeks: z
      .array(
        z.strictObject({ of: key, completed: z.number().int(), due: z.number().int() }),
      )
      .optional(),
  }),
]);
const fixtureSchema = z.strictObject({
  fixture: z.literal('ac38-occurrences'),
  fixtureVersion: z.literal(1),
  source: z.string().min(1),
  dates: z.string().min(1),
  at: z.string().min(1),
  rules: z.array(z.string().min(1)).min(5),
  expect: z.string().min(1),
  scenarios: z
    .array(
      z.strictObject({
        id: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
        source: z.string().min(1),
        zone: z.string().min(1),
        occurrences: z.array(
          z.strictObject({
            key,
            date: z.string(),
            status: z.enum(['pending', 'missed', 'cancelled']),
          }),
        ),
        steps: z.array(step).min(1),
      }),
    )
    .min(8),
});
const fixture = fixtureSchema.parse(JSON.parse(readFileSync(fixtureUrl, 'utf8')));
type Scenario = (typeof fixture.scenarios)[number];

function resolveDate(token: string, zone: string, now: string): string {
  const match = /^today(?:([+-])(\d+))?$/.exec(token);
  if (!match) return token;
  const today = localDateAt(now, zone);
  return match[1] ? addDays(today, (match[1] === '-' ? -1 : 1) * Number(match[2])) : today;
}

interface Session {
  startedAt: string;
  occurrence: string | null;
  status: 'in_progress' | 'completed' | 'discarded';
  deleted: boolean;
}

function run(scenario: Scenario, now: string) {
  const zone = scenario.zone;
  const today = localDateAt(now, zone);
  const occurrences = new Map<string, OccurrenceState>(
    scenario.occurrences.map((o) => [
      o.key,
      { date: resolveDate(o.date, zone, now), timezone: zone, status: o.status, sessionId: null },
    ]),
  );
  const sessions = new Map<string, Session>();
  const occurrenceOf = (name: string | null) => (name === null ? null : occurrences.get(name)!);
  for (const [index, s] of scenario.steps.entries()) {
    const where = `${scenario.id} step ${index + 1} (${s.do} ${s.session})`;
    let ok: boolean;
    let outcome: 'ok' | 'refused' | 'conflict' | null = null;
    if (s.do === 'start') {
      const at = new Date(
        `${resolveDate(s.at.date, zone, now)}T${s.at.time}:00${s.at.offset}`,
      ).toISOString();
      const o = occurrenceOf(s.occurrence);
      const busy = [...sessions.values()].some((x) => x.status === 'in_progress' && !x.deleted);
      ok = !busy && startIsNotInFuture(at, now) && (o === null || mayCount(o, at, s.session));
      if (ok) {
        sessions.set(s.session, {
          startedAt: at,
          occurrence: s.occurrence,
          status: 'in_progress',
          deleted: false,
        });
        if (o) occurrences.set(s.occurrence!, { ...o, sessionId: s.session });
      }
    } else {
      const session = sessions.get(s.session);
      const link = session?.occurrence ?? null;
      const o = occurrenceOf(link);
      if (s.do === 'finish') {
        ok = session?.status === 'in_progress';
        if (ok) {
          sessions.set(s.session, { ...session!, status: 'completed' });
          if (o) occurrences.set(link!, { ...o, status: 'completed' });
        }
      } else if (s.do === 'discard') {
        ok = session?.status === 'in_progress';
        if (ok) {
          sessions.set(s.session, { ...session!, status: 'discarded' });
          if (o)
            occurrences.set(link!, { ...o, status: statusAfterRelease(o, today), sessionId: null });
        }
      } else if (s.do === 'delete') {
        ok = session?.status === 'completed' && !session.deleted;
        if (ok) {
          sessions.set(s.session, { ...session!, deleted: true });
          if (o)
            occurrences.set(link!, { ...o, status: statusAfterRelease(o, today), sessionId: null });
        }
      } else if (s.do === 'relink') {
        const target = occurrenceOf(s.to);
        const problem =
          !session || session.status !== 'completed' || session.deleted || !target
            ? 'refused'
            : relinkProblem(target, session.startedAt, s.session);
        ok = problem === null;
        outcome = ok ? 'ok' : problem === 'occupied' ? 'conflict' : 'refused';
        if (ok && session && target) {
          if (o)
            occurrences.set(link!, { ...o, status: statusAfterRelease(o, today), sessionId: null });
          occurrences.set(s.to, { ...target, status: 'completed', sessionId: s.session });
          sessions.set(s.session, { ...session, occurrence: s.to });
        }
      } else {
        ok =
          session?.deleted === true &&
          (o === null || (o.sessionId === null && o.status !== 'cancelled'));
        if (ok) {
          sessions.set(s.session, { ...session!, deleted: false });
          if (o) occurrences.set(link!, { ...o, status: 'completed', sessionId: s.session });
        }
      }
    }
    assert.equal(outcome ?? (ok ? 'ok' : 'refused'), s.expect, `${where}: expected ${s.expect}`);
    if (s.do === 'relink')
      for (const want of s.weeks ?? []) {
        const day = (occurrences.get(want.of) ?? assert.fail(`${where}: no occurrence ${want.of}`))
          .date;
        const got = adherence([...occurrences.values()], today, weekBounds(day));
        assert.deepEqual(
          { completed: got?.completed ?? 0, due: got?.due ?? 0 },
          { completed: want.completed, due: want.due },
          `${where}: week of ${want.of}`,
        );
      }
    for (const [name, want] of Object.entries(s.after ?? {})) {
      const o = occurrences.get(name) ?? assert.fail(`${where}: no occurrence ${name}`);
      const status = effectiveStatus(o, today);
      const holder = o.sessionId === null ? null : sessions.get(o.sessionId)!;
      if (want.status !== undefined) assert.equal(status, want.status, `${where}: ${name} status`);
      if (want.completed !== undefined)
        assert.equal(status === 'completed', want.completed, `${where}: ${name} completed`);
      if (want.late !== undefined)
        assert.equal(
          completedLate(o, holder ? localDateAt(holder.startedAt, zone) : null),
          want.late,
          `${where}: ${name} late`,
        );
      if (want.session !== undefined)
        assert.equal(o.sessionId, want.session, `${where}: ${name} session`);
    }
  }
}

test('the fixture is well formed and covers each AC38 branch', () => {
  const ids = fixture.scenarios.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of [
    'prd-monday-selected-then-delete',
    'prd-tuesday-selected',
    'prd-unscheduled',
    'window-seven-days',
    'cancelled-stays-cancelled',
    'discard-releases-the-reservation',
    'delete-resets-to-pending-or-missed',
    'restore-relinks-only-while-free',
    'relink-within-a-week',
    'relink-across-weeks',
    'relink-an-unscheduled-workout',
    'relink-an-occupied-day-is-a-conflict',
    'relink-refuses-an-ineligible-day',
    'relink-then-delete-resets-the-new-day',
  ])
    assert.ok(ids.includes(id), id);
});

for (const scenario of fixture.scenarios)
  test(`AC38 fixture: ${scenario.id}`, () => run(scenario, new Date().toISOString()));

test('the PRD fixture gives the same result on a different clock day', () => {
  run(
    fixture.scenarios.find((s) => s.id === 'prd-monday-selected-then-delete')!,
    '2026-10-20T06:00:00.000Z',
  );
});
