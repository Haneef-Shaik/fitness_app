import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { REPO_ROOT } from './local-stack.mjs';
import { chainPlan, NEEDS_SERVICES, refuseUnlessReplay, runChain } from './replay-g13-chain.mjs';

// G13.test: the `pnpm backend:test` chain, bound to the disposable replay. Pure: nothing here starts anything.
const URL = 'http://127.0.0.1:60721';
const DIR = '/tmp/replay';
const chain = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')).scripts[
  'backend:test'
];

test('every verify and lint step of the real chain is bound to the replay, or named as needing services the replay does not start', () => {
  const plan = chainPlan(chain, DIR, URL);
  assert.ok(plan.length > 30, 'the plan follows the whole chain');
  for (const step of plan) {
    if (step.kind === 'skip') {
      assert.ok(
        NEEDS_SERVICES.includes(`${step.name}.mjs`) || step.name === 'verify',
        `${step.name} is a named exception`,
      );
      assert.match(step.reason, /Storage|Edge|55321/);
      continue;
    }
    if (step.kind === 'inline') {
      assert.deepEqual(step.target, { projectDir: DIR, expectedApiUrl: URL });
      continue;
    }
    const needsTarget =
      /verify|backend-ci/.test(step.argv.join(' ')) && !step.argv.includes('--test');
    if (needsTarget)
      assert.deepEqual(step.argv.slice(-2), [DIR, URL], `${step.name} carries the replay target`);
  }
});

test('no step can reach the shared stack: nothing is planned without the replay target where it needs one', () => {
  for (const step of chainPlan(chain, DIR, URL))
    if (step.kind === 'run' && /verify-/.test(step.name))
      assert.ok(step.argv.includes(URL), step.name);
});

test('the plan keeps the chain order, expands the unit-test glob, and routes the three fixture checks inline', () => {
  const plan = chainPlan(chain, DIR, URL);
  const names = plan.map((step) => step.name);
  assert.equal(names[0], 'node --test scripts/backend/*.test.mjs');
  assert.ok(
    plan[0].argv.length > 5 && plan[0].argv.every((a) => a === '--test' || a.endsWith('.test.mjs')),
  );
  assert.ok(names.indexOf('check-sql-sources') < names.indexOf('backend-ci lint'));
  const inline = plan.filter((step) => step.kind === 'inline').map((step) => step.name);
  assert.deepEqual(inline.sort(), ['verify-body-fixtures', 'verify-contracts', 'verify-fixtures']);
  assert.deepEqual(plan.find((s) => s.name === 'backend-ci lint').argv.slice(-3), [
    'lint',
    DIR,
    URL,
  ]);
});

test('a step that is not a node command is refused, so the plan cannot silently run something else', () => {
  assert.throws(() => chainPlan('node a.mjs && rm -rf x', DIR, URL), /not a node command/);
});

test('runChain runs every step, keeps going after a failure and returns the failed names', async () => {
  const plan = [
    { kind: 'run', name: 'a', argv: ['a'] },
    { kind: 'run', name: 'b', argv: ['b'] },
    { kind: 'skip', name: 'verify-photos', reason: 'needs Storage' },
    { kind: 'inline', name: 'verify-contracts', module: 'x', fn: 'y', target: {} },
  ];
  const seen = [];
  const result = await runChain(plan, {
    exec: (argv) => (seen.push(argv[0]), argv[0] === 'b' ? 1 : 0),
    inline: () => ({ problems: ['broken'] }),
    out: () => {},
  });
  assert.deepEqual(seen, ['a', 'b']);
  assert.deepEqual(result.failed, ['b', 'verify-contracts']);
  assert.deepEqual(result.skipped, ['verify-photos']);
  assert.equal(result.passed, 1);
});

// verify.mjs used to read `supabase status` itself; QA-12 gave it a target, so the planner binds it. A suite that is
// still fixed to the shared stack is skipped: see the synthetic suites in 'chainPlan refuses to bind' below.
test('the first verify suite is bound to the replay, not left on the shared stack', () => {
  const plan = chainPlan(chain, DIR, URL);
  const verify = plan.find((step) => step.name === 'verify');
  assert.equal(verify.kind, 'run');
  assert.deepEqual(verify.argv, ['scripts/backend/verify.mjs', DIR, URL]);
});

test('every planned suite reads its target from its arguments and none names the shared stack', () => {
  for (const step of chainPlan(chain, DIR, URL)) {
    if (step.kind !== 'run' || !/^verify/.test(step.name)) continue;
    const source = readFileSync(join(REPO_ROOT, step.argv[0]), 'utf8');
    assert.doesNotMatch(source, /55321/, `${step.name} names the shared stack`);
    assert.match(
      source,
      /process\.argv|gymTarget|localDatabase|resolveTarget/,
      `${step.name} reads a target`,
    );
  }
});

test('chainPlan refuses to bind a suite that cannot take a target, whatever its name', () => {
  const root = mkdtempSync(join(tmpdir(), 'g13-chain-'));
  try {
    mkdirSync(join(root, 'scripts/backend'), { recursive: true });
    writeFileSync(
      join(root, 'scripts/backend/verify-x.mjs'),
      "const t = process.argv; assert.equal(url, 'http://127.0.0.1:55321')",
    );
    writeFileSync(join(root, 'scripts/backend/verify-y.mjs'), 'console.log(1)');
    writeFileSync(join(root, 'scripts/backend/verify-z.mjs'), 'const t = process.argv.slice(2)');
    const plan = chainPlan(
      'node scripts/backend/verify-x.mjs && node scripts/backend/verify-y.mjs && node scripts/backend/verify-z.mjs',
      DIR,
      URL,
      { root },
    );
    assert.deepEqual(
      plan.map((step) => step.kind),
      ['skip', 'skip', 'run'],
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('refuseUnlessReplay accepts only the G13 replay directory', () => {
  const root = mkdtempSync(join(tmpdir(), 'g13-dir-'));
  const write = (text) => {
    mkdirSync(join(root, 'supabase'), { recursive: true });
    writeFileSync(join(root, 'supabase/config.toml'), text);
  };
  try {
    write('project_id = "fitlog_rebuild_20261017"\n[api]\nport = 55321\n');
    assert.throws(() => refuseUnlessReplay(root), /not the G13/);
    write('project_id = "fitlog_g13_replay"\n[api]\nport = 60721\n[db]\nport = 55322\n');
    assert.throws(() => refuseUnlessReplay(root), /not the G13/);
    write('project_id = "fitlog_g13_replay"\n[api]\nport = 60721\n');
    assert.doesNotThrow(() => refuseUnlessReplay(root));
    assert.throws(() => refuseUnlessReplay(join(root, 'nowhere')), /not the G13/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a step that throws is counted as failed and the chain goes on', async () => {
  const plan = [
    { kind: 'inline', name: 'verify-contracts', module: 'x', fn: 'y', target: {} },
    { kind: 'run', name: 'after', argv: ['after'] },
  ];
  const result = await runChain(plan, {
    exec: () => 0,
    inline: () => {
      throw new Error('replay is down');
    },
    out: () => {},
  });
  assert.deepEqual(result.failed, ['verify-contracts']);
  assert.equal(result.passed, 1);
});
