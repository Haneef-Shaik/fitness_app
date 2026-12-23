import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import * as guard from './workflow-guard.mjs';
import { CONTROL_PORT, JOURNEY_PORTS, PROXY_PORT } from '../journeys/config.mjs';

// QA-11 box 2. The journeys workflow is the one optional, non-required workflow the guard admits (PL-1 lane S1).
// It may never stand in for, or block, a required check: no pull_request or push trigger, no job named like a
// required check, read-only permissions, pinned actions. Every mutant is an edited copy in memory.
const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const JOURNEYS = '.github/workflows/journeys.yml';
const readRepo = (path) => readFileSync(join(repoRoot, path), 'utf8');
const journeys = readRepo(JOURNEYS);
const required = Object.freeze({
  [guard.WORKFLOW]: readRepo(guard.WORKFLOW),
  [guard.GUARD_WORKFLOW]: readRepo(guard.GUARD_WORKFLOW),
  [guard.MOBILE_WORKFLOW]: readRepo(guard.MOBILE_WORKFLOW),
});
const listing = (...names) => names.map((name) => ({ name, type: 'file' }));
const THREE = listing('backend-ci.yml', 'ci-guard.yml', 'mobile-ci.yml');
const WITH_JOURNEYS = listing('backend-ci.yml', 'ci-guard.yml', 'journeys.yml', 'mobile-ci.yml');
const judge = (text) => guard.journeysWorkflowProblems(text).join('\n');
/** One exact replacement; a target that vanished fails here, not silently. */
function mutate(from, to, text = journeys) {
  assert.ok(text.includes(from), `the mutant's target ${JSON.stringify(from)} is in the workflow`);
  return text.replace(from, to);
}

test('the reviewed journeys workflow is admitted with the three required ones', () => {
  assert.equal(judge(journeys), '');
  const files = { ...required, [JOURNEYS]: journeys };
  assert.deepEqual(
    guard.ciWorkflowProblems((path) => files[path] ?? null, WITH_JOURNEYS),
    [],
  );
});

test('the whole-folder guard judges journeys.yml too, so a bad edit to it fails the required guard jobs', () => {
  const bad = mutate('on:\n  schedule:', 'on:\n  pull_request:\n  schedule:');
  const files = { ...required, [JOURNEYS]: bad };
  assert.match(
    guard.ciWorkflowProblems((path) => files[path] ?? null, WITH_JOURNEYS).join('\n'),
    /journeys\.yml on sets pull_request; only schedule, workflow_dispatch are allowed/,
  );
});

test('the journeys workflow is optional: with no file the three required ones still pass', () => {
  assert.deepEqual(guard.journeysWorkflowProblems(null), []);
  assert.deepEqual(
    guard.ciWorkflowProblems((path) => required[path] ?? null, THREE),
    [],
  );
});

test('a journeys.yml that is a folder or a link is refused, and journeys.yaml is still a stranger', () => {
  const files = { ...required, [JOURNEYS]: journeys };
  const read = (path) => files[path] ?? null;
  const asType = (type) =>
    WITH_JOURNEYS.map((entry) => (entry.name === 'journeys.yml' ? { ...entry, type } : entry));
  assert.match(
    guard.ciWorkflowProblems(read, asType('symbolic link')).join('\n'),
    /journeys\.yml is a symbolic link, not a regular file/,
  );
  assert.match(
    guard.ciWorkflowProblems(read, asType('directory')).join('\n'),
    /journeys\.yml is a directory, not a regular file/,
  );
  assert.match(
    guard.ciWorkflowProblems(read, [...THREE, { name: 'journeys.yaml', type: 'file' }]).join('\n'),
    /journeys\.yaml is not one of the three reviewed workflows/,
  );
  assert.match(
    guard
      .ciWorkflowProblems(read, [...WITH_JOURNEYS, { name: 'other.yml', type: 'file' }])
      .join('\n'),
    /other\.yml is not one of the three reviewed workflows/,
  );
});

test('the journeys job id is never a required check name, and the job takes no display name', () => {
  assert.match(guard.JOURNEYS_JOB, /^journeys$/);
  for (const id of Object.keys(guard.REQUIRED_CHECKS)) {
    assert.match(
      judge(mutate('  journeys:\n    runs-on', `  ${id}:\n    runs-on`)),
      new RegExp(`jobs sets ${id}; only journeys are allowed`),
      `a job id of ${id}`,
    );
  }
  assert.match(
    judge(mutate('  journeys:\n', '  journeys:\n    name: check\n')),
    /jobs\.journeys sets name; only runs-on, timeout-minutes, env, steps are allowed/,
  );
  assert.match(
    judge(
      `${journeys.trimEnd()}\n  check:\n    runs-on: ubuntu-latest\n    steps:\n      - run: true\n`,
    ),
    /jobs sets check; only journeys are allowed/,
  );
});

