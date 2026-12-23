// AP-6: the phone's airplane mode, for a journey that reads offline. `set` is `on`, `off` or `check`. Turning it on leaves a
// clean-up that the runner always runs, so a failed flow never leaves the phone in airplane mode; a phone that was already in
// it is left there. `adb reverse` runs over USB and keeps working in airplane mode, so `check` also judges the proxy's log: from
// the moment the mode went on, the app must have asked for something and every request must have been refused.
import { adb } from '../device.mjs';

const COMMAND = ['shell', 'cmd', 'connectivity', 'airplane-mode'];
// The adb calls block the process the proxy runs in, so what the app sent before it was killed is only logged once this step
// waits. The offline stretch starts after that: a request cut off by the switch is not one the app made while offline.
const SETTLE_MS = 5000;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

export async function run({ serial, state, args, proxy }, deps = { adb }) {
  const read = () => deps.adb(serial, COMMAND).trim();
  const put = (on) => deps.adb(serial, [...COMMAND, on ? 'enable' : 'disable']);
  const restore = () => {
    if (!state.airplaneTurnedOn) return;
    put(false);
    state.airplaneTurnedOn = false;
    if (state.onExit) process.removeListener('exit', state.onExit);
  };
  const problems = [];
  if (args.set === 'on') {
    if (read() !== 'enabled') {
      // Registered before the change: a failure in between still puts the phone back.
      state.airplaneTurnedOn = true;
      state.cleanups.push(restore);
      // Ctrl-C ends the runner without its clean-ups; `exit` still runs, and this adb call is synchronous.
      state.onExit = () => restore();
      process.once('exit', state.onExit);
      put(true);
    }
    await (deps.wait ?? sleep)(SETTLE_MS);
    state.offlineFrom = proxy.log().length;
  }
  const turnedOn = state.airplaneTurnedOn === true;
  if (args.set === 'off') restore();
  const mode = read();
  // Off again only if this run turned it on: a phone that was already in airplane mode stays in it.
  const wanted = args.set !== 'off' ? 'enabled' : turnedOn ? 'disabled' : mode;
  if (mode !== wanted) problems.push(`airplane mode is ${mode}, not ${wanted}`);
  if (args.set === 'check') {
    const since = proxy.log().slice(state.offlineFrom ?? 0);
    const reached = since.filter((entry) => entry.outcome !== 'refused');
    if (since.length === 0) problems.push('the app made no request while offline');
    else if (reached.length)
      problems.push(`${reached.length} request(s) reached the server while offline`);
  }
  return { problems, airplaneMode: mode };
}
