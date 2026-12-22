import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  G22_API_URL,
  G22_OWN_SUITES,
  G22_PROJECT_ID,
  G22_SUITES,
  g22Config,
  verify,
} from './replay-g22.mjs';
import { G20_SUITES } from './replay-g20.mjs';
import { REPO_ROOT } from './local-stack.mjs';
import {
  assertEveryMutationExpects,
  assertExpectsExistInSuites,
  FINGERPRINT,
  MUTATIONS,
  SUITES,
} from './mutate-g22.mjs';

// No test here reaches Docker, Supabase or a database: it checks the replay's config rewrite, its suite list and the mutation list.
const shared = readFileSync(`${REPO_ROOT}/supabase/config.toml`, 'utf8');
const tempDir = () => join(mkdtempSync(join(tmpdir(), 'g22-test-')), 'replay');

test('the replay config has its own project id, the 655xx ports and no shared-stack port', () => {
  const text = g22Config(shared);
  assert.equal(G22_PROJECT_ID, 'fitlog_g22_replay');
  assert.match(text, new RegExp(`^project_id = "${G22_PROJECT_ID}"$`, 'm'));
  assert.equal(/^\s*\w*port\s*=\s*553\d\d\b/m.test(text), false);
  assert.match(text, /^port = 65511$/m);
  assert.equal(new URL(G22_API_URL).port, '65511');
  for (const port of text.matchAll(/^\s*\w*port\s*=\s*(\d+)\s*$/gm))
    assert.ok(Number(port[1]) >= 65510 && Number(port[1]) <= 65519, `port ${port[1]} is in 6551x`);
});

test('the replay refuses a config that keeps a shared-stack port or uses another replay port', () => {
  assert.throws(() => g22Config(`${shared}\n[extra]\nport = 55399\n`), /shared-stack port/);
  for (const port of [56821, 59021, 61521, 64421, 64900, 65411])
    assert.throws(
      () => g22Config(`${shared}\n[extra]\nport = ${port}\n`),
      /another replay's port/,
      String(port),
    );
});

test('the suite list holds every suite of the G20.api replay and the four G22.api suites, bound to this replay', () => {
  assert.deepEqual(
    G22_SUITES.map(([script]) => script),
    [...G20_SUITES.map(([script]) => script), ...G22_OWN_SUITES],
  );
  assert.equal(G22_OWN_SUITES.length, 4);
  assert.deepEqual([...G22_OWN_SUITES].sort(), Object.values(SUITES).sort());
  for (const [, ...rest] of G22_SUITES) assert.deepEqual(rest, [G22_API_URL]);
});

test('verify runs every suite, the lint and the contract check, reports failures and stops the replay', () => {
  const calls = [];
  const run = (command, args) => {
    calls.push(args[2]);
    return { status: 0, stdout: '', stderr: '' };
  };
  const ran = [];
  const failed = verify(tempDir(), {
    run,
    suite: (script) => {
      ran.push(script);
      return script.endsWith('verify-gym-streaks.mjs') ? 1 : 0;
    },
    contracts: () => ({ problems: [], line: 'contracts ok' }),
    lint: () => 0,
  });
  assert.deepEqual(failed, ['scripts/backend/verify-gym-streaks.mjs']);
  assert.equal(ran.length, G22_SUITES.length);
  assert.deepEqual(calls, ['start', 'stop']);
  const bad = verify(tempDir(), {
    run,
    suite: () => 0,
    contracts: () => ({ problems: ['drift'], line: '' }),
    lint: () => 1,
  });
  assert.deepEqual(bad, ['backend:lint', 'verify-contracts']);
});

test('the replay stops even when a suite throws', () => {
  const calls = [];
  assert.throws(
    () =>
      verify(tempDir(), {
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

test('every guard mutation names a real suite, the function it breaks, and the check that must fail', () => {
  assert.ok(MUTATIONS.length >= 100);
  assertEveryMutationExpects();
  assertExpectsExistInSuites();
  for (const m of MUTATIONS) {
    assert.ok(m.why && m.name, m.name);
    if (m.kind === 'function') assert.ok(m.signature && m.from !== m.to, m.name);
    else assert.ok(m.apply && m.restore, m.name);
  }
  for (const suite of Object.keys(SUITES))
    assert.ok(
      MUTATIONS.some((m) => m.suite === suite),
      suite,
    );
});

test('a mutation with a missing or unknown expected check is refused', () => {
  const ok = { name: 'a', suite: 'streaks', expect: 'the streak is private' };
  assert.doesNotThrow(() => assertEveryMutationExpects([ok]));
  assert.throws(() => assertEveryMutationExpects([{ ...ok, expect: '' }]), /expect/);
  assert.throws(() => assertEveryMutationExpects([ok, ok]), /duplicate/);
  assert.throws(() => assertEveryMutationExpects([{ ...ok, suite: 'nope' }]), /unknown suite/);
  assert.throws(
    () => assertExpectsExistInSuites([{ ...ok, expect: 'a check that is in no suite' }]),
    /no check title/,
  );
});

test('every function mutation breaks text that really is in the G22 migrations', () => {
  const source = [
    '20261226090000_g22_challenge_state.sql',
    '20261226090100_g22_challenge_commands.sql',
  ]
    .map((file) => readFileSync(`${REPO_ROOT}/supabase/migrations/${file}`, 'utf8'))
    .join('\n');
  for (const m of MUTATIONS.filter((x) => x.kind === 'function'))
    assert.ok(source.includes(m.from), `${m.name}: the text to break is not in the migrations`);
});

test('the restore fingerprint covers functions, triggers, constraints, grants, the registry and every new table', () => {
  for (const part of [
    'pg_get_functiondef',
    'pg_get_triggerdef',
    'pg_get_constraintdef',
    'relacl',
    'proacl',
    'attname',
    'personal_entities',
    'gym_members_challenge_changes',
    'gym_challenges',
    'gym_referrals',
    'gym_member_commands',
  ])
    assert.ok(FINGERPRINT.includes(part), part);
});
