import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { REPO_ROOT, projectId } from '../backend/local-stack.mjs';
import { loadCatalogue } from './catalogue.mjs';
import {
  EXCLUDED_SERVICES, REPLAY_API_URL, REPLAY_PORTS, REPLAY_PROJECT_ID, committedDoubleSeed, replayConfig, runReplay,
} from './seed-check-replay.mjs';
import { SHARED_PROJECT_ID } from './verify-seed.mjs';

// No test here starts Docker or Supabase: the replay harness takes an injected runner, verifier and double-seed step.
const sharedConfig = readFileSync(join(REPO_ROOT, 'supabase/config.toml'), 'utf8');
const livePorts = (config) => config.split('\n').filter((line) => !/^\s*#/.test(line))
  .map((line) => /^\s*[a-z_]*port\s*=\s*(\d+)/.exec(line)?.[1]).filter(Boolean).map(Number);

test('the replay config renames the project and moves every port into 56521-56529, away from the shared stack', () => {
  const config = replayConfig(sharedConfig);
  assert.equal(projectId(config), REPLAY_PROJECT_ID);
  assert.notEqual(REPLAY_PROJECT_ID, SHARED_PROJECT_ID);
  const ports = livePorts(config);
  assert.equal(ports.length, livePorts(sharedConfig).length, 'every port line is kept');
  for (const port of ports) assert.ok(port >= 56521 && port <= 56529, `port ${port} is in the replay range`);
  assert.equal(new Set(ports).size, ports.length, 'no two services share a port');
  assert.doesNotMatch(config.split('\n').filter((line) => !/^\s*#/.test(line)).join('\n'), /\b5532\d\b/, 'no shared-stack port is left');
  assert.equal(REPLAY_API_URL, `http://127.0.0.1:${REPLAY_PORTS.api}`);
  assert.match(config, new RegExp(`^port = ${REPLAY_PORTS.api}$`, 'm'));
});

test('a config with a port the replay does not know is refused, so no service can land on an unplanned port', () => {
  assert.throws(() => replayConfig(`${sharedConfig}\n[extra]\nport = 55399\n`), /port 55399 has no replay port/);
  assert.throws(() => replayConfig(sharedConfig.replace(/^project_id = .*$/m, '')), /project_id/);
});

function fakeRun({ leftovers = '', startStatus = 0 } = {}) {
  const calls = [];
  const run = (command, args, options = {}) => {
    calls.push({ command, args, options });
    if (command === 'docker' && args[0] === 'ps') return { status: 0, stdout: leftovers, stderr: '' };
    if (command === 'docker' && args[0] === 'volume') return { status: 0, stdout: '', stderr: '' };
    if (command === 'pnpm' && args.includes('start')) return { status: startStatus, stdout: '', stderr: startStatus === 0 ? '' : 'start failed' };
    if (command === 'pnpm' && args.includes('stop')) return { status: 0, stdout: '', stderr: '' };
    return assert.fail(`unexpected command ${command} ${args.join(' ')}`);
  };
  return { run, calls };
}
const supabaseCalls = (calls, verb) => calls.filter(({ command, args }) => command === 'pnpm' && args.includes(verb));

test('the replay starts a copied project with only the gateway, REST and database, runs both checks, then stops it and removes the copy', () => {
  const { run, calls } = fakeRun();
  let seen;
  const result = runReplay({
    run,
    verify: (target) => {
      seen = target;
      assert.ok(existsSync(join(target.projectDir, 'supabase/migrations')), 'the migrations are copied');
      assert.equal(projectId(readFileSync(join(target.projectDir, 'supabase/config.toml'), 'utf8')), REPLAY_PROJECT_ID);
      assert.equal(existsSync(join(target.projectDir, 'supabase/.temp')), false, 'no CLI link state is copied');
      return { problems: [], line: 'verify line' };
    },
    doubleSeed: () => ({ problems: [], line: 'double line' }),
  });
  assert.deepEqual(result.problems, []);
  assert.deepEqual(result.lines, ['verify line', 'double line']);
  assert.equal(seen.expectedApiUrl, REPLAY_API_URL);
  const [start] = supabaseCalls(calls, 'start');
  assert.deepEqual(start.args, ['exec', 'supabase', 'start', '--workdir', seen.projectDir, '-x', EXCLUDED_SERVICES.join(',')]);
  for (const kept of ['kong', 'postgrest']) assert.ok(!EXCLUDED_SERVICES.includes(kept), `${kept} runs, so status reports an API URL`);
  const stops = supabaseCalls(calls, 'stop');
  assert.equal(stops.length, 1);
  assert.deepEqual(stops[0].args, ['exec', 'supabase', 'stop', '--workdir', seen.projectDir, '--no-backup']);
  assert.ok(calls.every(({ args }) => !args.includes('--all')), 'never stops every project');
  assert.ok(calls.every(({ args }) => !args.some((arg) => typeof arg === 'string' && arg.includes(SHARED_PROJECT_ID))), 'never names the shared project');
  assert.equal(existsSync(seen.projectDir), false, 'the copied project is removed');
});

test('the replay stops and removes the project even when a check throws or fails', () => {
  for (const verify of [() => { throw new Error('boom'); }, () => ({ problems: ['seed did not stop'], line: '' })]) {
    const { run, calls } = fakeRun();
    let dir;
    const result = runReplay({ run, verify: (target) => { dir = target.projectDir; return verify(); }, doubleSeed: () => ({ problems: [], line: 'double line' }) });
    assert.ok(result.problems.length >= 1);
    assert.equal(supabaseCalls(calls, 'stop').length, 1);
    assert.equal(existsSync(dir), false);
  }
});

test('the replay refuses to start over a leftover replay project, and reports a failed start after cleaning up', () => {
  const stale = fakeRun({ leftovers: `supabase_db_${REPLAY_PROJECT_ID}\n` });
  const refused = runReplay({ run: stale.run, verify: () => assert.fail('must not verify'), doubleSeed: () => assert.fail('must not seed') });
  assert.match(refused.problems[0], /a fitlog_ct1_replay project already exists/);
  assert.equal(supabaseCalls(stale.calls, 'start').length, 0);
  assert.equal(supabaseCalls(stale.calls, 'stop').length, 0, 'someone else\'s project is not stopped');
  const failed = fakeRun({ startStatus: 1 });
  const result = runReplay({ run: failed.run, verify: () => assert.fail('must not verify'), doubleSeed: () => assert.fail('must not seed') });
  assert.match(result.problems[0], /supabase start failed \(exit 1\)/);
  assert.equal(supabaseCalls(failed.calls, 'stop').length, 1, 'a half-started project is stopped');
});

function fakeDb({ member = 'm1', catalogueAfter = ['c1', 'c1'], seedStatus = [0, 0], countAfter } = {}) {
  const inputs = [];
  let seeds = 0;
  const rows = loadCatalogue().exercises.length;
  const counts = countAfter ?? [rows, rows];
  return {
    inputs,
    container: 'supabase_db_fitlog_ct1_replay',
    apiUrl: REPLAY_API_URL,
    psql: (args, input) => {
      inputs.push(input);
      if (input.includes('do $ct1_seed$')) { seeds += 1; return { status: seedStatus[seeds - 1], stdout: '', stderr: seedStatus[seeds - 1] === 0 ? '' : 'ERROR:  boom' }; }
      if (input.includes('ct1-replay-member')) return { status: 0, stdout: '', stderr: '' };
      if (seeds === 0) return { status: 0, stdout: `0|empty|${member}\n`, stderr: '' };
      const memberNow = typeof member === 'function' ? member(seeds) : member;
      return { status: 0, stdout: `${counts[seeds - 1]}|${catalogueAfter[seeds - 1]}|${memberNow}\n`, stderr: '' };
    },
  };
}

test('the committed double seed runs the seed twice in separate sessions over committed member rows and compares digests', () => {
  const catalogue = loadCatalogue();
  const db = fakeDb();
  const result = committedDoubleSeed(db, catalogue);
  assert.deepEqual(result.problems, []);
  assert.match(result.line, new RegExp(`^committed double seed: ${catalogue.exercises.length} catalogue rows after each of two separate seed sessions; the second session changed no catalogue row; committed member rows unchanged`));
  const kinds = db.inputs.map((input) => (input.includes('do $ct1_seed$') ? 'seed' : input.includes('ct1-replay-member') ? 'member' : 'digest'));
  assert.deepEqual(kinds, ['member', 'digest', 'seed', 'digest', 'seed', 'digest']);
  for (const input of db.inputs) assert.doesNotMatch(input, /^\s*(?:begin|rollback)\s*;/im, 'these sessions commit, unlike the rolled-back check');
  const digest = db.inputs[1];
  assert.match(digest, /e\.id = any\(array\(select t\.x::uuid from jsonb_array_elements_text\(/, 'ANY over an array constructor, not over a one-row subquery of arrays (uuid = uuid[] failed on the replay)');
});

test('the committed double seed fails when member rows change, the second run changes the catalogue, a count is wrong or a seed run fails', () => {
  const catalogue = loadCatalogue();
  const n = catalogue.exercises.length;
  const cases = [
    [{ member: (seeds) => (seeds === 2 ? 'm2' : 'm1') }, /member rows changed/],
    [{ catalogueAfter: ['c1', 'c2'] }, /the second seed session changed catalogue rows/],
    [{ countAfter: [n - 1, n - 1] }, new RegExp(`${n - 1} of ${n} catalogue rows after the first seed session`)],
    [{ seedStatus: [0, 3] }, /the second seed session failed: psql exited 3/],
  ];
  for (const [options, pattern] of cases) {
    const result = committedDoubleSeed(fakeDb(options), catalogue);
    assert.ok(result.problems.some((problem) => pattern.test(problem)), `${pattern}: ${result.problems.join('; ')}`);
  }
});
