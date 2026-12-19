import { seedRelink } from './seed-relink.mjs';
import { seedBody, seedFood, seedTraining } from './seed-scenarios.mjs';
import {
  checkAc01,
  checkAc14,
  checkAc38,
  checkBody,
  checkFood,
  checkTraining,
} from './verify-server.mjs';

// The journeys: each is a list of steps the runner performs in order, then a check of the server copy.
//   { flow }               run one Maestro flow file from journeys/flows/
//   { proxy }              switch the fault proxy's mode
//   { waitForLost, timeoutMs }  wait until the proxy has dropped at least this many set.commit replies
//   { forceStop: true }    adb shell am force-stop the journey app (a process kill)
// A journey may have `prepare({ keys, account })`, which seeds the account's data once before the app is touched; what it returns as
// `flowEnv` (dates and ids it seeded) is given to every flow as Maestro `-e NAME=value`. `onRequest` keeps a journey out of the default suite.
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
  // QA-3 member scenarios: each seeds one member (scripts/journeys/seed-scenarios.mjs), then the phone reads and changes it.
  MST: {
    onRequest: true,
    title: 'AC02 AC03 AC17 Previous workout, volume and e1RM, and a past workout edited',
    prepare: ({ keys, account }) => seedTraining(keys, account),
    steps: [
      { proxy: { mode: 'pass' } },
      { flow: 'ms-t-1-previous.yaml' },
      { flow: 'ms-t-2-analytics.yaml' },
      { forceStop: true },
      { flow: 'ms-t-3-reload.yaml' },
      { flow: 'ms-t-4-edit-strongest.yaml' },
    ],
    check: ({ server, proxyLog }) => checkTraining({ ...server, proxyLog }),
  },
  MSG: {
    onRequest: true,
    title: 'AC05 AC16 AC19 AC42 Body trend, goals, a deleted weight and a unit change',
    prepare: ({ keys, account }) => seedBody(keys, account),
    steps: [
      { proxy: { mode: 'pass' } },
      { flow: 'ms-g-1-goals.yaml' },
      { flow: 'ms-g-2-edit.yaml' },
      { flow: 'ms-g-3-units.yaml' },
    ],
    check: ({ server, proxyLog }) => checkBody({ ...server, proxyLog }),
  },
  MSF: {
    onRequest: true,
    title: 'AC04 AC18 A diary with unknown macros and a manual meal over target',
    prepare: ({ keys, account }) => seedFood(keys, account),
    steps: [{ proxy: { mode: 'pass' } }, { flow: 'ms-f-1-diary.yaml' }],
    check: ({ server, proxyLog }) => checkFood({ ...server, proxyLog }),
  },
});

export const BREAKS = Object.freeze(['ui', 'server']);

/**
 * The journey ids to run from `--only`, in suite order; unknown ids are refused. Without `--only` the suite is every journey
 * except those marked `onRequest` (the QA-3 member scenarios, which are run on the phone by name).
 */
export function selectJourneys(only) {
  const all = Object.keys(JOURNEYS);
  if (!only) return all.filter((id) => !JOURNEYS[id].onRequest);
  const asked = only.split(',').map((id) => id.trim().toUpperCase());
  const unknown = asked.filter((id) => !all.includes(id));
  if (unknown.length)
    throw new Error(`Unknown journey ${unknown.join(', ')}; known: ${all.join(', ')}`);
  return all.filter((id) => asked.includes(id));
}
