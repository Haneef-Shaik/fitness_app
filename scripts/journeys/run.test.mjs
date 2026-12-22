import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { APP_ID, JOURNEY_API_URL, PROXY_PORT } from './config.mjs';
import { png } from './png-fixture.mjs';
import { JOURNEYS, selectJourneys } from './journeys.mjs';
import {
  installApp,
  directProxy,
  journeyContext,
  parseOptions,
  reverseTarget,
  resetApp,
  runFlow,
  runJourney,
  scrubMarks,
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
  assert.deepEqual(options.journeys, ['AC01', 'AC14', 'AC38']);
  assert.equal(options.network, 'reference', 'the fixed profile is the default');
});

test('journeys are selected in suite order, case-insensitively, and an unknown one is refused', () => {
  assert.deepEqual(selectJourneys('ac14, AC01'), ['AC01', 'AC14']);
  assert.deepEqual(selectJourneys(undefined), ['AC01', 'AC14', 'AC38']);
  assert.deepEqual(selectJourneys('AC38'), ['AC38']);
  assert.deepEqual(selectJourneys('msg,MST'), ['MST', 'MSG']);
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

test('every flow gets the test phone from the config text, and the scrub gets its forms', async () =>
  inTemp(async (out) => {
    const seen = [];
    const real = deps(() => 0, []);
    const config = '[auth.sms.test_otp]\n919990000007 = "246801"';
    const spy = {
      ...real,
      readConfig: () => config,
      runFlow: async (args) => {
        seen.push(args);
        return real.runFlow(args);
      },
    };
    await runJourney(
      {
        id: 'AC14',
        options: { serial: 's' },
        device: {},
        keys: {},
        proxy: fakeProxy([{ outcome: 'lost' }]),
        out,
      },
      spy,
    );
    assert.equal(seen[0].flowEnv.TEST_PHONE, '9990000007');
    assert.equal(seen[0].flowEnv.TEST_PHONE_GROUPED, '999 000 0007');
    assert.equal(seen[0].secrets['246801'], '<test-code>');
  }));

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

test('AC38 seeds its data after the account and before the app is touched, then runs its one flow', async () =>
  inTemp(async (out) => {
    const calls = [];
    const proxy = fakeProxy();
    const real = deps(() => 0, calls);
    const seen = [];
    const result = await runJourney(
      { id: 'AC38', options: { serial: 's' }, device: {}, keys: { k: 1 }, proxy, out },
      {
        ...real,
        prepare: async ({ keys, account }) => {
          seen.push({ keys, account: account.id });
          calls.push('prepare');
        },
        readServer: async () => ({ sessions: [], sets: [], occurrences: [] }),
      },
    );
    assert.deepEqual(calls, ['prepare', `adb shell pm clear ${APP_ID}`, 'flow ac38-relink.yaml']);
    assert.deepEqual(seen, [{ keys: { k: 1 }, account: '11111111-1111-4111-8111-111111111111' }]);
    assert.ok(result.problems.length > 0, 'an empty server copy fails the AC38 check');
  }));

test('what prepare seeds as flowEnv reaches every flow as its own values', async () =>
  inTemp(async (out) => {
    const calls = [];
    const proxy = fakeProxy();
    const seen = [];
    await runJourney(
      { id: 'AC38', options: { serial: 's' }, device: {}, keys: { k: 1 }, proxy, out },
      {
        ...deps(() => 0, calls),
        runFlow: async (args) => {
          seen.push(args.flowEnv);
          return { flow: args.flow, status: 0, ms: 1 };
        },
        prepare: async () => ({ flowEnv: { OLD_DATE: '4 Nov 2026' } }),
        readServer: async () => ({ sessions: [], sets: [], occurrences: [] }),
      },
    );
    assert.deepEqual(seen, [{ OLD_DATE: '4 Nov 2026' }]);
  }));

test('a coldStart step starts the app through the allowed adb calls, records the samples, and fails the journey on a run that never drew Today or a tap that did not register', async () =>
  inTemp(async (out) => {
    const calls = [];
    const proxy = fakeProxy();
    const asked = [];
    const real = deps(() => 0, calls);
    const journey = JOURNEYS.CS;
    const result = await runJourney(
      { id: 'CS', options: { serial: 's' }, device: {}, keys: { k: 1 }, proxy, out },
      {
        ...real,
        coldStartRun: async (args) => {
          asked.push(args.runs);
          await args.settle();
          await args.appStart();
          await args.screenshot();
          return {
            measured: {
              samples: [],
              failures: 1,
              tapFailures: 2,
              totalTime: {},
              drawn: {},
              tap: {},
            },
            trace: [{ ms: 1, bytes: 2, matches: false, problems: ['header'] }],
          };
        },
        screenshotAsync: async () => Buffer.alloc(0),
        dumpUi: () => '<node text="Train"/>',
        readServer: async () => ({ sessions: [], sets: [], occurrences: [] }),
      },
    );
    assert.deepEqual(asked, [30]);
    assert.ok(journey.steps.some((step) => step.coldStart));
    assert.ok(calls.some((call) => /am start -W -n .*MainActivity/.test(call)));
    // The force-stop is the set-up of a run, before the clock starts: it comes before the start command and not inside it.
    const stopAt = calls.findIndex((call) => /am force-stop/.test(call));
    const startAt = calls.findIndex((call) => /am start -W/.test(call));
    assert.ok(stopAt >= 0 && stopAt < startAt, 'force-stop is made before the start');
    assert.match(result.problems.join('\n'), /never drew Today/);
    assert.match(result.problems.join('\n'), /2 first tab tap\(s\) did not register/);
  }));

test('an a11yTree step audits the screen on the phone and fails the journey on an unnamed or small control', async () =>
  inTemp(async (out) => {
    const proxy = fakeProxy();
    const node = (attrs) => `<node clickable="true" enabled="true" package="x" ${attrs}></node>`;
    const run = (xml) =>
      runJourney(
        { id: 'CS', options: { serial: 's' }, device: {}, keys: { k: 1 }, proxy, out },
        {
          ...deps(() => 0, []),
          coldStart: async () => ({ samples: [], failures: 0 }),
          dumpUi: () => xml,
          readServer: async () => ({ sessions: [], sets: [], occurrences: [] }),
        },
      );
    const journey = JOURNEYS.CS;
    const original = journey.steps;
    journey.steps = [{ a11yTree: { name: 'Today', density: 3 } }];
    try {
      const good = await run(node('content-desc="Log set" bounds="[0,0][300,300]"'));
      assert.deepEqual(good.problems, []);
      const bad = await run(node('bounds="[0,0][100,100]"'));
      assert.match(bad.problems.join('\n'), /Today: a control has no name/);
      assert.match(bad.problems.join('\n'), /Today: a control is under 48 dp/);
    } finally {
      journey.steps = original;
    }
  }));

test('flow variables that are credentials are scrubbed from the results; dates and ids are not', () => {
  assert.deepEqual(
    scrubMarks({ B_EMAIL: 'b@example.invalid', B_PASSWORD: 'secret1234', OLD_DATE: '4 Nov 2026' }),
    { 'b@example.invalid': '<b_email>', secret1234: '<b_password>' },
  );
  assert.deepEqual(scrubMarks({}), {});
});

test('runFlow scrubs the configured test number and code as well as the flow variables', async () =>
  inTemp(async (out) => {
    const seen = [];
    await runFlow(
      {
        serial: 'S',
        device: { kind: 'phone' },
        flow: 'kb-6-code.yaml',
        account: { email: 'a@b.invalid', password: 'Secret123Aa1' },
        out,
        flowEnv: { TEST_PHONE: '9990000007', TEST_PHONE_GROUPED: '999 000 0007' },
        secrets: { 919990000007: '<test-phone>' },
      },
      { run: async () => ({ status: 0, output: '' }), scrub: (_dir, marks) => seen.push(marks) },
    );
    assert.equal(seen[0]['9990000007'], '<test_phone>');
    assert.equal(seen[0]['999 000 0007'], '<test_phone_grouped>');
    assert.equal(seen[0]['919990000007'], '<test-phone>');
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

const record = { apk: '/tmp/a.apk', sha256: 'aa11' };
const checked =
  (sha256 = 'aa11') =>
  (apk) => ({ apk, sha256, applicationId: APP_ID });

test('the app is cleared before a journey, or reinstalled on a phone that refuses pm clear', () => {
  const calls = [];
  const clearing = (answer, { uninstallFails = false } = {}) => ({
    checkApk: checked(),
    adb: (serial, args, opts) => {
      calls.push(`adb ${args.join(' ')}${opts?.allowFailure ? ' (may fail)' : ''}`);
      if (args[0] === 'uninstall' && uninstallFails && !opts?.allowFailure)
        throw new Error('adb uninstall failed (exit 1)');
      return args.includes('clear') ? answer : '';
    },
  });
  assert.equal(resetApp('s', record, clearing('Success\n')), 'cleared');
  assert.deepEqual(calls, [`adb shell pm clear ${APP_ID} (may fail)`]);
  calls.length = 0;
  // OxygenOS answers with a SecurityException (CLEAR_APP_USER_DATA) and no "Success" line.
  const refused = "Exception occurred while executing 'clear':\njava.lang.SecurityException: …\n";
  assert.equal(resetApp('s', record, clearing(refused)), 'reinstalled');
  assert.deepEqual(calls, [
    `adb shell pm clear ${APP_ID} (may fail)`,
    `adb uninstall ${APP_ID} (may fail)`,
    'adb install -r /tmp/a.apk',
  ]);
  calls.length = 0;
  assert.equal(resetApp('s', record, clearing('')), 'reinstalled', 'no answer is no clear');
  calls.length = 0;
  // An earlier held install can leave the app missing: the uninstall fails, the install still runs.
  assert.equal(resetApp('s', record, clearing(refused, { uninstallFails: true })), 'reinstalled');
  assert.equal(calls.at(-1), 'adb install -r /tmp/a.apk');
});

test('every install checks the APK again, and refuses a file changed since the run began', () => {
  const calls = [];
  const adb = (serial, args) => calls.push(`adb ${args.join(' ')}`);
  const swapped = { adb, checkApk: checked('bb22') };
  assert.throws(() => resetApp('s', record, swapped), /changed since the run began/);
  assert.throws(() => installApp('s', record, {}, swapped), /changed since the run began/);
  const refusedByCheck = {
    adb,
    checkApk: () => {
      throw new Error('/tmp/a.apk holds the package com.fitlog.app, not com.fitlog.app.journeys');
    },
  };
  assert.throws(() => installApp('s', record, {}, refusedByCheck), /holds the package/);
  assert.equal(calls.filter((c) => c.startsWith('adb install')).length, 0, 'nothing was installed');
});

test("a journey hands the run's checked APK to the reset", async () =>
  inTemp(async (out) => {
    const calls = [];
    const refusing = {
      ...deps(() => 1, calls),
      checkApk: checked(),
      adb: (serial, args) => {
        calls.push(`adb ${args.join(' ')}`);
        return '';
      },
    };
    await runJourney(
      {
        id: 'AC01',
        options: { serial: 's' },
        device: {},
        keys: {},
        proxy: fakeProxy(),
        out,
        apk: record,
      },
      refusing,
    );
    assert.ok(calls.includes('adb install -r /tmp/a.apk'), calls.join('\n'));
  }));

test('the run gives each journey its device, proxy and the checked APK record', () => {
  const state = { device: { kind: 'phone' }, proxy: fakeProxy(), apk: record };
  const ctx = journeyContext(state, { id: 'AC01', options: { serial: 's' }, keys: {}, out: '/o' });
  assert.equal(ctx.apk, record);
  assert.equal(ctx.proxy, state.proxy);
  assert.equal(ctx.device, state.device);
  assert.equal(ctx.id, 'AC01');
});

test('an install that times out still counts as installed, so a phone is cleaned up', () => {
  // A Play Protect prompt can hold `adb install` past its timeout and let it finish later.
  const state = {};
  const hanging = {
    checkApk: checked(),
    adb: () => {
      throw new Error('adb install -r a.apk failed (spawnSync adb ETIMEDOUT)');
    },
  };
  assert.throws(() => installApp('s', record, state, hanging), /ETIMEDOUT/);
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

test('the 200% text journey refuses a build that is not a 200% build, and runs on one', async () =>
  inTemp(async (out) => {
    const calls = [];
    const run = (apk) =>
      runJourney(
        {
          id: 'LT',
          options: { serial: 's' },
          device: {},
          keys: { k: 1 },
          proxy: fakeProxy(),
          out,
          apk,
        },
        { ...deps(() => 0, calls), dumpUi: () => '', setAccountStatus: async () => {} },
      );
    const plain = await run({ apk: '/tmp/a.apk', sha256: 'aa11', fontScale: null });
    assert.match(plain.problems.join('\n'), /LT needs a journey build made with --font-scale 2/);
    assert.deepEqual(calls, [], 'nothing ran: no seed, no install, no flow');
    const unknown = await run({ apk: '/tmp/a.apk', sha256: 'aa11' });
    assert.match(unknown.problems.join('\n'), /needs a journey build/);
    const double = await run({ apk: '/tmp/a.apk', sha256: 'aa11', fontScale: '2' });
    assert.ok(!double.problems.some((p) => /needs a journey build/.test(p)));
    assert.ok(calls.some((c) => /flow lt-log-set/.test(c)));
  }));

test('a keyboardCheck step fails the journey when the focused input is under the keyboard, and passes when it is clear', async () =>
  inTemp(async (out) => {
    const tree = (inputBottom) =>
      `<node package="com.fitlog.app.journeys" class="android.widget.EditText" focused="true" bounds="[0,${inputBottom - 100}][1000,${inputBottom}]"/>` +
      '<node package="com.google.android.inputmethod.latin" bounds="[0,1500][1080,2400]"/>';
    const run = (xml) =>
      runJourney(
        { id: 'KB', options: { serial: 's' }, device: {}, keys: { k: 1 }, proxy: fakeProxy(), out },
        { ...deps(() => 0, []), dumpUi: () => xml, imeTop: () => null },
      );
    const original = JOURNEYS.KB.steps;
    JOURNEYS.KB.steps = [{ keyboardCheck: { name: 'log in, email', action: 'Log in' } }];
    try {
      const clear = await run(tree(1200));
      assert.ok(!clear.problems.some((p) => /log in, email/.test(p)));
      const covered = await run(tree(1700));
      assert.match(covered.problems.join('\n'), /log in, email: the focused input .* is covered/);
    } finally {
      JOURNEYS.KB.steps = original;
    }
  }));

test('the keyboard journey needs all twelve captures', () => {
  const capture = { problems: [] };
  assert.deepEqual(JOURNEYS.KB.check({ keyboard: Array(12).fill(capture) }), []);
  assert.match(
    JOURNEYS.KB.check({ keyboard: Array(11).fill(capture) }).join(),
    /twelve keyboard captures/,
  );
  assert.match(JOURNEYS.KB.check({ keyboard: [] }).join(), /twelve keyboard captures/);
});

test('the D17 journey disables the account, then re-admits it, in that order, and the check is given both in the record', async () =>
  inTemp(async (out) => {
    const statuses = [];
    let seen = [];
    const original = JOURNEYS.D17.check;
    JOURNEYS.D17.check = ({ actions }) => {
      seen = actions.map((a) => a.action);
      return [];
    };
    try {
      await runJourney(
        {
          id: 'D17',
          options: { serial: 's' },
          device: {},
          keys: { k: 1 },
          proxy: fakeProxy(),
          out,
        },
        {
          ...deps(() => 0, []),
          setAccountStatus: async (_keys, _id, status) => statuses.push(status),
        },
      );
    } finally {
      JOURNEYS.D17.check = original;
    }
    assert.deepEqual(statuses, ['disabled', 'active']);
    assert.deepEqual(seen, ['account disabled', 'account active']);
  }));

test('a flow run hands the flow variables to Maestro and scrubs a second member credentials, the first member and the device from the output', async () =>
  inTemp(async (out) => {
    let maestroArgs = [];
    let marks = {};
    const result = await runFlow(
      {
        serial: 'SER123',
        device: { kind: 'phone' },
        flow: 'sw-5-other-member.yaml',
        account: { email: 'a@example.invalid', password: 'first-pass' },
        out,
        flowEnv: {
          B_EMAIL: 'b@example.invalid',
          B_PASSWORD: 'second-pass',
          OLD_DATE: '4 Nov 2026',
        },
      },
      {
        run: async (_command, args) => {
          maestroArgs = args;
          return { status: 0, output: '' };
        },
        scrub: (_dir, replacements) => {
          marks = replacements;
        },
      },
    );
    assert.equal(result.status, 0);
    const pairs = maestroArgs.flatMap((arg, i) => (maestroArgs[i - 1] === '-e' ? [arg] : []));
    assert.ok(pairs.includes('B_PASSWORD=second-pass'));
    assert.ok(pairs.includes('B_EMAIL=b@example.invalid'));
    assert.ok(pairs.includes('OLD_DATE=4 Nov 2026'));
    assert.equal(marks['second-pass'], '<b_password>');
    assert.equal(marks['b@example.invalid'], '<b_email>');
    assert.equal(marks['first-pass'], '<password>');
    assert.equal(marks['a@example.invalid'], '<email>');
    assert.equal(marks.SER123, '<device>');
    assert.equal(marks['4 Nov 2026'], undefined, 'dates are evidence, not secrets');
  }));

test('a keyboard capture whose view tree cannot be read fails that capture and the journey goes on', async () =>
  inTemp(async (out) => {
    let reads = 0;
    const original = JOURNEYS.KB.steps;
    JOURNEYS.KB.steps = [
      { keyboardCheck: { name: 'first', action: 'Log in' } },
      { keyboardCheck: { name: 'second', action: 'Log in' } },
    ];
    try {
      const result = await runJourney(
        { id: 'KB', options: { serial: 's' }, device: {}, keys: { k: 1 }, proxy: fakeProxy(), out },
        {
          ...deps(() => 0, []),
          imeTop: () => 1500,
          dumpUi: () => {
            reads += 1;
            if (reads === 1) throw new Error('uiautomator did not return a view tree');
            return '<node package="x" class="android.widget.EditText" focused="true" bounds="[0,1000][900,1100]"/>';
          },
        },
      );
      assert.equal(reads, 2, 'the second capture was still taken');
      assert.match(result.problems.join('\n'), /first: uiautomator did not return a view tree/);
      assert.ok(!result.problems.some((p) => /^second:/.test(p)));
    } finally {
      JOURNEYS.KB.steps = original;
    }
  }));

test('an a11yTree step whose screen cannot be read fails that screen and the journey goes on', async () =>
  inTemp(async (out) => {
    let reads = 0;
    const original = JOURNEYS.CS.steps;
    JOURNEYS.CS.steps = [
      { a11yTree: { name: 'Today', density: 3 } },
      { a11yTree: { name: 'Train', density: 3 } },
    ];
    try {
      const result = await runJourney(
        { id: 'CS', options: { serial: 's' }, device: {}, keys: { k: 1 }, proxy: fakeProxy(), out },
        {
          ...deps(() => 0, []),
          dumpUi: () => {
            reads += 1;
            if (reads === 1) throw new Error('uiautomator did not return a view tree');
            return '<node package="x" content-desc="Log set" clickable="true" bounds="[0,0][300,300]"/>';
          },
        },
      );
      assert.equal(reads, 2);
      assert.match(result.problems.join('\n'), /Today: uiautomator did not return a view tree/);
      assert.ok(!result.problems.some((p) => /^Train:/.test(p)));
    } finally {
      JOURNEYS.CS.steps = original;
    }
  }));

test('a contrast step measures the screen from a screenshot and the view tree and reports text under its ratio', async () =>
  inTemp(async (out) => {
    const original = JOURNEYS.CS.steps;
    JOURNEYS.CS.steps = [{ contrast: { name: 'Today (light)', density: 3 } }];
    try {
      const calls = [];
      const result = await runJourney(
        { id: 'CS', options: { serial: 's' }, device: {}, keys: { k: 1 }, proxy: fakeProxy(), out },
        {
          ...deps(() => 0, []),
          screenshot: () => Buffer.from('not a png at all'),
          dumpUi: () => {
            calls.push('dump');
            return '<node text="Hi" bounds="[0,0][10,10]"/>';
          },
        },
      );
      // an unreadable capture fails that screen, with its name; it does not end the journey
      assert.match(result.problems.join('\n'), /Today \(light\): not a PNG/);
      assert.deepEqual(calls, ['dump']);
    } finally {
      JOURNEYS.CS.steps = original;
    }
  }));

test('a contrast step that sees the screen still changing reads it again, and says so if it never settles', async () =>
  inTemp(async (out) => {
    const original = JOURNEYS.CS.steps;
    JOURNEYS.CS.steps = [{ contrast: { name: 'Moving', density: 3 } }];
    try {
      let shots = 0;
      let dumps = 0;
      const result = await runJourney(
        { id: 'CS', options: { serial: 's' }, device: {}, keys: { k: 1 }, proxy: fakeProxy(), out },
        {
          ...deps(() => 0, []),
          // a different picture every time: never steady
          screenshot: () => Buffer.from(`picture ${(shots += 1)}`),
          dumpUi: () => {
            dumps += 1;
            return '<node text="Hi" bounds="[0,0][10,10]"/>';
          },
        },
      );
      assert.equal(dumps, 5, 'five tries, then it stops');
      assert.match(
        result.problems.join('\n'),
        /Moving: not a PNG|Moving: the screen kept changing/,
      );
    } finally {
      JOURNEYS.CS.steps = original;
    }
  }));

test('a module step runs a file of scripts/journeys/steps and reports its problems and data under its name', async () =>
  inTemp(async (out) => {
    const original = JOURNEYS.CS.steps;
    JOURNEYS.CS.steps = [{ module: 'screen-tour' }, { module: 'broken-one' }];
    try {
      const seen = [];
      const result = await runJourney(
        { id: 'CS', options: { serial: 's' }, device: {}, keys: { k: 1 }, proxy: fakeProxy(), out },
        {
          ...deps(() => 0, []),
          stepModule: async (name) => {
            if (name === 'broken-one') throw new Error('cannot load');
            return {
              run: async (args) => {
                seen.push(args);
                return { problems: ['a control has no name'], stages: [{ name: 'Today' }] };
              },
            };
          },
        },
      );
      assert.equal(seen[0].serial, 's');
      assert.match(result.problems.join('\n'), /screen-tour: a control has no name/);
      assert.match(result.problems.join('\n'), /broken-one: cannot load/);
      const actions = JSON.parse(readFileSync(join(out, 'CS', 'actions.json'), 'utf8'));
      assert.deepEqual(actions.modules[0], { name: 'screen-tour', stages: [{ name: 'Today' }] });
    } finally {
      JOURNEYS.CS.steps = original;
    }
  }));

test('a steady step passes on a screen that stays the same and fails on one that keeps moving', async () =>
  inTemp(async (out) => {
    const original = JOURNEYS.CS.steps;
    JOURNEYS.CS.steps = [{ steady: { name: 'Calm' } }];
    try {
      const calm = png(100, 100, () => [255, 255, 255]);
      const result = await runJourney(
        { id: 'CS', options: { serial: 's' }, device: {}, keys: { k: 1 }, proxy: fakeProxy(), out },
        { ...deps(() => 0, []), screenshot: () => calm, steadyPauseMs: 0 },
      );
      assert.deepEqual(result.problems, []);
      const actions = JSON.parse(readFileSync(join(out, 'CS', 'actions.json'), 'utf8'));
      assert.equal(actions.steady[0].name, 'Calm');
      assert.equal(actions.steady[0].settled, true);
      assert.ok(readFileSync(join(out, 'CS', actions.steady[0].file)).equals(calm));
      JOURNEYS.CS.steps = [{ steady: { name: 'Loop' } }];
      let n = 0;
      const moving = await runJourney(
        { id: 'CS', options: { serial: 's' }, device: {}, keys: { k: 1 }, proxy: fakeProxy(), out },
        {
          ...deps(() => 0, []),
          // a block that is somewhere else every time: a loop that never rests
          screenshot: () => {
            n += 1;
            return png(100, 100, (x, y) =>
              y >= n * 7 && y < n * 7 + 40 ? [0, 0, 0] : [255, 255, 255],
            );
          },
          steadyPauseMs: 0,
        },
      );
      assert.match(moving.problems.join('\n'), /Loop: the screen keeps moving/);
    } finally {
      JOURNEYS.CS.steps = original;
    }
  }));

test('a steady step also fails on a small element that keeps looping, such as a spinner', async () =>
  inTemp(async (out) => {
    const original = JOURNEYS.CS.steps;
    JOURNEYS.CS.steps = [{ steady: { name: 'Spinner' } }];
    try {
      let n = 0;
      const result = await runJourney(
        { id: 'CS', options: { serial: 's' }, device: {}, keys: { k: 1 }, proxy: fakeProxy(), out },
        {
          ...deps(() => 0, []),
          // a 24 px square (under 1% of the screen) that is somewhere else every time
          screenshot: () => {
            n += 1;
            const at = n * 30;
            return png(400, 400, (x, y) =>
              x >= at % 360 && x < (at % 360) + 24 && y >= 100 && y < 124
                ? [0, 0, 0]
                : [255, 255, 255],
            );
          },
          steadyPauseMs: 0,
        },
      );
      assert.match(result.problems.join('\n'), /Spinner: the screen keeps moving/);
    } finally {
      JOURNEYS.CS.steps = original;
    }
  }));

test('a module step gets its arguments, the replay keys and a state it can leave a clean-up in, which runs when the journey ends', async () =>
  inTemp(async (out) => {
    const original = JOURNEYS.CS.steps;
    JOURNEYS.CS.steps = [
      { module: 'first', args: { action: 'start' } },
      { module: 'second', args: { action: 'check' } },
    ];
    try {
      const seen = [];
      const cleaned = [];
      const proxy = fakeProxy();
      const result = await runJourney(
        {
          id: 'CS',
          options: { serial: 's', 'stack-dir': '/replay', network: 'reference' },
          device: {},
          keys: { k: 1 },
          proxy,
          out,
        },
        {
          ...deps(() => 0, []),
          stepModule: async (name) => ({
            run: async (args) => {
              seen.push([name, args]);
              if (name === 'first') args.state.cleanups.push(() => cleaned.push('first'));
              if (name === 'second') throw new Error('stop here');
              return {};
            },
          }),
        },
      );
      assert.deepEqual(seen[0][1].args, { action: 'start' });
      assert.deepEqual(seen[0][1].keys, { k: 1 });
      assert.equal(seen[0][1].stackDir, '/replay');
      // G19.app: a timing or offline step switches the network itself, and needs to know whether there is a proxy at all.
      assert.equal(seen[0][1].proxy, proxy);
      assert.equal(seen[0][1].network, 'reference');
      assert.equal(seen[0][1].state, seen[1][1].state, 'one state for the whole journey');
      assert.deepEqual(cleaned, ['first'], 'the clean-up ran after the last step');
      assert.match(result.problems.join('\n'), /second: stop here/);
    } finally {
      JOURNEYS.CS.steps = original;
    }
  }));

test('a clean-up registered by a module still runs when the journey fails before its end', async () =>
  inTemp(async (out) => {
    const original = JOURNEYS.CS.steps;
    JOURNEYS.CS.steps = [{ module: 'first' }, { flow: 'x.yaml' }];
    try {
      const cleaned = [];
      const result = await runJourney(
        { id: 'CS', options: { serial: 's' }, device: {}, keys: { k: 1 }, proxy: fakeProxy(), out },
        {
          ...deps(() => 0, []),
          stepModule: async () => ({
            run: async ({ state }) => {
              state.cleanups.push(() => cleaned.push('done'));
              return {};
            },
          }),
          readServer: async () => {
            throw new Error('server read failed');
          },
        },
      );
      assert.deepEqual(cleaned, ['done']);
      assert.equal(result.error, 'server read failed');
    } finally {
      JOURNEYS.CS.steps = original;
    }
  }));

test('a module step cannot name a path: only lower-case words and hyphens load', async () =>
  inTemp(async (out) => {
    const original = JOURNEYS.CS.steps;
    JOURNEYS.CS.steps = [{ module: '../run' }, { module: 'does-not-exist' }];
    try {
      const result = await runJourney(
        { id: 'CS', options: { serial: 's' }, device: {}, keys: { k: 1 }, proxy: fakeProxy(), out },
        deps(() => 0, []),
      );
      assert.match(result.problems.join('\n'), /\.\.\/run: not a step module name/);
      assert.match(result.problems.join('\n'), /does-not-exist: /);
    } finally {
      JOURNEYS.CS.steps = original;
    }
  }));

const faintScreen = png(100, 60, (x, y) =>
  y >= 5 && y < 15 && x >= 5 && x < 45 && (x + y) % 3 === 0 ? [230, 230, 230] : [255, 255, 255],
);
const faintTree =
  '<?xml version="1.0"?><hierarchy><node text="Faint" class="android.widget.TextView" package="x" bounds="[5,5][45,15]"/></hierarchy>';

test('a contrast step puts text under its ratio into the journey problems and keeps the picture and the numbers', async () =>
  inTemp(async (out) => {
    const original = JOURNEYS.CS.steps;
    JOURNEYS.CS.steps = [{ contrast: { name: 'Faint screen', density: 3 } }];
    try {
      const result = await runJourney(
        { id: 'CS', options: { serial: 's' }, device: {}, keys: { k: 1 }, proxy: fakeProxy(), out },
        {
          ...deps(() => 0, []),
          screenshot: () => faintScreen,
          dumpUi: () => faintTree,
          contrastPauseMs: 0,
        },
      );
      assert.match(
        result.problems.join('\n'),
        /Faint screen: "Faint" has contrast 1\.\d+:1, under 4\.5:1/,
      );
      const actions = JSON.parse(readFileSync(join(out, 'CS', 'actions.json'), 'utf8'));
      assert.equal(actions.contrasts[0].settled, true);
      assert.equal(actions.contrasts[0].lowest[0].text, 'Faint');
      assert.ok(readFileSync(join(out, 'CS', actions.contrasts[0].file)).equals(faintScreen));
    } finally {
      JOURNEYS.CS.steps = original;
    }
  }));

test('a contrast step on a real picture that is different every time says the screen kept changing', async () =>
  inTemp(async (out) => {
    const original = JOURNEYS.CS.steps;
    JOURNEYS.CS.steps = [{ contrast: { name: 'Sliding', density: 3 } }];
    try {
      let n = 0;
      const result = await runJourney(
        { id: 'CS', options: { serial: 's' }, device: {}, keys: { k: 1 }, proxy: fakeProxy(), out },
        {
          ...deps(() => 0, []),
          // a block of the picture that moves down a little each time: more than a tenth of the picture changes
          screenshot: () => {
            n += 1;
            const top = n * 5;
            return png(100, 100, (x, y) =>
              y >= top && y < top + 40 ? [0, 0, 0] : [255, 255, 255],
            );
          },
          dumpUi: () => '<node text="Hi" bounds="[0,0][10,10]"/>',
          contrastPauseMs: 0,
        },
      );
      assert.match(
        result.problems.join('\n'),
        /Sliding: the screen kept changing; no steady capture/,
      );
      const actions = JSON.parse(readFileSync(join(out, 'CS', 'actions.json'), 'utf8'));
      assert.equal(actions.contrasts[0].settled, false);
    } finally {
      JOURNEYS.CS.steps = original;
    }
  }));

test('a recoveryLink step opens the link the replay mailed in the suite app and records it', async () =>
  inTemp(async (out) => {
    const original = JOURNEYS.CS.steps;
    JOURNEYS.CS.steps = [{ recoveryLink: true }];
    try {
      const adbCalls = [];
      const link = 'fitlog://auth/callback?code=abcdefgh-1234';
      let asked = null;
      let sinceSeen = null;
      const result = await runJourney(
        { id: 'CS', options: { serial: 's' }, device: {}, keys: { k: 1 }, proxy: fakeProxy(), out },
        {
          ...deps(() => 0, adbCalls),
          recoveryLink: async (email, since) => {
            asked = email;
            sinceSeen = since;
            return link;
          },
        },
      );
      assert.equal(asked, 'e');
      assert.ok(
        typeof sinceSeen === 'number' && sinceSeen <= Date.now(),
        'the step says when it began',
      );
      assert.ok(
        adbCalls.some((c) => c.includes(`-a android.intent.action.VIEW -d ${link} -p ${APP_ID}`)),
      );
      assert.ok(!result.error);
      const actions = JSON.parse(readFileSync(join(out, 'CS', 'actions.json'), 'utf8'));
      assert.ok(actions.actions.some((a) => a.action === 'recovery link opened'));
      // the code is a one-time secret of a replay account; the record says that it was opened, not what it was
      assert.ok(!JSON.stringify(actions).includes('abcdefgh-1234'));
    } finally {
      JOURNEYS.CS.steps = original;
    }
  }));

test('--network direct (QA-3.rest cold start): no proxy at all, so only the CS journey may use it', () => {
  assert.throws(
    () => parseOptions(['--serial', 's', '--build', '--network', 'direct']),
    /direct.*CS/,
  );
  assert.throws(
    () => parseOptions(['--serial', 's', '--build', '--network', 'direct', '--only', 'CS,AC01']),
    /direct.*CS/,
  );
  assert.equal(
    parseOptions(['--serial', 's', '--build', '--network', 'direct', '--only', 'CS']).network,
    'direct',
  );
});

test('--network direct reverses the device port straight to the replay API; any other profile goes through the proxy', () => {
  assert.equal(reverseTarget({ network: 'direct' }), Number(new URL(JOURNEY_API_URL).port));
  assert.equal(reverseTarget({ network: 'reference' }), PROXY_PORT);
  assert.equal(reverseTarget({ network: 'none' }), PROXY_PORT);
});

test('the direct stand-in proxy logs nothing, takes no mode and closes at once', async () => {
  const proxy = directProxy();
  proxy.setMode({ mode: 'drop-replies' });
  assert.deepEqual(proxy.log(), []);
  await proxy.close();
});

test('the cold-start journey takes 30 starts unless a trial run lowers it; a bad value falls back to 30', async () => {
  const { coldStartRuns } = await import('./journeys.mjs');
  assert.equal(coldStartRuns({}), 30);
  assert.equal(coldStartRuns({ JOURNEY_CS_RUNS: '5' }), 5);
  for (const bad of ['0', '-3', '2.5', 'abc', ''])
    assert.equal(coldStartRuns({ JOURNEY_CS_RUNS: bad }), bad === '' ? 0 || 30 : 30, bad);
});

test('a gym-link journey refuses a build without the gym pilot, and runs on one (G18.app)', async () =>
  inTemp(async (out) => {
    const calls = [];
    const run = (apk) =>
      runJourney(
        {
          id: 'G18E',
          options: { serial: 's' },
          device: {},
          keys: { k: 1 },
          proxy: fakeProxy(),
          out,
          apk,
        },
        {
          ...deps(() => 0, calls),
          prepare: async () => ({ flowEnv: { INVITE_CODE: 'x' }, check: async () => [] }),
        },
      );
    const plain = await run({ apk: '/tmp/a.apk', sha256: 'aa11', gymPilot: false });
    assert.match(plain.problems.join('\n'), /G18E needs a journey build made with --gym-pilot/);
    assert.deepEqual(calls, [], 'nothing ran: no seed, no install, no flow');
    const unknown = await run({ apk: '/tmp/a.apk', sha256: 'aa11' });
    assert.match(unknown.problems.join('\n'), /needs a journey build/);
    const pilot = await run({ apk: '/tmp/a.apk', sha256: 'aa11', gymPilot: true });
    assert.ok(!pilot.problems.some((p) => /needs a journey build/.test(p)));
    assert.ok(calls.some((c) => /flow g18-/.test(c)));
  }));

test('--gym-pilot is baked into a build, so it needs --build', () => {
  assert.throws(
    () => parseOptions(['--serial', 's', '--apk', 'x.apk', '--gym-pilot']),
    /--gym-pilot/,
  );
  assert.equal(parseOptions(['--serial', 's', '--build', '--gym-pilot']).gymPilot, true);
  assert.equal(parseOptions(['--serial', 's', '--build']).gymPilot, undefined);
});

test('a check-in timing journey refuses a build without the probe, and runs on one (G19.app)', async () =>
  inTemp(async (out) => {
    const calls = [];
    const run = (apk) =>
      runJourney(
        {
          id: 'G19A',
          options: { serial: 's' },
          device: {},
          keys: { k: 1 },
          proxy: fakeProxy(),
          out,
          apk,
        },
        {
          ...deps(() => 0, calls),
          prepare: async () => ({ flowEnv: { POSTER_TEXT: 'x' }, check: async () => [] }),
        },
      );
    const plain = await run({
      apk: '/tmp/a.apk',
      sha256: 'aa11',
      gymPilot: true,
      checkinProbe: false,
    });
    assert.match(plain.problems.join('\n'), /G19A needs a journey build made with --checkin-probe/);
    assert.deepEqual(calls, [], 'nothing ran: no seed, no install, no flow');
    const unknown = await run({ apk: '/tmp/a.apk', sha256: 'aa11', gymPilot: true });
    assert.match(unknown.problems.join('\n'), /--checkin-probe/);
    const probe = await run({
      apk: '/tmp/a.apk',
      sha256: 'aa11',
      gymPilot: true,
      checkinProbe: true,
    });
    assert.ok(!probe.problems.some((p) => /needs a journey build/.test(p)));
    assert.ok(calls.some((c) => /flow g18-/.test(c)));
  }));

test('--network direct may be used by the timing journey alone besides the cold start one (G19.app)', () => {
  assert.equal(
    parseOptions(['--serial', 's', '--build', '--network', 'direct', '--only', 'G19T']).network,
    'direct',
  );
  assert.throws(
    () => parseOptions(['--serial', 's', '--build', '--network', 'direct', '--only', 'G19A']),
    /direct/,
  );
});
