import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  G20_API_URL,
  G20_PROJECT_ID,
  G20_SUITES,
  G20_TEST_NUMBERS,
  g20Config,
  verify,
} from './replay-g20.mjs';
import { REPO_ROOT } from './local-stack.mjs';

// No test here reaches Docker, Supabase or a database: it checks the replay's config rewrite, its suite list and the mutation list.
const shared = readFileSync(`${REPO_ROOT}/supabase/config.toml`, 'utf8');

test('the replay config has its own project id, the 649xx ports and no shared-stack port', () => {
  const text = g20Config(shared);
  assert.equal(G20_PROJECT_ID, 'fitlog_g20_replay');
  assert.match(text, new RegExp(`^project_id = "${G20_PROJECT_ID}"$`, 'm'));
  assert.equal(/^\s*\w*port\s*=\s*553\d\d\b/m.test(text), false);
  assert.match(text, /^port = 64941$/m);
  assert.equal(new URL(G20_API_URL).port, '64941');
  for (const port of text.matchAll(/^\s*\w*port\s*=\s*(\d+)\s*$/gm))
    assert.ok(Number(port[1]) >= 64940 && Number(port[1]) <= 64949, `port ${port[1]} is in 6494x`);
});

test('the replay refuses a config that keeps a shared-stack port or uses another replay port', () => {
  assert.throws(() => g20Config(`${shared}\n[extra]\nport = 55399\n`), /shared-stack port/);
  for (const port of [56821, 57021, 59021, 60021, 61021, 61521, 64400, 64420, 64430, 64441, 64541, 64841, 64900, 64950])
    assert.throws(
      () => g20Config(`${shared}\n[extra]\nport = ${port}\n`),
      /another replay's port/,
      String(port),
    );
});

test('the extra test numbers are valid register phones with the fixed code, and exist only in the replay copy', () => {
  const text = g20Config(shared);
  const code = /^\d{12}\s*=\s*"(\d{6})"\s*$/m.exec(
    shared.slice(shared.search(/^\[auth\.sms\.test_otp\]$/m)),
  )[1];
  assert.equal(G20_TEST_NUMBERS.length, 6);
  for (const number of G20_TEST_NUMBERS) {
    assert.match(`+${number}`, /^\+91[6-9][0-9]{9}$/);
    assert.match(text, new RegExp(`^${number} = "${code}"$`, 'm'));
    assert.equal(shared.includes(number), false, 'the committed config does not list it');
  }
  assert.throws(
    () => g20Config(shared.replace(/^\[auth\.sms\.test_otp\]$/m, '[auth.sms.other]')),
    /no fixed test code/,
  );
});

test('the suite list holds every suite of the G19.api replay and the three G20.api suites, bound to this replay', () => {
  const scripts = G20_SUITES.map(([script]) => script);
  for (const name of [
    'verify-gym',
    'verify-gym-tenancy',
    'verify-gym-roles',
    'verify-gym-lifecycle',
    'verify-gym-owner',
    'verify-gym-link',
    'verify-gym-messages',
    'verify-gym-visits',
    'verify-gym-visit-history',
    'verify-gym-visit-eligibility',
    'verify-gym-renewals',
    'verify-gym-retention',
    'verify-gym-retention-privacy',
  ])
    assert.ok(scripts.includes(`scripts/backend/${name}.mjs`), name);
  assert.equal(scripts.includes('scripts/backend/perf-register.mjs'), false);
  for (const [, ...rest] of G20_SUITES) assert.deepEqual(rest, [G20_API_URL]);
});

test('verify builds the replay, runs every suite, reports failures, and always stops it', () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'g20-test-')), 'replay');
  const calls = [];
  const failed = verify(dir, {
    run: (command, args) => {
      calls.push(args[2]);
      return { status: 0, stdout: '', stderr: '' };
    },
    suite: (script) => (script.endsWith('verify-gym-visits.mjs') ? 1 : 0),
    contracts: () => ({ problems: [], line: 'contracts ok' }),
    lint: () => 0,
  });
  assert.deepEqual(failed, ['scripts/backend/verify-gym-visits.mjs']);
  assert.deepEqual(calls, ['start', 'stop']);
  const bad = verify(join(mkdtempSync(join(tmpdir(), 'g20-test-')), 'replay'), {
    run: () => ({ status: 0, stdout: '', stderr: '' }),
    suite: () => 0,
    contracts: () => ({ problems: ['drift'], line: '' }),
    lint: () => 1,
  });
  assert.deepEqual(bad, ['backend:lint', 'verify-contracts']);
});

test('the replay stops even when a suite throws', () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'g20-test-')), 'replay');
  const calls = [];
  assert.throws(
    () =>
      verify(dir, {
        run: (command, args) => {
          calls.push(args[2]);
          return { status: 0, stdout: '', stderr: '' };
        },
        suite: () => {
          throw new Error('suite crashed');
        },
        contracts: () => ({ problems: [], line: '' }),
        lint: () => 0,
      }),
    /suite crashed/,
  );
  assert.deepEqual(calls, ['start', 'stop']);
});
