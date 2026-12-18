import { seedRelink } from './seed-relink.mjs';
import { checkAc01, checkAc14, checkAc38 } from './verify-server.mjs';

// The journeys: each is a list of steps the runner performs in order, then a check of the server copy.
//   { flow }               run one Maestro flow file from journeys/flows/
//   { proxy }              switch the fault proxy's mode
//   { waitForLost, timeoutMs }  wait until the proxy has dropped at least this many set.commit replies
//   { forceStop: true }    adb shell am force-stop the journey app (a process kill)
// A journey may have `prepare({ keys, account })`, which seeds the account's data once before the app is touched.
// `--break` (a self-test that proves the suite can fail) changes one expectation on purpose: `ui` makes the AC14
// relaunch flow look for a third set that was never logged, `server` makes the AC14 server check expect three sets.

export const JOURNEYS = Object.freeze({
  AC01: {
    title: 'AC01 Chest day planned, logged, finished and reloaded',
    steps: [{ proxy: { mode: 'pass' } }, { flow: 'ac01-chest-day.yaml' }],
    check: ({ server }) => checkAc01(server),
  },
  AC14: {
    title: 'AC14 Double tap, lost response and kill after feedback leave exactly one durable set',
    steps: [
      { proxy: { mode: 'lose-response', kinds: ['set.commit'] } },
      { flow: 'ac14-1-lost-response.yaml' },
      { waitForLost: 1, timeoutMs: 60_000 },
      { forceStop: true },
      { proxy: { mode: 'offline' } },
      { flow: 'ac14-2-kill-after-feedback.yaml' },
      { flow: 'ac14-3-relaunch-offline.yaml' },
      { proxy: { mode: 'pass' } },
      { flow: 'ac14-4-replay.yaml' },
    ],
    check: ({ server, proxyLog, broken }) =>
      checkAc14({ ...server, proxyLog, expectedSets: broken === 'server' ? 3 : 2 }),
  },
  AC38: {
    title:
      'AC38 A finished workout moves to the planned day it belonged to, with the old day reset',
    prepare: ({ keys, account }) => seedRelink(keys, account),
    steps: [{ proxy: { mode: 'pass' } }, { flow: 'ac38-relink.yaml' }],
    check: ({ server, proxyLog }) => checkAc38({ ...server, proxyLog }),
  },
});

export const BREAKS = Object.freeze(['ui', 'server']);

/** The journey ids to run from `--only`, in suite order; unknown ids are refused. */
export function selectJourneys(only) {
  const all = Object.keys(JOURNEYS);
  if (!only) return all;
  const asked = only.split(',').map((id) => id.trim().toUpperCase());
  const unknown = asked.filter((id) => !all.includes(id));
  if (unknown.length)
    throw new Error(`Unknown journey ${unknown.join(', ')}; known: ${all.join(', ')}`);
  return all.filter((id) => asked.includes(id));
}
