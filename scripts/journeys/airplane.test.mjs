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
  return { deps: { adb }, mode: () => mode, calls };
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
