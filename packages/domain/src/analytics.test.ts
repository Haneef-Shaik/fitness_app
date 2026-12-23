import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readdirSync, readFileSync } from 'node:fs';
import {
  analyticsEventRecordSchema,
  analyticsRecordArgsSchema,
  ANALYTICS_EVENTS,
  CLIENT_ANALYTICS_EVENTS,
} from './analytics.ts';

// PL-10: product analytics events (PRD 23.3). The list is closed, and an event has no place for personal data.

const PRD_23_3 = [
  'signup_started',
  'signup_completed',
  'onboarding_completed',
  'workout_started',
  'set_committed',
  'workout_finished',
  'history_previous_opened',
  'meal_confirmed',
  'analysis_started',
  'analysis_ready',
  'analysis_confirmed',
  'analysis_failed',
  'paywall_opened',
  'purchase_verified',
  'gym_import_completed',
  'invite_sent',
  'gym_linked',
  'visit_saved',
  'payment_recorded',
  'freeze_decided',
  'programme_offer_accepted',
];

const record = {
  event: 'set_committed',
  version: 1,
  subjectId: '6f1b1c3e-0f53-4a3a-9d55-3b6f0c1f9a11',
  gymSubjectId: null,
  operationId: '0b9c6a52-1c0e-4d8e-8a3f-6f7a2f0e4b22',
  occurredAt: '2026-12-23T10:00:00.000Z',
};

test('the catalog is exactly the PRD 23.3 event list', () => {
  assert.deepEqual([...ANALYTICS_EVENTS].sort(), [...PRD_23_3].sort());
});

test('a phone may send only the two events the server cannot see', () => {
  assert.deepEqual([...CLIENT_ANALYTICS_EVENTS], ['history_previous_opened', 'paywall_opened']);
});

test('an event record carries pseudonymous ids, a version, a time and the operation id', () => {
  assert.deepEqual(analyticsEventRecordSchema.parse(record), record);
  for (const key of Object.keys(record))
    assert.equal(
      analyticsEventRecordSchema.safeParse({ ...record, [key]: undefined }).success,
      false,
      key,
    );
});

// Box 2: there is no field an identity, a meal, a weight, a picture or a health value could enter.
const PERSONAL: Record<string, unknown> = {
  name: 'Zebulon Sentinel',
  phone: '+919999900001',
  email: 'z@example.test',
  mealText: 'paneer butter masala',
  label: 'paneer butter masala',
  weightKg: 83.7,
  imageUrl: 'https://cdn.example.test/a/b.jpg',
  heartRate: 61,
  bodyFat: 22,
  note: 'free text',
  properties: { kcal: 500 },
};

test('no personal or health value can be added to an event record or a send', () => {
  const send = {
    p_event: 'paywall_opened',
    p_operation_id: record.operationId,
    p_user: record.subjectId,
  };
  assert.deepEqual(analyticsRecordArgsSchema.parse(send), send);
  for (const [key, value] of Object.entries(PERSONAL)) {
    assert.equal(
      analyticsEventRecordSchema.safeParse({ ...record, [key]: value }).success,
      false,
      key,
    );
    assert.equal(
      analyticsRecordArgsSchema.safeParse({ ...send, [key]: value }).success,
      false,
      key,
    );
  }
  // Nor through a field that does exist.
  for (const value of Object.values(PERSONAL)) {
    for (const key of Object.keys(record).filter((k) => k !== 'version'))
      if (value !== null)
        assert.equal(
          analyticsEventRecordSchema.safeParse({ ...record, [key]: value }).success,
          false,
          `${key}=${String(value)}`,
        );
  }
});

test('a server-only event is refused in a send', () => {
  assert.equal(
    analyticsRecordArgsSchema.safeParse({
      p_event: 'purchase_verified',
      p_operation_id: record.operationId,
      p_user: record.subjectId,
    }).success,
    false,
  );
});

// The database catalog, the package and the written catalog name the same events.
const root = new URL('../../../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');

