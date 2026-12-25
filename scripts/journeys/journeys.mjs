import { randomUUID } from 'node:crypto';
import { seedRelink } from './seed-relink.mjs';
import { seeder } from './seed.mjs';
import { seedGymCheckin } from './seed-gym-checkin.mjs';
import { seedGymLink } from './seed-gym-link.mjs';
import { seedBody, seedFood, seedSnapshots, seedTraining } from './seed-scenarios.mjs';
import {
  checkAc01,
  checkAc14,
  checkAc38,
  checkBarcode,
  checkBody,
  checkConflict,
  checkSnapshots,
  checkD17,
  checkLargeText,
  checkPermissions,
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

/** The steps both AC29 journeys share: edit offline, the second client edits the same set online, reconnect, review. */
function conflictSteps() {
  return [
    { proxy: { mode: 'pass' } },
    { flow: 'ac29-1-open-editor.yaml' },
    { proxy: { mode: 'offline' } },
    { flow: 'ac29-2-remove-offline.yaml' },
    { module: 'second-client', args: { action: 'edit-set', shape: '5x100', reps: 6 } },
    { proxy: { mode: 'pass' } },
    { flow: 'ac29-3-review.yaml' },
  ];
}

/**
 * One gym-link journey: seed the scenario, sign in by `signIn`, run its flows (a string) and steps (an object), and judge the server copy by
 * `linked`.
 */
function gymLinkJourney(
  title,
  scenario,
  linked,
  flowNames,
  { setupMayAdvance = false, signIn = 'g18-1-email-sign-in.yaml' } = {},
) {
  return {
    onRequest: true,
    needsGymPilot: true,
    title,
    prepare: ({ keys }) => seedGymLink({ keys, scenario }),
    steps: [
      { proxy: { mode: 'pass' } },
      ...(signIn ? [{ flow: signIn }] : []),
      ...flowNames.map((step) => (typeof step === 'string' ? { flow: step } : step)),
    ],
    check: ({ prepared }) =>
      prepared.check(
        setupMayAdvance ? { expectLinked: linked, setupMayAdvance } : { expectLinked: linked },
      ),
  };
}

/** The steps every G19.app check-in journey starts with: the invitee signs in by email, asks to join, is confirmed by the gym and is on the card. */
const checkinStart = [
  { proxy: { mode: 'pass' } },
  { flow: 'g18-1-email-sign-in.yaml' },
  { flow: 'g18-6-ask.yaml' },
  { module: 'gym-join-confirm' },
  { flow: 'g18-7-confirmed.yaml' },
  { flow: 'g19-1-card.yaml' },
];

/** How many check-ins and cold starts the G19.app timing journey makes (the budget's sample: at least 30); JOURNEY_G19_RUNS lowers it for a trial run only. */
export function g19Runs(env = process.env) {
  const asked = Number(env.JOURNEY_G19_RUNS ?? 30);
  return Number.isInteger(asked) && asked >= 1 ? asked : 30;
}

/** One check-in journey: seed the gym, a term and a poster, run `steps` after the join, and judge the member's visits on the server by `want`. */
function checkinJourney(title, steps, want) {
  return {
    onRequest: true,
    needsGymPilot: true,
    needsCheckinProbe: true,
    title,
    prepare: ({ keys }) => seedGymCheckin({ keys }),
    steps: [...checkinStart, ...steps],
    check: ({ prepared }) => prepared.check(want),
  };
}

export const JOURNEYS = Object.freeze({
  // G19.app: a member checks in with the gym's poster (test field of the probe build), online and offline, and the gym's server holds one
  // unverified self check-in with the time of the scan. The timing journey measures AC08/NF-03 and NF-04 on the phone (steps/g19-timing.mjs).
  G19A: checkinJourney(
    'AC08 A member checks in with the poster and the gym holds one unverified self check-in',
    [{ flow: 'g19-2-checkin.yaml' }],
    { count: 1 },
  ),
  G19B: checkinJourney(
    'AC13 A check-in made offline waits on the phone, is delivered later with the time of the scan, and counts once',
    [
      { proxy: { mode: 'offline' } },
      { flow: 'g19-2-checkin.yaml' },
      { flow: 'g19-3-card-after.yaml' },
      { module: 'pause', args: { ms: 15_000 } },
      { proxy: { mode: 'pass' } },
    ],
    { count: 1, minDelayMs: 12_000 },
  ),
  G19O: checkinJourney(
    'NF-04 and AC13: a cold start with no network reaches the gym card and a check-in, delivered later',
    [
      { module: 'g19-offline' },
      { module: 'pause', args: { ms: 15_000 } },
      { proxy: { mode: 'pass' } },
    ],
    { count: 1, minDelayMs: 12_000 },
  ),
  // The check-in timings alone (the same step as G19T's second half), for a run that repeats them without the cold starts.
  G19C: checkinJourney(
    'NF-03: scan to durable result on the phone, 30 check-ins',
    [{ module: 'g19-timing', args: { checkins: g19Runs() } }],
    { count: null },
  ),
  G19T: checkinJourney(
    'NF-03 and NF-04: scan to durable result and the cold start to the cached gym card, on the phone',
    [
      // The cold starts come first: the check-in runs add entries to the card, and the card timed is the member's own, as it is on a day of no check-ins.
      { module: 'g19-timing', args: { coldCards: g19Runs() } },
      { module: 'g19-timing', args: { checkins: g19Runs() } },
    ],
    { count: null },
  ),
  // AP-6: the records are downloaded online, then the phone goes into airplane mode, the app is killed and started again, and History,
  // analytics and the diary are read with their last-sync time. `adb reverse` runs over USB and ignores airplane mode, so the proxy
  // refuses every request as well; steps/airplane.mjs judges both and always puts the phone's setting back.
  OFF: {
    onRequest: true,
    title:
      'AP-6 History, analytics and the diary open after a cold start in airplane mode with the last-sync time',
    prepare: async ({ keys, account }) => {
      const training = await seedTraining(keys, account);
      await seedFood(keys, account);
      return { flowEnv: training.flowEnv };
    },
    steps: [
      { proxy: { mode: 'pass' } },
      { flow: 'off-1-sign-in.yaml' },
      { proxy: { mode: 'offline' } },
      { forceStop: true },
      { module: 'airplane', args: { set: 'on' } },
      { flow: 'off-2-offline-reads.yaml' },
      { module: 'airplane', args: { set: 'check' } },
      { module: 'airplane', args: { set: 'off' } },
      { proxy: { mode: 'pass' } },
    ],
    check: ({ server }) =>
      server.sessions.length === 3 && server.mealItems.length === 2
        ? []
        : [
            `reading offline changed the server: ${server.sessions.length} workouts, ${server.mealItems.length} meals`,
          ],
  },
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
  // AP-7: permission, product, portion review and a confirmed item, then an unknown barcode. On request only: the product is
  // looked up live in Open Food Facts from the phone.
  AP7: {
    onRequest: true,
    title:
      'AP-7 A scanned product is reviewed and logged; an unknown barcode becomes a custom food',
    steps: [
      { proxy: { mode: 'pass' } },
      { flow: 'ap7-1-permission.yaml' },
      { flow: 'ap7-2-product.yaml' },
      { flow: 'ap7-3-unknown.yaml' },
    ],
    check: ({ server, proxyLog }) => checkBarcode({ ...server, proxyLog }),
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
  // QA-3.rest box 1: AC30 (export and erasure from Settings) and AC32 (the worker killed in the middle of each job) on the phone, with the
  // account worker as a real process beside the run (steps/account-worker.mjs).
  WK: {
    onRequest: true,
    title:
      'AC30 AC32 Export and erasure from Settings with the worker killed (kill -9) in the middle of each job and started again',
    steps: [
      { proxy: { mode: 'pass' } },
      { flow: 'wk-1-request-export.yaml' },
      // The worker is down: the export waits ("Preparing"), and a set logged now reaches the account once.
      { flow: 'wk-2-log-set.yaml' },
      { module: 'account-worker', args: { action: 'count', sets: 1 } },
      {
        module: 'account-worker',
        args: { action: 'start', name: 'export-1', hold: 'export:claimed', lease: 15 },
      },
      { module: 'account-worker', args: { action: 'kill', name: 'export-1', kind: 'export' } },
      {
        module: 'account-worker',
        args: { action: 'finish', name: 'export-2', kind: 'export', attempts: 2 },
      },
      { flow: 'wk-3-export-ready.yaml' },
      { flow: 'wk-4-delete.yaml' },
      { module: 'account-worker', args: { action: 'backdate' } },
      {
        module: 'account-worker',
        args: { action: 'start', name: 'erase-1', hold: 'erase:objects', lease: 15 },
      },
      { module: 'account-worker', args: { action: 'kill', name: 'erase-1', kind: 'erasure' } },
      {
        module: 'account-worker',
        args: { action: 'finish', name: 'erase-2', kind: 'erasure', attempts: 2 },
      },
      { module: 'account-worker', args: { action: 'gone' } },
      { flow: 'wk-5-refused.yaml' },
    ],
    check: () => [],
  },
  // QA-3.rest box 1: AC15 on the phone. A custom exercise and a custom food, both used, are edited; the old workout and the diary keep
  // the version they used (the replay half is verify-snapshots, and the food half verify-food).
  SN: {
    onRequest: true,
    title:
      'AC15 An exercise and a food edited after use leave the old workout and the diary as they were',
    prepare: ({ keys, account }) => seedSnapshots(keys, account),
    steps: [
      { proxy: { mode: 'pass' } },
      { flow: 'sn-1-edit-exercise.yaml' },
      { flow: 'sn-2-old-workout.yaml' },
      { flow: 'sn-3-edit-food.yaml' },
      { flow: 'sn-4-diary-after.yaml' },
    ],
    check: ({ server }) => checkSnapshots(server),
  },
  // QA-3.rest box 1: AC29 on two devices. The phone and a second client (steps/second-client.mjs, the same member straight to the replay)
  // change the same set of the old workout, the phone while offline; on reconnect the member reviews the conflict and picks one choice.
  // Two journeys, one per choice, so each choice's end state is shown. New sets from two devices merge by design and are the replay's
  // verify-set-merge; queues of different accounts never meet in the SW journey.
  CK: {
    onRequest: true,
    title: 'AC29 Two devices change the same set: the member keeps the server version',
    prepare: async ({ keys, account }) => {
      const seeded = await seedTraining(keys, account);
      return { ...seeded, flowEnv: { ...seeded.flowEnv, CHOICE: 'Keep the saved one' } };
    },
    steps: conflictSteps(),
    check: ({ server }) => checkConflict({ ...server, choice: 'server' }),
  },
  CC: {
    onRequest: true,
    title: 'AC29 Two devices change the same set: the member applies theirs as a correction',
    prepare: async ({ keys, account }) => {
      const seeded = await seedTraining(keys, account);
      return { ...seeded, flowEnv: { ...seeded.flowEnv, CHOICE: 'Use mine instead' } };
    },
    steps: conflictSteps(),
    check: ({ server }) => checkConflict({ ...server, choice: 'correction' }),
  },
  // QA-3.rest box 2: accessibility on the phone. Reduce Motion is a device setting the wrapper switches (DS_MODES in
  // docs/evidence/QA-3.rest/tools/phone-run.sh) and puts back; these journeys are what runs while it is on.
  RM: {
    onRequest: true,
    title: 'Reduce Motion: every tab, Settings and a set, with all three animation scales at 0',
    steps: [
      { proxy: { mode: 'pass' } },
      { flow: 'rm-1-tour.yaml' },
      // Each screen, at rest: two captures a moment apart must match, or something is still looping or sliding.
      { steady: { name: 'Settings' } },
      { flow: 'rm-s-today.yaml' },
      { steady: { name: 'Today' } },
      { flow: 'rm-s-food.yaml' },
      { steady: { name: 'Food' } },
      { flow: 'rm-s-progress.yaml' },
      { steady: { name: 'Progress' } },
    ],
    check: ({ server }) =>
      server.sessions.length === 0 ? [] : ['the Reduce Motion tour logged workout data'],
  },
  // TalkBack is not driven by any journey: owner decision 20 Dec 2026 (skip the TalkBack feature).
  RL: {
    onRequest: true,
    title:
      'The new-password link an operator makes (admin generate_link) is refused by the app: no new-password screen, still signed out',
    steps: [
      { proxy: { mode: 'pass' } },
      { flow: 'rl-1-welcome.yaml' },
      { module: 'admin-recovery-link' },
      { flow: 'rl-2-refused.yaml' },
    ],
    check: ({ server }) =>
      server.sessions.length === 0 ? [] : ['the refused link changed the member data'],
  },
  CL: {
    onRequest: true,
    title:
      'Daylight contrast of the live logger, read through Maestro (the phone view-tree dump cannot idle on it): text, and the edge of each control',
    steps: [
      { proxy: { mode: 'pass' } },
      { flow: 'cs-1-sign-in.yaml' },
      { flow: 'ct-2-logger.yaml' },
      { module: 'maestro-contrast', args: { name: 'Logger', density: 3 } },
    ],
    // Only the measuring: no set is logged (the flow stops before Log set).
    check: ({ server }) => (server.sets.length === 0 ? [] : ['the contrast capture logged a set']),
  },
  PERM: {
    onRequest: true,
    title:
      'AC31 Notifications denied: the primer, the system prompt, "Reminders are off", and the app carries on',
    // After the denial the member still logs a set and food (the card's AC31: sign-in, logging a set, logging food and Settings still work).
    steps: [
      { proxy: { mode: 'pass' } },
      { flow: 'perm-1-notifications-denied.yaml' },
      { flow: 'wk-2-log-set.yaml' },
      { flow: 'perm-2-log-food.yaml' },
    ],
    check: ({ server }) => checkPermissions(server),
  },
  CT: {
    onRequest: true,
    title:
      'Daylight contrast: the two sign-in screens and the five main screens in the light appearance, captured and their text measured',
    steps: [
      { proxy: { mode: 'pass' } },
      // The sign-in screens first (signed out, as the phone's own appearance shows them: light), then the member screens after the app's Light theme is chosen.
      { flow: 'ct-0-welcome.yaml' },
      { contrast: { name: 'Welcome', density: 3 } },
      { flow: 'ct-0b-login.yaml' },
      { contrast: { name: 'Log in', density: 3 } },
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
      { flow: 'kb-5-email-code.yaml' },
      {
        keyboardCheck: { name: 'A-12 email for a code', action: 'Send me a code', check: 'input' },
      },
      { flow: 'kb-reach-action.yaml' },
      {
        keyboardCheck: {
          name: 'A-12 email for a code, action reached',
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
  // G18.app and G18.join (AC07, MS-6): an invited adult signs in by email, enters the gym's invite, asks the gym to confirm them, is confirmed
  // and reaches the gym card (English and Hindi); a declined invite and a minor leave the register row unlinked. G18O is the owner confirming on
  // the phone. Needs a build with the gym pilot (--gym-pilot) and a replay, whose directory the wrapper gives as JOURNEY_STACK_DIR.
  G18E: gymLinkJourney(
    'AC07 An invited adult asks by email, is confirmed and reaches the right gym card (English)',
    'link',
    true,
    ['g18-6-ask.yaml', { module: 'gym-join-confirm' }, 'g18-7-confirmed.yaml', 'g18-3-card.yaml'],
  ),
  G18H: gymLinkJourney(
    'AC07 An invited adult asks by email, is confirmed and reaches the right gym card (Hindi)',
    'linkHindi',
    true,
    ['g18-6-ask.yaml', { module: 'gym-join-confirm' }, 'g18-7-confirmed.yaml', 'g18-3-card.yaml'],
  ),
  G18D: gymLinkJourney(
    'AC07 A declined invite leaves a working personal app and no link',
    'decline',
    false,
    ['g18-4-decline.yaml'],
    { setupMayAdvance: true },
  ),
  G18M: gymLinkJourney('AC07 A minor who asks is refused and nothing is linked', 'minor', false, [
    'g18-8-refused-ask.yaml',
  ]),
  G18O: gymLinkJourney(
    'AC07 AC23 The owner signs in by email and confirms a join request with the member’s code',
    'staffConfirm',
    true,
    ['g18-9-staff-confirm.yaml'],
    { signIn: null },
  ),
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