test('it may run only on a manual dispatch and one nightly schedule, never on a push or a pull request', () => {
  const ON = 'on:\n  schedule:';
  const cases = [
    ['a pull_request trigger', mutate(ON, 'on:\n  pull_request:\n  schedule:')],
    ['a push trigger', mutate(ON, 'on:\n  push:\n    branches: [main]\n  schedule:')],
    ['a pull_request_target trigger', mutate(ON, 'on:\n  pull_request_target:\n  schedule:')],
    ['a workflow_run trigger', mutate(ON, 'on:\n  workflow_run:\n  schedule:')],
    [
      'no schedule',
      mutate("  schedule:\n    - cron: '30 20 * * *' # 02:00 India time, every night\n", ''),
    ],
    ['no workflow_dispatch', mutate('  workflow_dispatch:\n', '')],
    [
      'a second schedule',
      mutate(
        "    - cron: '30 20 * * *' # 02:00 India time, every night\n",
        "    - cron: '30 20 * * *'\n    - cron: '0 * * * *'\n",
      ),
    ],
    ['a schedule that is not a cron', mutate("'30 20 * * *'", "'every night'")],
    ['a cron that is not the reviewed nightly one', mutate("'30 20 * * *'", "'* * * * *'")],
    ['a flow-style on', mutate(ON, 'on: [push]\nx:')],
  ];
  for (const [what, text] of cases) {
    const found = judge(text);
    assert.match(found, /journeys\.yml on[ .]/, `${what} is refused by the trigger rule`);
  }
});

test('it holds read-only permissions, its own concurrency group, a hosted runner and a time cap', () => {
  const cases = [
    [
      mutate('  contents: read\n', '  contents: write\n'),
      /permissions must be only contents: read/,
    ],
    [
      mutate('  contents: read\n', '  contents: read\n  actions: write\n'),
      /permissions must be only contents: read/,
    ],
    [
      mutate('  group: journeys-${{ github.ref }}', '  group: backend-${{ github.ref }}'),
      /concurrency must be exactly/,
    ],
    [
      mutate('runs-on: ubuntu-latest', 'runs-on: macos-latest'),
      /runs-on is "macos-latest", not ubuntu-latest/,
    ],
    [mutate('runs-on: ubuntu-latest', 'runs-on: self-hosted'), /self-hosted runner keeps state/],
    [
      mutate('timeout-minutes: 90', 'timeout-minutes: 360'),
      /timeout-minutes is "360"; it must be a whole number from 1 to 120/,
    ],
    [mutate('timeout-minutes: 90\n', ''), /must set timeout-minutes exactly once/],
  ];
  for (const [text, expected] of cases) assert.match(judge(text), expected);
});

test('no step may ignore a failure, reach a secret, rewrite the environment or use an unreviewed action', () => {
  const NOTE = '      - name: The journey runner';
  const unpinned = mutate(
    'actions/setup-java@d1374f8ac74474200d16ef8ecee22c7ae7a51880',
    'actions/setup-java@v4',
  );
  const moved = mutate(
    'actions/setup-java@d1374f8ac74474200d16ef8ecee22c7ae7a51880',
    'actions/setup-java@0000000000000000000000000000000000000000',
  );
  const added = mutate(
    NOTE,
    '      - uses: evil/action@0000000000000000000000000000000000000000\n' + NOTE,
  );
  const cases = [
    [
      mutate(NOTE, `      - run: pnpm journeys || true\n${NOTE}`),
      /it would ignore a failing command/,
    ],
    [
      mutate(NOTE, `      - run: true\n        continue-on-error: true\n${NOTE}`),
      /continue-on-error/,
    ],
    [mutate(NOTE, `      - run: echo "${'${{ secrets.TOKEN }}'}"\n${NOTE}`), /needs no secret/],
    [
      mutate(NOTE, `      - run: echo x >> "$GITHUB_ENV"\n${NOTE}`),
      /could rewrite the environment/,
    ],
    [
      mutate(NOTE, `      - run: echo "${'${{ github.head_ref }}'}"\n${NOTE}`),
      /puts an expression in run/,
    ],
    [
      mutate(NOTE, `      - run: echo pull_request_target\n${NOTE}`),
      /write access on code the change controls/,
    ],
    [
      mutate(NOTE, `      - run: echo continue-on-error\n${NOTE}`),
      /lets a failing step or job pass/,
    ],
    [
      mutate(NOTE, `      - run: true\n        needs: x\n${NOTE}`),
      /step \d+ sets needs; only name, id, uses/,
    ],
    [unpinned, /not pinned to a full commit SHA/],
    [moved, /uses "actions\/setup-java@0{40}", not a reviewed action/],
    [added, /uses "evil\/action@0{40}", not a reviewed action/],
    [mutate(NOTE, `      - run: true\n        shell: pwsh\n${NOTE}`), /sets shell/],
    [mutate('  journeys:\n', '  journeys:\n    needs: [check]\n'), /jobs\.journeys sets needs/],
    [mutate('  journeys:\n', '  journeys:\n    if: false\n'), /jobs\.journeys sets if/],
    [mutate('name: Journeys\n', 'name: Journeys\nenv:\n  A: b\n'), /top level sets env/],
  ];
  for (const [text, expected] of cases) assert.match(judge(text), expected);
});