test('the migration seeds exactly the catalog, with the client flag on the two client events', () => {
  const sql = read('supabase/migrations/20270107090000_pl10_analytics.sql');
  const block = /insert into private\.analytics_catalog[^;]*values([^;]*);/.exec(sql)?.[1] ?? '';
  const rows = [...block.matchAll(/\('([a-z_]+)',\s*(\d+),\s*(true|false)\)/g)];
  assert.deepEqual(rows.map((row) => row[1]).sort(), [...ANALYTICS_EVENTS].sort());
  assert.deepEqual(
    rows.filter((row) => row[3] === 'true').map((row) => row[1]),
    [...CLIENT_ANALYTICS_EVENTS],
  );
});

test('docs/operations/EVENTS.md lists exactly the catalog', () => {
  const rows = [...read('docs/operations/EVENTS.md').matchAll(/^\| `([a-z_]+)` \| \d+ \|/gm)];
  assert.deepEqual(rows.map((row) => row[1]).sort(), [...ANALYTICS_EVENTS].sort());
});

/** SQL without its comments, and with nothing inside a string able to start a comment or end a statement. */
const plain = (sql: string): string =>
  sql.replace(/--[^\n]*|\/\*[\s\S]*?\*\/|'(?:[^']|'')*'|"(?:[^"]|"")*"/g, (token) => {
    // A string keeps its words, so dynamic SQL is still read.
    if (token.startsWith("'")) return token.replace(/[;*/-]/g, ' ');
    if (!token.startsWith('"')) return ' ';
    const name = token.slice(1, -1);
    // A column quoted as a keyword is still a column.
    return /^(?:constraint|check|primary|unique|foreign|exclude)$/i.test(name) ? `_${name}` : name;
  });

/** Whether SQL gives an analytics table another column, however the statement is spelled. */
function addsAnalyticsColumn(sql: string): boolean {
  const statements = plain(sql)
    .toLowerCase()
    .matchAll(
      /\balter\s+table\s+(?:if\s+exists\s+)?(?:only\b\s*\(?\s*)?(?:private\s*\.\s*)?analytics_(?:events|subjects|gyms)\b([^;]*)/g,
    );
  return [...statements].some(([, actions]) =>
    /\badd\b(?!\s+(?:constraint|check|primary|unique|foreign|exclude)\b)/.test(actions ?? ''),
  );
}

test('the column guard reads every spelling of an added column, and lets a constraint pass', () => {
  for (const sql of [
    'alter table private.analytics_events add column weight numeric;',
    'alter table only private.analytics_events add column weight numeric;',
    'ALTER TABLE IF EXISTS ONLY private.analytics_events ADD COLUMN weight numeric;',
    'alter table only (private.analytics_events) add column weight numeric;',
    'alter table private.analytics_events * add column weight numeric;',
    'alter table "private"."analytics_subjects" add column "name" text;',
    'alter table analytics_gyms add name text;',
    'alter table /* why */ private.analytics_events\n  -- why\n  add weight numeric;',
    'alter table private.analytics_events add constraint c check (true), add column note text;',
    "do $$ begin execute 'alter table private.analytics_events add column note text'; end $$;",
    // What only looks like a comment or the end of a statement, inside a string or a name.
    "select '/*'; alter table private.analytics_events add column a int; select '*/';",
    "select '--'; alter table private.analytics_events add column a int;",
    "alter table private.analytics_events add constraint c check (event <> ';'), add column b int;",
    'alter table private.analytics_events add "check" text;',
  ])
    assert.equal(addsAnalyticsColumn(sql), true, sql);
  for (const sql of [
    'alter table private.analytics_events add constraint c check (true);',
    'alter table private.analytics_events enable row level security;',
    'alter table private.analytics_catalog add column note text;',
    'alter table public.profiles add column weight numeric;',
    '-- alter table private.analytics_events add column weight numeric;',
  ])
    assert.equal(addsAnalyticsColumn(sql), false, sql);
});

test('no later migration gives an analytics table another column', () => {
  const directory = new URL('supabase/migrations/', root);
  for (const file of readdirSync(directory).filter(
    (name) => name > '20270107090000_pl10_analytics.sql',
  ))
    assert.equal(
      addsAnalyticsColumn(readFileSync(new URL(file, directory), 'utf8')),
      false,
      `${file}: a new column on an analytics table is a privacy change (docs/operations/EVENTS.md)`,
    );
});
