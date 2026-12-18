import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { REPO_ROOT } from './local-stack.mjs';
import { chainPlan, NEEDS_SERVICES, runChain } from './replay-g13-chain.mjs';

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
      assert.ok(NEEDS_SERVICES.includes(`${step.name}.mjs`), `${step.name} is a named exception`);
      assert.match(step.reason, /Storage|Edge/);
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
