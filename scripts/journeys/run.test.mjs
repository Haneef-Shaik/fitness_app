import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { APP_ID } from './config.mjs';
import { JOURNEYS, selectJourneys } from './journeys.mjs';
import {
  installApp,
  parseOptions,
  resetApp,
  runJourney,
  uninstallAtEnd,
  waitForLost,
} from './run.mjs';

// The runner's own logic, with the device, Maestro and the replay replaced by fakes.

test('options: one of --build or --apk, a serial, a known network, and --break only with AC14', () => {
  assert.throws(() => parseOptions(['--build']), /--serial/);
  assert.throws(() => parseOptions(['--serial', 's']), /exactly one of --build or --apk/);
  assert.throws(() => parseOptions(['--serial', 's', '--build', '--apk', 'x.apk']), /exactly one/);
  assert.throws(() => parseOptions(['--serial', 's', '--build', '--network', 'wifi']), /--network/);
  assert.throws(() => parseOptions(['--serial', 's', '--build', '--break', 'all']), /--break/);
  assert.throws(
    () => parseOptions(['--serial', 's', '--build', '--break', 'ui', '--only', 'AC01']),
    /AC14 must be selected/,
  );
  assert.throws(() => parseOptions(['--serial', 's', '--build', '--bogus']), /bogus/);
  const options = parseOptions(['--serial', 's', '--build']);
  assert.deepEqual(options.journeys, ['AC01', 'AC14']);
  assert.equal(options.network, 'reference', 'the fixed profile is the default');
});

test('journeys are selected in suite order, case-insensitively, and an unknown one is refused', () => {
  assert.deepEqual(selectJourneys('ac14, AC01'), ['AC01', 'AC14']);
  assert.deepEqual(selectJourneys(undefined), ['AC01', 'AC14']);
  assert.throws(() => selectJourneys('AC01,AC99'), /Unknown journey AC99/);
});

test('AC14 runs its faults in order: lose replies, double tap, wait, kill, offline, kill after feedback, relaunch, online, replay', () => {
  const kinds = JOURNEYS.AC14.steps.map((step) =>
    step.proxy
      ? `proxy:${step.proxy.mode}`
      : step.flow
        ? `flow:${step.flow.slice(0, 6)}`
        : Object.keys(step)[0],
  );
  assert.deepEqual(kinds, [
    'proxy:lose-response',
    'flow:ac14-1',
    'waitForLost',
    'forceStop',
    'proxy:offline',
    'flow:ac14-2',
    'flow:ac14-3',
    'proxy:pass',
    'flow:ac14-4',
  ]);
});

function fakeProxy(entries = []) {
  const modes = [];
  return {
    modes,
    entries,
    log: () => entries,
    setMode: (mode) => modes.push(mode.mode),
  };
}

