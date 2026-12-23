import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { brief } from './identity-harness.mjs';
import { invokedDirectly } from './local-stack.mjs';
import {
  activeMember,
  adminRows,
  applyOk,
  applyRefused,
  operation,
  runPlanSuite,
} from './plans-harness.mjs';

// AP-10, server side (PRD 24, health and wearables): a weight that came from a health app is a body entry that keeps where
// it came from, is created at most once per member, source and external id (deleted ones included, so a delete is never
// undone by the next sync), and keeps that provenance through edits. Real rows written through apply_operation_v1. Every
// account is synthetic and removed afterwards.

export async function suite({ h, check, ids }) {
  let members = 0;
  const fresh = (label) => activeMember(h, `health-${label}-${members++}`, ids);
  const measuredAt = () => new Date(Date.now() - 3_600_000).toISOString();
  const payload = (member, over = {}) => ({
    measuredAt: measuredAt(),
    timezone: member.timezone,
    weightKg: 71.25,
    bodyFat: null,
    measurements: {},
    notes: '',
    ...over,
  });
  const imported = (externalId, over = {}) => ({
    source: 'health_connect',
    externalId,
    sourceApp: 'com.example.scale',
    ...over,
  });
  const save = (member, id, base, body) =>
    applyOk(h, member, operation(member, 'body.save', id, base, body));
  const rows = (member) =>
    adminRows(h, 'body_entries', `owner_id=eq.${member.id}&select=*&order=created_at`);

  await check('an imported weight keeps its source, external id and source app', async () => {
    const a = await fresh('keeps');
    const id = randomUUID();
    const out = await save(a, id, 0, payload(a, imported('ext-1')));
    assert.equal(out.revision, 1);
    const [row] = await rows(a);
    assert.equal(row.id, id);
    assert.equal(row.source, 'health_connect');
    assert.equal(row.external_id, 'ext-1');
    assert.equal(row.source_app, 'com.example.scale');
    assert.equal(Number(row.weight_kg), 71.25);
  });

  await check('a typed weight has no provenance, and many of them can exist', async () => {
    const a = await fresh('typed');
    await save(a, randomUUID(), 0, payload(a));
    await save(a, randomUUID(), 0, payload(a));
    const stored = await rows(a);
    assert.equal(stored.length, 2);
    for (const row of stored) {
      assert.equal(row.source, null);
      assert.equal(row.external_id, null);
      assert.equal(row.source_app, null);
    }
  });

  await check('the same external id is never imported twice, whatever the new values', async () => {
    const a = await fresh('twice');
    const first = randomUUID();
    await save(a, first, 0, payload(a, imported('ext-1')));
    const again = await save(a, randomUUID(), 0, payload(a, imported('ext-1', { weightKg: 99 })));
    assert.equal(again.id, first);
    assert.equal(again.duplicate, true);
    assert.equal(again.revision, 1);
    const stored = await rows(a);
    assert.equal(stored.length, 1);
    assert.equal(Number(stored[0].weight_kg), 71.25);
  });

  await check('a deleted import stays deleted: the next sync does not bring it back', async () => {
    const a = await fresh('deleted');
    const id = randomUUID();
    await save(a, id, 0, payload(a, imported('ext-1')));
    await applyOk(h, a, operation(a, 'body.delete', id, 1, {}));
    const again = await save(a, randomUUID(), 0, payload(a, imported('ext-1')));
    assert.equal(again.id, id);
    assert.equal(again.duplicate, true);
    const stored = await rows(a);
    assert.equal(stored.length, 1);
    assert.notEqual(stored[0].deleted_at, null);
  });

  await check('external ids are per source and per member', async () => {
    const a = await fresh('scope-a');
    const b = await fresh('scope-b');
    await save(a, randomUUID(), 0, payload(a, imported('ext-1')));
    await save(a, randomUUID(), 0, payload(a, imported('ext-1', { source: 'apple_health' })));
    await save(b, randomUUID(), 0, payload(b, imported('ext-1')));
    assert.equal((await rows(a)).length, 2);
    assert.equal((await rows(b)).length, 1);
  });

  await check('an edit keeps the provenance, and cannot change or add it', async () => {
    const a = await fresh('edit');
    const id = randomUUID();
    await save(a, id, 0, payload(a, imported('ext-1')));
    await save(a, id, 1, payload(a, { weightKg: 72 }));
    const [row] = await rows(a);
    assert.equal(Number(row.weight_kg), 72);
    assert.equal(row.source, 'health_connect');
    assert.equal(row.external_id, 'ext-1');
    for (const over of [imported('ext-2'), { source: 'apple_health' }, { externalId: 'ext-3' }])
      await applyRefused(
        h,
        a,
        operation(a, 'body.save', id, 2, payload(a, over)),
        '22023',
        `an edit with ${Object.keys(over).join(', ')}`,
      );
    const typed = randomUUID();
    await save(a, typed, 0, payload(a));
    await applyRefused(
      h,
      a,
      operation(a, 'body.save', typed, 1, payload(a, imported('ext-4'))),
      '22023',
      'adding provenance to a typed entry',
    );
  });

  await check('half a provenance, an unknown source and oversized values are refused', async () => {
    const a = await fresh('bad');
    const bad = [
      { externalId: 'ext-1' },
      { sourceApp: 'com.example.scale' },
      { source: 'health_connect' },
      imported('ext-1', { source: 'garmin' }),
      imported(''),
      imported('x'.repeat(201)),
      imported(7),
      imported('ext-1', { source: 7 }),
      imported('ext-1', { sourceApp: 'x'.repeat(201) }),
      imported('ext-1', { sourceApp: 7 }),
      imported('ext-1', { weightKg: null, bodyFat: 20 }),
    ];
    for (const over of bad)
      await applyRefused(
        h,
        a,
        operation(a, 'body.save', randomUUID(), 0, payload(a, over)),
        '22023',
        JSON.stringify(over).slice(0, 80),
      );
    assert.equal((await rows(a)).length, 0);
  });

  await check('the table itself refuses a second row for one external id', async () => {
    const a = await fresh('index');
    await save(a, randomUUID(), 0, payload(a, imported('ext-1')));
    const [row] = await rows(a);
    const copy = await h.call('/rest/v1/body_entries', {
      method: 'POST',
      admin: true,
      body: { ...row, id: randomUUID() },
    });
    assert.equal(copy.ok, false, 'a second row for one external id must be refused');
    assert.equal(copy.data?.code, '23505', brief(copy));
  });
}

export const main = (options) => runPlanSuite('health-weight', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
