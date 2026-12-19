import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { holdAt, serviceCall } from './account-worker-cli.mjs';

test('the worker talks to a loopback replay only: a remote host, a look-alike host and the shared stack are refused', () => {
  for (const url of [
    'https://example.com',
    'http://example.com:63221',
    'http://127.0.0.1.evil.com:1',
    'http://user@127.0.0.1:63221',
    '',
  ]) {
    assert.throws(() => serviceCall(url, 'k'), /loopback/, url);
  }
  for (const url of ['http://127.0.0.1:55321', 'http://127.0.0.1:55300'])
    assert.throws(() => serviceCall(url, 'k'), /shared stack/, url);
  assert.equal(typeof serviceCall('http://127.0.0.1:63221', 'k'), 'function');
});

test('holdAt does nothing without a step or at another step, and writes its marker whole, once, at the named step', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fitlog-hold-'));
  const marker = join(dir, 'm');
  let parked = 0;
  const park = async () => {
    parked += 1;
  };
  await holdAt(undefined, marker, park)({ job: { id: 'j' }, step: 'erase:objects' });
  await holdAt('erase:objects', marker, park)({ job: { id: 'j' }, step: 'erase:auth' });
  assert.deepEqual([existsSync(marker), parked], [false, 0]);
  const hold = holdAt('erase:objects', marker, park);
  await hold({ job: { id: 'j1' }, step: 'erase:objects' });
  const written = JSON.parse(readFileSync(marker, 'utf8'));
  assert.deepEqual([written.step, written.jobId, parked], ['erase:objects', 'j1', 1]);
  assert.equal(existsSync(`${marker}.tmp`), false);
  await hold({ job: { id: 'j2' }, step: 'erase:objects' });
  assert.equal(parked, 1, 'it holds the first time only');
});