async function inTemp(run) {
  const out = mkdtempSync(join(tmpdir(), 'qa11-run-'));
  try {
    return await run(out);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

const deps = (flowStatus, calls) => ({
  seed: async () => ({ id: '11111111-1111-4111-8111-111111111111', email: 'e', password: 'p' }),
  adb: (serial, args) => {
    calls.push(`adb ${args.join(' ')}`);
    return args.includes('clear') ? 'Success\n' : '';
  },
  runFlow: async ({ flow }) => {
    calls.push(`flow ${flow}`);
    return { flow, status: flowStatus(flow), ms: 1 };
  },
  readServer: async () => ({ sessions: [], sets: [] }),
});

test('a failed flow stops the journey, the proxy goes back to pass, and the journey fails', async () =>
  inTemp(async (out) => {
    const calls = [];
    const proxy = fakeProxy([{ outcome: 'lost' }]);
    const options = { serial: 's', break: undefined };
    const failFirst = deps((flow) => (flow.startsWith('ac14-1') ? 1 : 0), calls);
    const result = await runJourney(
      { id: 'AC14', options, device: {}, keys: {}, proxy, out },
      failFirst,
    );
    assert.deepEqual(calls, [`adb shell pm clear ${APP_ID}`, 'flow ac14-1-lost-response.yaml']);
    assert.deepEqual(proxy.modes, ['lose-response', 'pass']);
    assert.equal(result.flows.length, 1);
    assert.ok(result.problems.length > 0, 'the server check still runs and fails');
  }));

test('every AC14 step runs, with the force-stop between part 1 and part 2', async () =>
  inTemp(async (out) => {
    const calls = [];
    const proxy = fakeProxy([{ outcome: 'lost' }]); // an earlier journey's loss must not count
    const real = deps(() => 0, calls);
    const losing = {
      ...real,
      runFlow: async (args) => {
        if (args.flow.startsWith('ac14-1')) proxy.entries.push({ outcome: 'lost' });
        return real.runFlow(args);
      },
    };
    const result = await runJourney(
      { id: 'AC14', options: { serial: 's' }, device: {}, keys: {}, proxy, out },
      losing,
    );
    assert.equal(calls[2], `adb shell am force-stop ${APP_ID}`);
    assert.equal(calls.filter((c) => c.startsWith('flow')).length, 4);
    assert.deepEqual(proxy.modes, ['lose-response', 'offline', 'pass', 'pass']);
    assert.equal(result.error, undefined);
  }));

test('a thrown step is recorded as the journey error, never as a pass', async () =>
  inTemp(async (out) => {
    const proxy = fakeProxy();
    const broken = {
      ...deps(() => 0, []),
      seed: async () => Promise.reject(new Error('no stack')),
    };
    const result = await runJourney(
      { id: 'AC01', options: { serial: 's' }, device: {}, keys: {}, proxy, out },
      broken,
    );
    assert.equal(result.error, 'no stack');
    assert.deepEqual(proxy.modes, ['pass']);
  }));

test('the app is cleared before a journey, or reinstalled on a phone that refuses pm clear', () => {
  const calls = [];
  const clearing = (answer) => ({
    adb: (serial, args, opts) => {
      calls.push(`adb ${args.join(' ')}${opts?.allowFailure ? ' (may fail)' : ''}`);
      return args.includes('clear') ? answer : '';
    },
  });
  assert.equal(resetApp('s', '/tmp/a.apk', clearing('Success\n')), 'cleared');
  assert.deepEqual(calls, [`adb shell pm clear ${APP_ID} (may fail)`]);
  calls.length = 0;
  // OxygenOS answers with a SecurityException (CLEAR_APP_USER_DATA) and no "Success" line.
  const refused = "Exception occurred while executing 'clear':\njava.lang.SecurityException: …\n";
  assert.equal(resetApp('s', '/tmp/a.apk', clearing(refused)), 'reinstalled');
  assert.deepEqual(calls, [
    `adb shell pm clear ${APP_ID} (may fail)`,
    `adb uninstall ${APP_ID}`,
    'adb install -r /tmp/a.apk',
  ]);
  calls.length = 0;
  assert.equal(resetApp('s', '/tmp/a.apk', clearing('')), 'reinstalled', 'no answer is no clear');
});

test('an install that times out still counts as installed, so a phone is cleaned up', () => {
  // A Play Protect prompt can hold `adb install` past its timeout and let it finish later.
  const state = {};
  const hanging = {
    adb: () => {
      throw new Error('adb install -r a.apk failed (spawnSync adb ETIMEDOUT)');
    },
  };
  assert.throws(() => installApp('s', '/tmp/a.apk', state, hanging), /ETIMEDOUT/);
  assert.equal(state.installed, true);
  const phone = { device: { kind: 'phone' }, installed: true };
  assert.equal(uninstallAtEnd(phone, {}), true);
  assert.equal(uninstallAtEnd(phone, { 'keep-app': true }), false);
  assert.equal(uninstallAtEnd({ ...phone, installed: false }, {}), false);
  assert.equal(uninstallAtEnd({ device: { kind: 'emulator' }, installed: true }, {}), false);
});

test('waiting for a lost reply counts only this journey, and times out with the count', async () => {
  const proxy = fakeProxy([{ outcome: 'lost' }, { outcome: 'passed' }]);
  await waitForLost(proxy, 0, 1, 100, 5);
  await assert.rejects(waitForLost(proxy, 1, 1, 30, 5), /dropped 0 set\.commit replies in 30 ms/);
  setTimeout(() => proxy.entries.push({ outcome: 'lost' }), 20);
  await waitForLost(proxy, 1, 1, 500, 5);
});
