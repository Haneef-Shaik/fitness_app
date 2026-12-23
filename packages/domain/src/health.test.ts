import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bodyEntrySchema, healthSourceSchema } from './models.ts';

// AP-10: where a weight came from. An entry typed in FitLog has none; one from a health app keeps its source, the health
// store's record id and the recording app, so it is never imported twice and never written back.

const entry = {
  id: '10000000-0000-4000-8000-000000000001',
  ownerId: '10000000-0000-4000-8000-000000000002',
  measuredAt: '2027-01-11T02:00:00.000Z',
  localDate: '2027-01-11',
  timezone: 'Asia/Kolkata',
  weightKg: 71.4,
  bodyFat: null,
  measurements: {},
  notes: '',
  deletedAt: null,
  revision: 1,
};

test('a row cached before AP-10 reads as typed in FitLog', () => {
  const parsed = bodyEntrySchema.parse(entry);
  assert.equal(parsed.source, null);
  assert.equal(parsed.externalId, null);
  assert.equal(parsed.sourceApp, null);
});

test('an imported entry keeps its source, external id and source app', () => {
  const parsed = bodyEntrySchema.parse({
    ...entry,
    source: 'health_connect',
    externalId: 'hc-1',
    sourceApp: 'com.example.scale',
  });
  assert.equal(parsed.source, 'health_connect');
  assert.equal(parsed.externalId, 'hc-1');
  assert.equal(parsed.sourceApp, 'com.example.scale');
  assert.deepEqual(healthSourceSchema.options, ['health_connect', 'apple_health']);
});

test('half a provenance, an unknown source and oversized ids are refused', () => {
  const bad = [
    { source: 'health_connect' },
    { externalId: 'hc-1' },
    { sourceApp: 'com.example.scale' },
    { source: 'garmin', externalId: 'g-1' },
    { source: 'health_connect', externalId: '' },
    { source: 'health_connect', externalId: 'x'.repeat(201) },
    { source: 'health_connect', externalId: 'hc-1', sourceApp: 'x'.repeat(201) },
  ];
  for (const over of bad)
    assert.equal(
      bodyEntrySchema.safeParse({ ...entry, ...over }).success,
      false,
      JSON.stringify(over).slice(0, 60),
    );
});
