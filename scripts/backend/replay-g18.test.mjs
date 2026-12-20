import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  G18_API_URL,
  G18_PROJECT_ID,
  G18_SUITES,
  G18_TEST_NUMBERS,
  g18Config,
  verify,
} from './replay-g18.mjs';
import { MUTATIONS } from './mutate-g18.mjs';
import { REPO_ROOT } from './local-stack.mjs';

// No test here reaches Docker, Supabase or a database: it checks the replay's config rewrite, its suite list and the mutation list.
const shared = readFileSync(`${REPO_ROOT}/supabase/config.toml`, 'utf8');

test('the replay config has its own project id, the 644xx ports and no shared-stack port', () => {
  const text = g18Config(shared);
  assert.equal(G18_PROJECT_ID, 'fitlog_g18_replay');
  assert.match(text, new RegExp(`^project_id = "${G18_PROJECT_ID}"$`, 'm'));
  assert.equal(/^\s*\w*port\s*=\s*553\d\d\b/m.test(text), false);
  assert.match(text, /^port = 64421$/m);
  assert.equal(new URL(G18_API_URL).port, '64421');
  for (const port of text.matchAll(/^\s*\w*port\s*=\s*(\d+)\s*$/gm))
    assert.ok(Number(port[1]) >= 64420 && Number(port[1]) <= 64429, `port ${port[1]} is in 6442x`);
});

test('the replay refuses a config that keeps a shared-stack port or uses another replay port', () => {
  assert.throws(() => g18Config(`${shared}\n[extra]\nport = 55399\n`), /shared-stack port/);
  for (const port of [56821, 57021, 59021, 60021, 61021, 61521, 64400, 64430])
    assert.throws(
      () => g18Config(`${shared}\n[extra]\nport = ${port}\n`),
      /another replay's port/,
      String(port),
    );
});

test('the extra test numbers are valid register phones with the fixed code, and exist only in the replay copy', () => {
  const text = g18Config(shared);
  const code = /^\d{12}\s*=\s*"(\d{6})"\s*$/m.exec(
    shared.slice(shared.search(/^\[auth\.sms\.test_otp\]$/m)),
  )[1];
  assert.equal(G18_TEST_NUMBERS.length, 6);
  for (const number of G18_TEST_NUMBERS) {
    assert.match(`+${number}`, /^\+91[6-9][0-9]{9}$/);
    assert.match(text, new RegExp(`^${number} = "${code}"$`, 'm'));
    assert.equal(shared.includes(number), false, 'the committed config does not list it');
  }
  assert.throws(
    () => g18Config(shared.replace(/^\[auth\.sms\.test_otp\]$/m, '[auth.sms.other]')),
    /no fixed test code/,
  );
});

test('the suite list holds every suite that sends a gym command and both G18.api suites, bound to this replay', () => {
  const scripts = G18_SUITES.map(([script]) => script);
  for (const name of [
    'verify-gym',
    'verify-gym-tenancy',
    'verify-gym-roles',
    'verify-gym-lifecycle',
    'verify-gym-owner',
    'verify-gym-link',
    'verify-gym-messages',
  ])
    assert.ok(scripts.includes(`scripts/backend/${name}.mjs`), name);
  assert.equal(scripts.includes('scripts/backend/perf-register.mjs'), false);
  for (const [, ...rest] of G18_SUITES) assert.deepEqual(rest, [G18_API_URL]);
});

test('every guard mutation names a real suite and the function it breaks, and is unique', () => {
  assert.ok(MUTATIONS.length >= 60);
  assert.equal(new Set(MUTATIONS.map((m) => m.name)).size, MUTATIONS.length);
  for (const m of MUTATIONS) {
    assert.ok(['link', 'messages'].includes(m.suite) && m.why && m.name, m.name);
    if (m.kind === 'function') assert.ok(m.signature && m.from !== m.to, m.name);
    else assert.ok(m.apply && m.restore, m.name);
  }
  for (const guard of [
    'h1-register-read-member-branch-restored',
    'claim-not-adult-accepted',
    'guard-gym-number-rule-removed',
    'reconcile-found-resent',
  ])
    assert.ok(
      MUTATIONS.some((m) => m.name === guard),
      guard,
    );
});

test('verify builds the replay, runs every suite, reports failures, and always stops it', () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'g18-test-')), 'replay');
  const calls = [];
  const failed = verify(dir, {
    run: (command, args) => {
      calls.push(args[2]);
      return { status: 0, stdout: '', stderr: '' };
    },
    suite: (script) => (script.endsWith('verify-gym-messages.mjs') ? 1 : 0),
    contracts: () => ({ problems: [], line: 'contracts ok' }),
    lint: () => 0,
  });
  assert.deepEqual(failed, ['scripts/backend/verify-gym-messages.mjs']);
  assert.deepEqual(calls, ['start', 'stop']);
  const bad = verify(join(mkdtempSync(join(tmpdir(), 'g18-test-')), 'replay'), {
    run: () => ({ status: 0, stdout: '', stderr: '' }),
    suite: () => 0,
    contracts: () => ({ problems: ['drift'], line: '' }),
    lint: () => 1,
  });
  assert.deepEqual(bad, ['backend:lint', 'verify-contracts']);
});

test('the replay stops even when a suite throws', () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'g18-test-')), 'replay');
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
