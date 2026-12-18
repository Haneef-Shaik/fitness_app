import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { findSummaries, markdown } from './ci/step-summary.mjs';

const summary = (exit, failed = []) => ({
  startedAt: '2026-12-12T20:30:00.000Z',
  device: { kind: 'emulator', model: 'sdk_gphone64_x86_64', android: '14' },
  build: { commit: 'abc1234def', variant: 'release', applicationId: 'com.fitlog.app.journeys' },
  network: { name: 'reference', downKbps: 1024, upKbps: 256, rttMs: 300 },
  exitCode: exit,
  journeys: [
    { id: 'AC01', title: 'AC01 t', passed: !failed.includes('AC01'), ms: 61000 },
    { id: 'AC14', title: 'AC14 | t', passed: !failed.includes('AC14'), ms: 90000 },
  ],
});

test('the run summary names the date, device, build and each journey result', () => {
  const text = markdown([{ path: '2026-12-12/203000Z-emulator', summary: summary(1, ['AC14']) }]);
  assert.match(text, /^## Journeys/m);
  assert.match(text, /2026-12-12\/203000Z-emulator/);
  assert.match(text, /release build abc1234 \(com\.fitlog\.app\.journeys\)/);
  assert.match(text, /\| AC01 \| pass \|/);
  assert.match(text, /\| AC14 \| \*\*FAIL\*\* \|/);
  assert.match(text, /AC14 \\\| t/, 'a pipe in a title cannot break the table');
});

test('no summary at all is reported as a failure, never as an empty pass', () => {
  assert.match(markdown([]), /No journey results were written/);
});

test('summaries are found under the dated folders', () => {
  const root = mkdtempSync(join(tmpdir(), 'qa11-summary-'));
  try {
    mkdirSync(join(root, '2026-12-12/203000Z-emulator'), { recursive: true });
    writeFileSync(
      join(root, '2026-12-12/203000Z-emulator/summary.json'),
      JSON.stringify(summary(0)),
    );
    const found = findSummaries(root);
    assert.equal(found.length, 1);
    assert.equal(found[0].path, '2026-12-12/203000Z-emulator');
    assert.deepEqual(findSummaries(join(root, 'missing')), []);
    const single = findSummaries(join(root, '2026-12-12/203000Z-emulator'));
    assert.equal(
      single[0].path,
      '203000Z-emulator',
      'one run folder given directly keeps its name',
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
