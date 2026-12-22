import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  G21_API_URL,
  G21_PROJECT_ID,
  G21_SUITES,
  G21_TEST_NUMBERS,
  g21Config,
  verify,
} from './replay-g21.mjs';
import { assertEveryMutationExpects, MUTATIONS } from './mutate-g21.mjs';
import { REPO_ROOT } from './local-stack.mjs';

// No test here reaches Docker, Supabase or a database: it checks the replay's config rewrite, its suite list and the mutation list.
const shared = readFileSync(`${REPO_ROOT}/supabase/config.toml`, 'utf8');

test('the replay config has its own project id, the 650xx ports and no shared-stack port', () => {
  const text = g21Config(shared);
  assert.equal(G21_PROJECT_ID, 'fitlog_g21_replay');
  assert.match(text, new RegExp(`^project_id = "${G21_PROJECT_ID}"$`, 'm'));
  assert.equal(/^\s*\w*port\s*=\s*553\d\d\b/m.test(text), false);
  assert.match(text, /^port = 65041$/m);
  assert.equal(new URL(G21_API_URL).port, '65041');
  for (const port of text.matchAll(/^\s*\w*port\s*=\s*(\d+)\s*$/gm))
    assert.ok(Number(port[1]) >= 65040 && Number(port[1]) <= 65049, `port ${port[1]} is in 6504x`);
});

test('the replay refuses a config that keeps a shared-stack port or uses another replay port', () => {
  assert.throws(() => g21Config(`${shared}\n[extra]\nport = 55399\n`), /shared-stack port/);
  for (const port of [56821, 57021, 59021, 60021, 61021, 61521, 64400, 64420, 64430, 64441, 64921])
    assert.throws(
      () => g21Config(`${shared}\n[extra]\nport = ${port}\n`),
      /another replay's port/,
      String(port),
    );
});

test('the extra test numbers are valid register phones with the fixed code, and exist only in the replay copy', () => {
  const text = g21Config(shared);
  const code = /^\d{12}\s*=\s*"(\d{6})"\s*$/m.exec(
    shared.slice(shared.search(/^\[auth\.sms\.test_otp\]$/m)),
  )[1];
  assert.equal(G21_TEST_NUMBERS.length, 6);
  for (const number of G21_TEST_NUMBERS) {
    assert.match(`+${number}`, /^\+91[6-9][0-9]{9}$/);
    assert.match(text, new RegExp(`^${number} = "${code}"$`, 'm'));
    assert.equal(shared.includes(number), false, 'the committed config does not list it');
  }
  assert.throws(
    () => g21Config(shared.replace(/^\[auth\.sms\.test_otp\]$/m, '[auth.sms.other]')),
    /no fixed test code/,
  );
});

test('the suite list holds every suite that sends a gym command and the G21.api suites, bound to this replay', () => {
  const scripts = G21_SUITES.map(([script]) => script);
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
    'verify-plans',
    'verify-account',
    'verify-erasure',
    'verify-gym-offers',
    'verify-gym-offer-privacy',
  ])
    assert.ok(scripts.includes(`scripts/backend/${name}.mjs`), name);
  assert.equal(scripts.includes('scripts/backend/perf-register.mjs'), false);
  for (const [, ...rest] of G21_SUITES) assert.deepEqual(rest, [G21_API_URL]);
});

test('every guard mutation names a real suite, the function it breaks, and the check that must fail', () => {
  assert.ok(MUTATIONS.length >= 55);
  assert.equal(new Set(MUTATIONS.map((m) => m.name)).size, MUTATIONS.length);
  assertEveryMutationExpects();
  for (const m of MUTATIONS) {
    assert.ok(['offers', 'privacy'].includes(m.suite) && m.why && m.name, m.name);
    assert.ok(m.expect.length >= 8, `${m.name} names its failing check`);
    if (m.kind === 'function') assert.ok(m.signature && m.from !== m.to, m.name);
    else assert.ok(m.apply && m.restore, m.name);
  }
  for (const guard of [
    'accept-copies-latest-version',
    'accept-repeat-not-idempotent',
    'accept-unlocked',
    'accept-not-bound-to-recipient',
    'withdraw-accepted-allowed',
    'unlink-sweep-dropped',
    'offboard-sweep-dropped',
    'copy-primary-key-dropped',
    'template-uses-custom-exercises',
    'front-desk-may-offer',
    'health-scope-tripwire-removed',
    'staff-offers-show-copy-id',
    'member-detail-shows-staff-note',
    'offers-table-granted',
    'staff-peek-policy-on-programmes',
    'trainer-role-allowed',
    'registry-row-removed',
  ])
    assert.ok(
      MUTATIONS.some((m) => m.name === guard),
      guard,
    );
});

test('every function mutation breaks text that really is in the G21 migrations', () => {
  const source = ['20261225090000_g21_offer_tables.sql', '20261225090100_g21_offer_routes.sql']
    .map((file) => readFileSync(`${REPO_ROOT}/supabase/migrations/${file}`, 'utf8'))
    .join('\n');
  for (const m of MUTATIONS.filter((x) => x.kind === 'function'))
    assert.ok(source.includes(m.from), `${m.name}: the text to break is not in the migrations`);
});

test('a mutation that does not name the check that must fail is refused, so no stray failure can pass for a guard', () => {
  const ok = { name: 'a', suite: 'offers', expect: 'the offer state machine' };
  assert.doesNotThrow(() => assertEveryMutationExpects([ok]));
  assert.throws(() => assertEveryMutationExpects([{ ...ok, expect: undefined }]), /expect/);
  assert.throws(() => assertEveryMutationExpects([{ ...ok, expect: '' }]), /expect/);
  assert.throws(() => assertEveryMutationExpects([{ ...ok, expect: 'x' }]), /expect/);
  assert.throws(() => assertEveryMutationExpects([ok, ok]), /duplicate/);
  assert.throws(() => assertEveryMutationExpects([{ ...ok, suite: 'nope' }]), /unknown suite/);
});

test('verify builds the replay, runs every suite, reports failures, and always stops it', () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'g21-test-')), 'replay');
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
  const bad = verify(join(mkdtempSync(join(tmpdir(), 'g21-test-')), 'replay'), {
    run: () => ({ status: 0, stdout: '', stderr: '' }),
    suite: () => 0,
    contracts: () => ({ problems: ['drift'], line: '' }),
    lint: () => 1,
  });
  assert.deepEqual(bad, ['backend:lint', 'verify-contracts']);
});

test('the replay stops even when a suite throws', () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'g21-test-')), 'replay');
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
