import { randomUUID } from 'node:crypto';
import { seedRelink } from './seed-relink.mjs';
import { seeder } from './seed.mjs';
import { seedBody, seedFood, seedTraining } from './seed-scenarios.mjs';
import {
  checkAc01,
  checkAc14,
  checkAc38,
  checkBody,
  checkD17,
  checkLargeText,
  checkSwitchUser,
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

/** 30 cold starts (the budget's sample); JOURNEY_CS_RUNS lowers it for a trial run only, never for evidence. */
export function coldStartRuns(env = process.env) {
  const asked = Number(env.JOURNEY_CS_RUNS ?? 30);
  return Number.isInteger(asked) && asked >= 1 ? asked : 30;
}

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
  D17: {
    onRequest: true,
    title:
      'D17 A set logged offline survives a refused session and is delivered once after sign-in',
    steps: [
      { proxy: { mode: 'pass' } },
      { flow: 'ac14-1-lost-response.yaml' },
      { proxy: { mode: 'offline' } },
      { flow: 'ac14-2-kill-after-feedback.yaml' },
      { account: 'disabled' },
      { proxy: { mode: 'pass' } },
      { flow: 'd17-3-refused.yaml' },
      { account: 'active' },
      { flow: 'd17-4-readmitted.yaml' },
    ],
    check: ({ server, proxyLog, actions }) => checkD17({ ...server, proxyLog, actions }),
  },
  SW: {
    onRequest: true,
    title:
      'AC29 Queued work stays with its account: sign out is refused, then a second member sees nothing of it',
    // A second member on the same replay; their sign-in goes to the flows as B_EMAIL and B_PASSWORD.
    prepare: async ({ keys }) => {
      const run = `sw${randomUUID().slice(0, 8)}`;
      const second = await seeder(keys).adult(run, 'second', 'QA3 Second Member');
      return { second, flowEnv: { B_EMAIL: second.email, B_PASSWORD: second.password } };
    },
    steps: [
      { proxy: { mode: 'pass' } },
      { flow: 'ac14-1-lost-response.yaml' },
      { proxy: { mode: 'offline' } },
      { flow: 'ac14-2-kill-after-feedback.yaml' },
      { flow: 'sw-3-signout-blocked.yaml' },
      { proxy: { mode: 'pass' } },
      { flow: 'sw-4-synced-signout.yaml' },
      { flow: 'sw-5-other-member.yaml' },
    ],
    check: async ({ server, proxyLog, prepared, readServerFor }) =>
      checkSwitchUser({ server, other: await readServerFor(prepared.second.id), proxyLog }),
  },
  // QA-3.rest box 2: accessibility on the phone. Reduce Motion and TalkBack are device settings the wrapper switches (DS_MODES in
  // docs/evidence/QA-3.rest/tools/phone-run.sh) and puts back; these journeys are what runs while they are on.
  RM: {
    onRequest: true,
    title: 'Reduce Motion: every tab, Settings and a set, with all three animation scales at 0',
    steps: [{ proxy: { mode: 'pass' } }, { flow: 'rm-1-tour.yaml' }],
    check: ({ server }) =>
      server.sessions.length === 0 ? [] : ['the Reduce Motion tour logged workout data'],
  },
  TB: {
    onRequest: true,
    title: 'TalkBack: the main screens and a switch, operated by double taps on named controls',
    steps: [
      { proxy: { mode: 'pass' } },
      { flow: 'cs-1-sign-in.yaml' },
      { module: 'talkback-tour' },
    ],
    check: ({ server }) => (server.sessions.length === 0 ? [] : ['the TalkBack tour logged data']),
  },
  PERM: {
    onRequest: true,
    title:
      'AC31 Notifications denied: the primer, the system prompt, "Reminders are off", and the app carries on',
    steps: [{ proxy: { mode: 'pass' } }, { flow: 'perm-1-notifications-denied.yaml' }],
    check: ({ server }) =>
      server.sessions.length === 0 ? [] : ['the notifications journey logged workout data'],
  },
  CT: {
    onRequest: true,
    title: 'Daylight contrast: the light theme, five main screens captured and their text measured',
    steps: [
      { proxy: { mode: 'pass' } },
      { flow: 'ct-1-light.yaml' },
      { contrast: { name: 'Today', density: 3 } },
      { flow: 'lt-train.yaml' },
      { contrast: { name: 'Train', density: 3 } },
      { flow: 'lt-food.yaml' },
      { contrast: { name: 'Food', density: 3 } },
      { flow: 'lt-progress.yaml' },
      { contrast: { name: 'Progress', density: 3 } },
      { flow: 'lt-settings.yaml' },
      { contrast: { name: 'Settings', density: 3 } },
    ],
    check: ({ server }) => (server.sessions.length === 0 ? [] : ['the contrast tour logged data']),
  },
  RC: {
    onRequest: true,
    title:
      'The new-password keyboard: reset link asked for, opened on the phone, both fields typed, and the new password signs in',
    // A password of its own; never the seeded one. The reset is the app's own: its mail is read from the replay's mail server.
    prepare: ({ keys, account }) => {
      const newPassword = `Qa3-${randomUUID().slice(0, 12)}-new`;
      return {
        flowEnv: { NEW_PASSWORD: newPassword },
        signsIn: async () => {
          await seeder(keys).call('/auth/v1/token?grant_type=password', {
            method: 'POST',
            body: { email: account.email, password: newPassword },
          });
          return true;
        },
      };
    },
    steps: [
      { proxy: { mode: 'pass' } },
      { flow: 'rc-1-forgot.yaml' },
      { recoveryLink: true },
      { flow: 'rc-2-new-password-field.yaml' },
      {
        keyboardCheck: {
          name: 'new password, first field',
          action: 'Save and log in',
          check: 'input',
        },
      },
      { flow: 'rc-3-confirm-field.yaml' },
      {
        keyboardCheck: {
          name: 'new password, confirmation',
          action: 'Save and log in',
          check: 'input',
        },
      },
      { flow: 'kb-reach-action.yaml' },
      {
        keyboardCheck: {
          name: 'new password, action reached',
          action: 'Save and log in',
          check: 'action',
        },
      },
      { flow: 'rc-4-save.yaml' },
    ],
    check: async ({ prepared, keyboard }) => {
      const problems =
        keyboard.length === 3 ? [] : [`expected three keyboard captures, found ${keyboard.length}`];
      try {
        await prepared.signsIn();
      } catch (error) {
        problems.push(
          `the new password does not sign the member in: ${error instanceof Error ? error.message : error}`,
        );
      }
      return problems;
    },
  },
  CS: {
    onRequest: true,
    title: 'Box 3: cold start of the signed-in release build, 30 runs',
    steps: [
      { proxy: { mode: 'pass' } },
      { flow: 'cs-1-sign-in.yaml' },
      { coldStart: { runs: coldStartRuns() } },
    ],
    check: ({ server }) =>
      server.sessions.length === 0 ? [] : ['the cold start journey logged data'],
  },
  LT: {
    onRequest: true,
    needsFontScale: 2,
    title:
      'AC31 Large text (200%): a set is logged and every main screen has named, 48 dp controls (the logger itself cannot be dumped: its running clock keeps uiautomator from idling)',
    steps: [
      { proxy: { mode: 'pass' } },
      { flow: 'lt-log-set.yaml' },
      { flow: 'lt-today.yaml' },
      { a11yTree: { name: 'Today', density: 3 } },
      { flow: 'lt-train.yaml' },
      { a11yTree: { name: 'Train', density: 3 } },
      { flow: 'lt-food.yaml' },
      { a11yTree: { name: 'Food', density: 3 } },
      { flow: 'lt-progress.yaml' },
      { a11yTree: { name: 'Progress', density: 3 } },
      { flow: 'lt-settings.yaml' },
      { a11yTree: { name: 'Settings', density: 3 } },
    ],
    check: ({ server }) => checkLargeText(server),
  },
  KB: {
    onRequest: true,
    title: 'Box 8: the soft keyboard never covers a sign-in or sign-up input or its action button',
    steps: [
      { proxy: { mode: 'pass' } },
      { flow: 'kb-1-signin-email.yaml' },
      { keyboardCheck: { name: 'log in, email', action: 'Log in', check: 'input' } },
      { flow: 'kb-reach-action.yaml' },
      {
        keyboardCheck: { name: 'log in, email, action reached', action: 'Log in', check: 'action' },
      },
      { flow: 'kb-2-signin-password.yaml' },
      { keyboardCheck: { name: 'log in, password', action: 'Log in', check: 'input' } },
      { flow: 'kb-reach-action.yaml' },
      {
        keyboardCheck: {
          name: 'log in, password, action reached',
          action: 'Log in',
          check: 'action',
        },
      },
      { flow: 'kb-3-signup-email.yaml' },
      { keyboardCheck: { name: 'sign up, email', action: 'Create account', check: 'input' } },
      { flow: 'kb-reach-action.yaml' },
      {
        keyboardCheck: {
          name: 'sign up, email, action reached',
          action: 'Create account',
          check: 'action',
        },
      },
      { flow: 'kb-4-signup-password.yaml' },
      { keyboardCheck: { name: 'sign up, password', action: 'Create account', check: 'input' } },
      { flow: 'kb-reach-action.yaml' },
      {
        keyboardCheck: {
          name: 'sign up, password, action reached',
          action: 'Create account',
          check: 'action',
        },
      },
      { flow: 'kb-5-phone.yaml' },
      { keyboardCheck: { name: 'A-11 phone number', action: 'Send me a code', check: 'input' } },
      { flow: 'kb-reach-action.yaml' },
      {
        keyboardCheck: {
          name: 'A-11 phone number, action reached',
          action: 'Send me a code',
          check: 'action',
        },
      },
      { flow: 'kb-6-code.yaml' },
      { keyboardCheck: { name: 'A-12 code', action: 'Verify', check: 'input' } },
      { flow: 'kb-reach-action.yaml' },
      { keyboardCheck: { name: 'A-12 code, action reached', action: 'Verify', check: 'action' } },
    ],
    check: ({ keyboard }) =>
      keyboard.length === 12 ? [] : [`expected twelve keyboard captures, found ${keyboard.length}`],
  },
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