test('the reader refuses what a YAML parser could read differently, and expressions where an action runs script', () => {
  const NOTE = '      - name: The journey runner';
  const cases = [
    [mutate('name: Journeys', 'name: Journeys\u2028x'), /outside printable ASCII/],
    [mutate('name: Journeys\n', 'name: Journeys\r::error::x\n'), /carriage return/],
    [mutate('name: Journeys', 'name: "Journeys'), /which this guard does not read/],
    [
      mutate('script: pnpm journeys', 'script: echo ${{ github.event.inputs.x }}; pnpm journeys'),
      /puts an expression in with\.script/,
    ],
    [
      mutate("      CI: '1'\n", "      CI: '1'\n      TOKEN: ${{ github.ref }}\n"),
      /env holds an expression/,
    ],
    [mutate(NOTE, `      - run: echo "$GITHUB_TOKEN"\n${NOTE}`), /needs no token/],
    [mutate('          persist-credentials: false\n', ''), /must set persist-credentials: false/],
    [
      mutate(
        'emulator-options: -no-snapshot-save',
        'emulator-options: ${{ github.head_ref }} -no-snapshot-save',
      ),
      /puts an expression in with\.emulator-options/,
    ],
    [
      mutate(
        'arch: x86_64',
        'pre-emulator-launch-script: echo ${{ github.ref }}\n          arch: x86_64',
      ),
      /puts an expression in with\.pre-emulator-launch-script/,
    ],
  ];
  for (const [text, expected] of cases) assert.match(judge(text), expected);
});

test('the time cap is a whole number from 1 to 120, edges included', () => {
  const at = (value) => judge(mutate('timeout-minutes: 90', `timeout-minutes: ${value}`));
  assert.equal(at('120'), '');
  assert.equal(at('1'), '');
  for (const bad of ['121', '0', '-5', '1.5', '${{ inputs.x }}']) {
    assert.match(at(bad), /it must be a whole number from 1 to 120/, bad);
  }
});

test('each forbidden phrase is refused on its own, and an empty or name-only file is refused', () => {
  const NOTE = '      - name: The journey runner';
  const step = (line) => mutate(NOTE, `      - run: ${line}\n${NOTE}`);
  const phrases = [
    ['echo "${{ github.token }}"', /needs no token/],
    ['set +e', /ignore a failing command/],
    ['pnpm journeys || :', /ignore a failing command/],
    ['echo workflow_run', /write access on code the change controls/],
  ];
  for (const [line, expected] of phrases) {
    // an expression in run is refused for its own reason too; the phrase's reason must be named as well
    assert.match(judge(step(line)), expected, line);
  }
  assert.notEqual(judge(''), '');
  assert.notEqual(judge('name: Journeys\n'), '');
});

test('an empty steps list is refused', () => {
  const text = journeys.slice(0, journeys.indexOf('    steps:\n') + '    steps:\n'.length);
  assert.match(judge(text), /steps holds no step/);
});

test('a required workflow may not share the journeys concurrency group', () => {
  const files = {
    ...required,
    [guard.MOBILE_WORKFLOW]: required[guard.MOBILE_WORKFLOW].replace(
      /^(\s*group:\s*)\S.*$/m,
      '$1journeys-${{ github.ref }}',
    ),
  };
  assert.match(
    guard.ciWorkflowProblems((path) => files[path] ?? null, THREE).join('\n'),
    /mobile-ci\.yml uses a concurrency group starting journeys-/,
  );
});

test('the guard command still passes on the repository and names journeys.yml in its one line', () => {
  const out = [];
  const err = [];
  const io = {
    stdout: { write: (text) => out.push(text) },
    stderr: { write: (text) => err.push(text) },
  };
  assert.equal(guard.main([], { root: repoRoot, io, env: {} }), 0, err.join(''));
  assert.match(
    out.join(''),
    /journeys\.yml \(optional, not required, on demand and nightly only\)/,
  );
});

test('every journey port is reserved from the ephemeral range before the journeys run', () => {
  const reserve = /^ +run: sudo sysctl -w net\.ipv4\.ip_local_reserved_ports=(\d+)-(\d+)$/m.exec(
    journeys,
  );
  assert.ok(reserve, 'the workflow reserves a port range');
  assert.ok(reserve.index < journeys.indexOf('script: pnpm journeys'), 'before the journeys start');
  // The nightly run uses the default block, whatever JOURNEY_PORT_BLOCK is where this test runs.
  const used = [...Object.values(JOURNEY_PORTS), PROXY_PORT, CONTROL_PORT].map((port) =>
    Number(`586${String(port).slice(-2)}`),
  );
  for (const port of used) {
    assert.ok(port >= Number(reserve[1]) && port <= Number(reserve[2]), `port ${port} is reserved`);
  }
});
