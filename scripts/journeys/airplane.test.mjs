import assert from 'node:assert/strict';
import { test } from 'node:test';
import { run } from './steps/airplane.mjs';

/** A phone that only knows its airplane mode. */
function phone(start = 'disabled', { stuck = false } = {}) {
  let mode = start;
  const calls = [];
  const adb = (_serial, args) => {
    calls.push(args.slice(3).join(' '));
    const verb = args[4];
    if (verb && !stuck) mode = verb === 'enable' ? 'enabled' : 'disabled';
    return verb ? '' : `${mode}\n`;
  };
  return { deps: { adb, wait: async () => {} }, mode: () => mode, calls };
}
const proxyOf = (entries = []) => ({ log: () => entries });
const step = (device, state, args, proxy = proxyOf()) =>
  run({ serial: 'abc', state, args, proxy }, device.deps);

test('turns airplane mode on and leaves a clean-up that puts the phone back', async () => {
  const device = phone();
  const state = { cleanups: [] };
  assert.deepEqual((await step(device, state, { set: 'on' })).problems, []);
  assert.equal(device.mode(), 'enabled');
  for (const cleanup of state.cleanups) await cleanup();
  assert.equal(device.mode(), 'disabled');
});

test('checks without changing anything, and says when the mode is not what the journey needs', async () => {
  const device = phone('disabled');
  const found = await step(device, { cleanups: [] }, { set: 'check' });
  assert.match(found.problems.join(), /airplane mode is disabled/);
  assert.deepEqual(device.calls, ['airplane-mode']);
});

test('turns it off again', async () => {
  const device = phone();
  const state = { cleanups: [] };
  await step(device, state, { set: 'on' });
  assert.deepEqual((await step(device, state, { set: 'off' })).problems, []);
  assert.equal(device.mode(), 'disabled');
});

test('leaves a phone that was already in airplane mode as it was', async () => {
  const device = phone('enabled');
  const state = { cleanups: [] };
  await step(device, state, { set: 'on' });
  await step(device, state, { set: 'off' });
  for (const cleanup of state.cleanups) await cleanup();
  assert.equal(device.mode(), 'enabled');
});

test('reports a phone that did not take the change', async () => {
  const device = phone('disabled', { stuck: true });
  const found = await step(device, { cleanups: [] }, { set: 'on' });
  assert.match(found.problems[0], /airplane mode is disabled/);
});

test('passes the offline stretch only when every request made in it was refused, and at least one was made', async () => {
  const entries = [{ path: '/before', outcome: 'passed' }];
  const proxy = proxyOf(entries);
  const state = { cleanups: [] };
  const device = phone();
  await step(device, state, { set: 'on' }, proxy);
  const none = await step(device, state, { set: 'check' }, proxy);
  assert.match(none.problems[0], /no request/);
  entries.push({ path: '/rest/v1/profiles', outcome: 'refused' });
  assert.deepEqual((await step(device, state, { set: 'check' }, proxy)).problems, []);
  entries.push({ path: '/rest/v1/meal_items', outcome: 'passed' });
  const reached = await step(device, state, { set: 'check' }, proxy);
  assert.match(reached.problems[0], /reached the server/);
});

test('puts the phone back when the run is stopped from outside, and says when it would not go off', async () => {
  const device = phone();
  const before = process.listeners('exit');
  await step(device, { cleanups: [] }, { set: 'on' });
  const [onExit] = process.listeners('exit').filter((l) => !before.includes(l));
  assert.ok(onExit, 'nothing runs when the process exits');
  onExit();
  assert.equal(device.mode(), 'disabled');
  process.removeListener('exit', onExit);

  const state = { cleanups: [] };
  const stuck = phone();
  await step(stuck, state, { set: 'on' });
  const refusing = {
    ...stuck.deps,
    adb: (serial, args) => (args[4] ? '' : stuck.deps.adb(serial, args)),
  };
  const off = await run({ serial: 'abc', state, args: { set: 'off' }, proxy: proxyOf() }, refusing);
  assert.match(off.problems.join(), /airplane mode is enabled/);
});

// The adb calls are synchronous and the proxy runs in the same process, so what the app sent just before it was killed is
// only logged once the step lets go of the event loop. None of that belongs to the offline stretch.
test('starts the offline stretch after the log of the requests cut off by the switch has caught up', async () => {
  const entries = [];
  const proxy = proxyOf(entries);
  const state = { cleanups: [] };
  const device = phone();
  const waited = [];
  const deps = {
    ...device.deps,
    wait: async (ms) => {
      waited.push({ ms, airplaneMode: device.mode() });
      entries.push(
        { path: '/rest/v1/exercises', outcome: 'dropped' },
        { path: '/rest/v1/meal_items', outcome: 'refused' },
      );
    },
  };
  const offline = (set) => run({ serial: 'abc', state, args: { set }, proxy }, deps);
  await offline('on');
  assert.deepEqual(waited, [{ ms: 5000, airplaneMode: 'enabled' }]);
  assert.match((await offline('check')).problems.join(), /no request/);
  entries.push({ path: '/rest/v1/profiles', outcome: 'refused' });
  assert.deepEqual((await offline('check')).problems, []);
  entries.push({ path: '/rest/v1/profiles', outcome: 'dropped' });
  assert.match((await offline('check')).problems.join(), /1 request\(s\) reached the server/);
});
