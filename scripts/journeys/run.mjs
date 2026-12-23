import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { invokedDirectly, REPO_ROOT } from '../backend/local-stack.mjs';
import { checkApk } from './apk-check.mjs';
import { build } from './build-apk.mjs';
import {
  APP_ID,
  CONTROL_PORT,
  JOURNEY_API_URL,
  JOURNEY_PORT_BLOCK,
  JOURNEY_PROJECT_ID,
  NETWORK_PROFILES,
  PROXY_PORT,
} from './config.mjs';
import { auditScreen } from './a11y-tree.mjs';
import { measureScreen, sameScreen } from './contrast.mjs';
import { fetchRecoveryDeepLink } from './recovery-link.mjs';
import { measureColdStarts } from './cold-start.mjs';
import { runColdStart } from './cold-start-run.mjs';
import {
  adb,
  adbAsync,
  attachedDevices,
  deviceLabel,
  dumpUi,
  imeTop,
  readDevice,
  screenshot,
  screenshotAsync,
} from './device.mjs';
import { keyboardGeometry, keyboardProblems } from './keyboard-check.mjs';
import { createFaultProxy } from './fault-proxy.mjs';
import { BREAKS, JOURNEYS, selectJourneys } from './journeys.mjs';
import { exitCode, junitXml, runDirectory, summarize } from './results.mjs';
import { scrubDirectory, scrubMarks, testPhoneEnv, testSecrets } from './scrub.mjs';

export { scrubMarks };
import { seeder } from './seed.mjs';
import * as stack from './stack.mjs';
import { readServer } from './verify-server.mjs';

// QA-11: the one command that runs the critical journeys on an Android release build.
//   pnpm journeys --serial <adb serial> (--build | --apk <path>) [options]
// It starts a fresh disposable replay (fitlog_qa11_replay, 586xx), builds or takes the journey release APK, starts the
// fault proxy and reverses its port to the device, installs the APK, then for each journey seeds a clean adult
// account, runs the Maestro flows and the fault steps, and checks the server copy. Results go to
// artifacts/journeys/<UTC date>/<time>Z-<device>/ (summary.json, junit.xml, the proxy log, Maestro output).
// Exit 0 only when every requested journey passed; 1 when any failed; 2 for a usage or setup error.

const USAGE = `usage: pnpm journeys --serial <serial> (--build | --apk <path>) [--abi arm64-v8a|x86_64]
  [--only AC01,AC14] [--network reference|none|direct (CS and G19T only)] [--results <dir>] [--stack-dir <running replay dir>]
  [--keep-stack] [--keep-app] [--break ui|server] [--font-scale 1..3 (a build with this text size, with --build)]
  [--gym-pilot (a build with the gym pilot on, with --build)]`;
const FLOWS = join(REPO_ROOT, 'journeys/flows');

/** QA-3.rest: no fault proxy in the path at all, the device reaches the replay's API straight (cold-start measurement only). */
export const DIRECT = 'direct';

/** The host port the device's reversed port leads to: the replay API itself when direct, else the fault proxy. */
export const reverseTarget = (options) =>
  options.network === DIRECT ? Number(new URL(JOURNEY_API_URL).port) : PROXY_PORT;

/** What a journey sees in place of the proxy when there is none: nothing to log, nothing to switch. */
export const directProxy = () => ({
  setMode: () => {},
  log: () => [],
  close: () => Promise.resolve(),
});

/** The local config that holds the fixed test number and code; read at run time so no flow or tracked file carries them. */
const readLocalConfig = () => readFileSync(join(REPO_ROOT, 'supabase/config.toml'), 'utf8');

export function parseOptions(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      serial: { type: 'string' },
      build: { type: 'boolean', default: false },
      apk: { type: 'string' },
      abi: { type: 'string', default: 'arm64-v8a' },
      only: { type: 'string' },
      network: { type: 'string', default: 'reference' },
      results: { type: 'string', default: join(REPO_ROOT, 'artifacts/journeys') },
      'stack-dir': { type: 'string' },
      'keep-stack': { type: 'boolean', default: false },
      'keep-app': { type: 'boolean', default: false },
      break: { type: 'string' },
      'font-scale': { type: 'string' },
      'gym-pilot': { type: 'boolean', default: false },
    },
    strict: true,
    allowPositionals: false,
  });
  if (!values.serial) throw new Error('--serial is required (see adb devices)');
  if (values.build === Boolean(values.apk)) throw new Error('give exactly one of --build or --apk');
  if (values.network !== DIRECT && !NETWORK_PROFILES[values.network])
    throw new Error(
      `--network must be one of ${[...Object.keys(NETWORK_PROFILES), DIRECT].join(', ')}`,
    );
  const journeys = selectJourneys(values.only);
  if (values.network === DIRECT && !(journeys.length === 1 && ['CS', 'G19T'].includes(journeys[0])))
    throw new Error(
      '--network direct has no proxy to inject faults, so only --only CS or --only G19T (timing runs) may use it',
    );
  if (values['font-scale'] && !values.build)
    throw new Error('--font-scale is baked into a build, so it needs --build');
  if (values['gym-pilot'] && !values.build)
    throw new Error('--gym-pilot is baked into a build, so it needs --build');
  if (values.break && !BREAKS.includes(values.break))
    throw new Error(`--break must be one of ${BREAKS.join(', ')}`);
  if (values.break && !journeys.includes('AC14'))
    throw new Error('--break changes AC14, so AC14 must be selected');
  const { 'gym-pilot': gymPilot, ...rest } = values;
  return { ...rest, journeys, ...(gymPilot ? { gymPilot: true } : {}) };
}

let maestro = null;
/** The Maestro command, resolved once: a JVM start per flow would block the in-process proxy. */
function maestroCommand() {
  maestro ??=
    spawnSync('maestro', ['--version'], { encoding: 'utf8', env: maestroEnv() }).status === 0
      ? 'maestro'
      : join(homedir(), '.maestro/bin/maestro');
  return maestro;
}

function maestroEnv() {
  const java = process.env.JAVA_HOME ?? '/opt/homebrew/opt/openjdk@17';
  return {
    ...process.env,
    JAVA_HOME: java,
    PATH: `${join(java, 'bin')}:${process.env.PATH}`,
    MAESTRO_CLI_NO_ANALYTICS: '1',
    MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED: 'true',
  };
}

/** Runs a command without blocking the event loop: the fault proxy serves the app from this same process. */
function runAsync(command, args, options) {
  return new Promise((resolveRun) => {
    const child = spawn(command, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    const timer = setTimeout(() => child.kill('SIGKILL'), options.timeout ?? 900_000);
    child.on('error', (error) => {
      clearTimeout(timer);
      resolveRun({ status: null, output: `${output}${error.message}` });
    });
    child.on('close', (status) => {
      clearTimeout(timer);
      resolveRun({ status, output });
    });
  });
}

/** Runs one Maestro flow, then scrubs its output folder of the password, email and device id. */
export async function runFlow(
  { serial, device, flow, account, broken, out, flowEnv = {}, secrets = {} },
  { run: execute = runAsync, scrub = scrubDirectory } = {},
) {
  const name = flow.replace(/\.yaml$/, '');
  const started = Date.now();
  const run = await execute(
    maestroCommand(),
    [
      ...['--device', serial, 'test', '-e', `APP_ID=${APP_ID}`, '-e', `EMAIL=${account.email}`],
      ...['-e', `PASSWORD=${account.password}`, '-e', `BREAK=${broken ?? 'none'}`],
      ...Object.entries(flowEnv).flatMap(([name, value]) => ['-e', `${name}=${value}`]),
      ...['--format', 'junit', '--output', join(out, `${name}.xml`)],
      ...['--test-output-dir', join(out, name), join(FLOWS, flow)],
    ],
    { env: maestroEnv(), timeout: 900_000 },
  );
  writeFileSync(join(out, `${name}.log`), run.output);
  scrub(
    out,
    {
      ...secrets,
      ...scrubMarks(flowEnv),
      [account.password]: '<password>',
      [account.email]: '<email>',
      [serial]: '<device>',
    },
    { dropLogcat: device.kind === 'phone' },
  );
  process.stdout.write(
    `    ${flow}: ${run.status === 0 ? 'passed' : `FAILED (exit ${run.status})`}\n`,
  );
  return { flow, status: run.status ?? -1, ms: Date.now() - started };
}

/** Waits until the proxy has dropped `count` set.commit replies since `from` (this journey's first log entry). */
export async function waitForLost(proxy, from, count, timeoutMs, pollMs = 250) {
  const lost = () =>
    proxy
      .log()
      .slice(from)
      .filter((entry) => entry.outcome === 'lost').length;
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (lost() >= count) return;
    await new Promise((done) => setTimeout(done, pollMs));
  }
  throw new Error(
    `the proxy dropped ${lost()} set.commit replies in ${timeoutMs} ms, expected ${count}`,
  );
}

/** Takes the account off or puts it back on the replay, as support would (profiles.status); the app learns it from the server. */
async function setAccountStatus(keys, accountId, status) {
  if (!['active', 'disabled'].includes(status))
    throw new Error('status must be active or disabled');
  await seeder(keys).call(`/rest/v1/profiles?id=eq.${accountId}`, {
    method: 'PATCH',
    admin: true,
    body: { status },
  });
}

/** The step modules are the files of scripts/journeys/steps, named by lower-case words only: a journey cannot import any other path. */
async function loadStepModule(name) {
  if (!/^[a-z0-9-]+$/.test(name)) throw new Error(`not a step module name: ${name}`);
  return import(`./steps/${name}.mjs`);
}

/** The replay's mail server is on its own port (the Supabase Inbucket port 55324 in this suite's block). */
const replayRecoveryLink = (email, since) =>
  fetchRecoveryDeepLink({
    email,
    since,
    apiUrl: JOURNEY_API_URL,
    mailUrl: `http://127.0.0.1:${Number(`${JOURNEY_PORT_BLOCK}24`)}`,
  });

const realDeps = {
  seed: (keys, id) => seeder(keys).adult(randomUUID().slice(0, 8), id.toLowerCase()),
  adb,
  adbAsync,
  screenshotAsync,
  dumpUi,
  setAccountStatus,
  checkApk,
  runFlow,
  readServer,
  readConfig: readLocalConfig,
};

/**
 * Installs the run's APK after checking the file again (build record, sha256, package inside): between installs a
 * file at the same path could have been replaced, and the adb allowlist cannot see which package an APK holds.
 */
function installChecked(serial, record, deps) {
  const again = deps.checkApk(record.apk);
  if (again.sha256 !== record.sha256)
    throw new Error(`${record.apk} changed since the run began; refusing to install it`);
  deps.adb(serial, ['install', '-r', again.apk]);
}

/**
 * A clean app before each journey. `pm clear` where the device allows it; some phones (OxygenOS and ColorOS without
 * "Disable permission monitoring") refuse it to adb with a SecurityException, so there the app is reinstalled. The
 * uninstall may fail (an earlier held install can leave the app missing); the install after it proves the app is there.
 */
export function resetApp(serial, record, deps = realDeps) {
  const answer = deps.adb(serial, ['shell', 'pm', 'clear', APP_ID], { allowFailure: true });
  if (/^Success\s*$/m.test(answer)) return 'cleared';
  deps.adb(serial, ['uninstall', APP_ID], { allowFailure: true });
  installChecked(serial, record, deps);
  return 'reinstalled';
}

/** Seeds an account, runs the journey's steps in order (stopping at the first failed flow) and checks the server. */
const STEADY_TOLERANCE = 0.0005;

export async function runJourney({ id, options, device, keys, proxy, out, apk }, deps = realDeps) {
  const journey = JOURNEYS[id];
  const started = Date.now();
  const flows = [];
  const dir = join(out, id);
  mkdirSync(dir, { recursive: true });
  const from = proxy.log().length;
  /** What the steps that are not flows did, with the time: the server checks read it (D17 needs the order of events). */
  const actions = [];
  const keyboard = [];
  const coldStarts = [];
  const screens = [];
  const contrasts = [];
  const steady = [];
  const modules = [];
  /** Shared by the module steps of one journey: a module that starts a process leaves its clean-up here. */
  const moduleState = { cleanups: [] };
  const stepProblems = [];
  const result = (extra) => ({
    id,
    title: journey.title,
    flows,
    ms: Date.now() - started,
    ...extra,
  });
  process.stdout.write(`  ${id}: ${journey.title}\n`);
  try {
    // A journey that is about text size needs the build that makes the text that size; on any other it would pass by testing nothing.
    if (journey.needsFontScale && !(Number(apk?.fontScale) >= journey.needsFontScale)) {
      const problem = `${id} needs a journey build made with --font-scale ${journey.needsFontScale} or more (this one has ${apk?.fontScale ?? 'none'})`;
      process.stdout.write(`    server: ${problem}\n`);
      return result({ problems: [problem] });
    }
    // The gym-link journeys (G18.app) are pilot screens: on a build without the pilot flag they would pass by testing nothing.
    if (journey.needsGymPilot && apk?.gymPilot !== true) {
      const problem = `${id} needs a journey build made with --gym-pilot (this one has ${apk?.gymPilot === false ? 'none' : 'no record of it'})`;
      process.stdout.write(`    server: ${problem}\n`);
      return result({ problems: [problem] });
    }
    // The check-in timing journey (G19.app) types a poster text into the probe field only a --checkin-probe build has.
    if (journey.needsCheckinProbe && apk?.checkinProbe !== true) {
      const problem = `${id} needs a journey build made with --checkin-probe (this one has ${apk?.checkinProbe === false ? 'none' : 'no record of it'})`;
      process.stdout.write(`    server: ${problem}\n`);
      return result({ problems: [problem] });
    }
    const account = await deps.seed(keys, id);
    // What `prepare` returns as `flowEnv` (the dates and ids it seeded) reaches the flows as Maestro `-e NAME=value`.
    const prepared = journey.prepare
      ? await (deps.prepare ?? journey.prepare)({ keys, account })
      : null;
    // A step module reads what the journey seeded (G19.app: the gym id its timing runs open the card of).
    moduleState.prepared = prepared;
    const configText = deps.readConfig ? deps.readConfig() : '';
    // The test phone reaches the flows as TEST_PHONE (from the config, never from a file in the repository).
    const flowEnv = { ...testPhoneEnv(configText), ...prepared?.flowEnv };
    const secrets = testSecrets(configText);
    resetApp(options.serial, apk, deps);
    const flowsStartedAt = Date.now();
    for (const step of journey.steps) {
      if (step.proxy) proxy.setMode(step.proxy);
      else if (step.waitForLost) await waitForLost(proxy, from, step.waitForLost, step.timeoutMs);
      else if (step.forceStop) deps.adb(options.serial, ['shell', 'am', 'force-stop', APP_ID]);
      else if (step.account) {
        await deps.setAccountStatus(keys, account.id, step.account);
        actions.push({ at: new Date().toISOString(), action: `account ${step.account}` });
      } else if (step.a11yTree) {
        try {
          const audit = auditScreen(deps.dumpUi(options.serial), step.a11yTree);
          screens.push({ name: step.a11yTree.name, ...audit });
          stepProblems.push(...audit.problems.map((p) => `${step.a11yTree.name}: ${p}`));
        } catch (error) {
          // A screen that cannot be read (an animation keeps it from idling) fails that screen, not the journey.
          const message = error instanceof Error ? error.message : String(error);
          screens.push({ name: step.a11yTree.name, error: message });
          stepProblems.push(`${step.a11yTree.name}: ${message}`);
        }
      } else if (step.contrast) {
        try {
          // The picture and the view tree must show the same screen: both are read again until two pictures around the tree match
          // (a card or a ring still moving makes the tree's boxes differ from the picture's pixels).
          let shot;
          let xml;
          let settled = false;
          for (let attempt = 1; attempt <= 5 && !settled; attempt += 1) {
            shot = (deps.screenshot ?? screenshot)(options.serial);
            xml = deps.dumpUi(options.serial);
            settled = sameScreen((deps.screenshot ?? screenshot)(options.serial), shot);
            if (!settled)
              await new Promise((done) => setTimeout(done, deps.contrastPauseMs ?? 1000));
          }
          const measured = measureScreen(step.contrast.name, shot, xml, {
            density: step.contrast.density ?? 3,
          });
          const file = `contrast-${step.contrast.name.replace(/[^A-Za-z0-9]+/g, '-')}.png`;
          writeFileSync(join(dir, file), shot);
          contrasts.push({ ...measured, file, settled });
          if (!settled)
            stepProblems.push(`${step.contrast.name}: the screen kept changing; no steady capture`);
          stepProblems.push(...measured.problems);
        } catch (error) {
          // A screen that cannot be read or decoded fails that screen, not the journey.
          const message = error instanceof Error ? error.message : String(error);
          contrasts.push({ name: step.contrast.name, error: message });
          stepProblems.push(`${step.contrast.name}: ${message}`);
        }
      } else if (step.steady) {
        // Reduce Motion: a screen that is still moving a second later is a loop or a long animation, which the setting should have removed.
        try {
          let shot;
          let settled = false;
          for (let attempt = 1; attempt <= 3 && !settled; attempt += 1) {
            shot = (deps.screenshot ?? screenshot)(options.serial);
            await new Promise((done) => setTimeout(done, deps.steadyPauseMs ?? 1500));
            // Near zero on purpose: a spinner or a pulsing ring is a few pixels, and only the clock of the status bar may change.
            settled = sameScreen((deps.screenshot ?? screenshot)(options.serial), shot, {
              tolerance: STEADY_TOLERANCE,
            });
          }
          const file = `steady-${step.steady.name.replace(/[^A-Za-z0-9]+/g, '-')}.png`;
          writeFileSync(join(dir, file), shot);
          steady.push({ name: step.steady.name, settled, file });
          if (!settled)
            stepProblems.push(
              `${step.steady.name}: the screen keeps moving (a loop or a long animation)`,
            );
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          steady.push({ name: step.steady.name, error: message });
          stepProblems.push(`${step.steady.name}: ${message}`);
        }
      } else if (step.module) {
        // A step that is code instead of a flow (work Maestro's plain taps cannot do): a module of scripts/journeys/steps.
        try {
          const mod = await (deps.stepModule ?? loadStepModule)(step.module);
          const { problems: found = [], ...rest } = await mod.run({
            ...{ serial: options.serial, dir, account, keys, state: moduleState },
            ...{ args: step.args ?? {}, stackDir: options['stack-dir'] },
            ...{ proxy, network: options.network },
          });
          modules.push({ name: step.module, ...rest });
          stepProblems.push(...found.map((p) => `${step.module}: ${p}`));
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          modules.push({ name: step.module, error: message });
          stepProblems.push(`${step.module}: ${message}`);
        }
      } else if (step.recoveryLink) {
        // The code in the link is a one-time secret of a replay account: it is used, never written to the results.
        const link = await (deps.recoveryLink ?? replayRecoveryLink)(account.email, flowsStartedAt);
        deps.adb(options.serial, [
          'shell',
          'am',
          'start',
          '-a',
          'android.intent.action.VIEW',
          '-d',
          link,
          '-p',
          APP_ID,
        ]);
        actions.push({ at: new Date().toISOString(), action: 'recovery link opened' });
      } else if (step.coldStart) {
        // Not blocking: the fault proxy is served by this process, and a blocked loop made the app wait out its own deadline (QA-3.rest).
        const adbOf = (args) =>
          (deps.adbAsync ?? deps.adb)(options.serial, args, { allowFailure: true });
        const { measured, trace } = await (deps.coldStartRun ?? runColdStart)({
          runs: step.coldStart.runs,
          adb: adbOf,
          screenshot: () => (deps.screenshotAsync ?? screenshot)(options.serial),
          dumpUi: () => deps.dumpUi(options.serial),
          pause: (ms) => new Promise((done) => setTimeout(done, ms)),
          save: (name, bytes) => writeFileSync(join(dir, name), bytes),
          // The app is stopped here, before the clock of a run starts: stopping it is set-up, not part of a cold start.
          settle: async () => {
            await new Promise((done) => setTimeout(done, 3000));
            await adbOf(['shell', 'am', 'force-stop', APP_ID]);
          },
          measure: deps.coldStart ?? measureColdStarts,
          appStart: () =>
            adbOf(['shell', 'am', 'start', '-W', '-n', `${APP_ID}/com.fitlog.app.MainActivity`]),
        });
        coldStarts.push({ ...measured, firstStartTrace: trace });
        if (measured.failures)
          stepProblems.push(`${measured.failures} cold start(s) never drew Today`);
        if (measured.tapFailures)
          stepProblems.push(`${measured.tapFailures} first tab tap(s) did not register`);
      } else if (step.keyboardCheck) {
        let xml;
        try {
          xml = deps.dumpUi(options.serial);
        } catch (error) {
          // One capture that cannot be read is a failed capture, not the end of the journey.
          const message = error instanceof Error ? error.message : String(error);
          keyboard.push({ name: step.keyboardCheck.name, problems: [message] });
          stepProblems.push(`${step.keyboardCheck.name}: ${message}`);
          continue;
        }
        const keyboardTop = (deps.imeTop ?? imeTop)(options.serial);
        const check = { ...step.keyboardCheck, keyboardTop };
        const found = keyboardProblems(xml, check);
        keyboard.push({
          name: step.keyboardCheck.name,
          ...keyboardGeometry(xml, check),
          problems: found,
        });
        stepProblems.push(...found.map((p) => `${step.keyboardCheck.name}: ${p}`));
      } else if (step.flow) {
        const ran = await deps.runFlow({
          ...{ serial: options.serial, device, flow: step.flow, account },
          ...{ broken: options.break, out: dir, flowEnv, secrets },
        });
        flows.push(ran);
        if (ran.status !== 0) break;
      }
    }
    proxy.setMode({ mode: 'pass' });
    const proxyLog = proxy.log().slice(from);
    const server = await deps.readServer(keys, account.id);
    writeFileSync(join(dir, 'server.json'), `${JSON.stringify(server, null, 2)}\n`);
    writeFileSync(join(dir, 'proxy-log.json'), `${JSON.stringify(proxyLog, null, 2)}\n`);
    writeFileSync(
      join(dir, 'actions.json'),
      `${JSON.stringify({ actions, keyboard, coldStarts, screens, contrasts, steady, modules }, null, 2)}\n`,
    );
    const problems = [
      ...stepProblems,
      ...(await journey.check({
        ...{ server, proxyLog, broken: options.break, actions, keyboard },
        ...{ prepared, readServerFor: (ownerId) => deps.readServer(keys, ownerId) },
      })),
    ];
    for (const problem of problems) process.stdout.write(`    server: ${problem}\n`);
    return result({ problems });
  } catch (error) {
    proxy.setMode({ mode: 'pass' });
    const message = error instanceof Error ? error.message : String(error);
    process.stdout.write(`    error: ${message}\n`);
    return result({ problems: [], error: message });
  } finally {
    // A process a module started (the account worker) never outlives its journey, whatever the journey did.
    for (const cleanup of moduleState.cleanups.splice(0).reverse()) {
      try {
        await cleanup();
      } catch (error) {
        process.stdout.write(
          `    clean-up failed: ${error instanceof Error ? error.message : error}\n`,
        );
      }
    }
  }
}

/** A fresh replay in a new temporary directory, refused if another run's replay is already up. */
function startStack(options) {
  if (options['stack-dir']) return { dir: resolve(options['stack-dir']), owned: false };
  const dir = mkdtempSync(join(tmpdir(), 'fitlog-qa11-replay-'));
  stack.create(dir);
  let running = false;
  try {
    stack.keys(dir);
    running = true;
  } catch {
    running = false;
  }
  if (running) {
    rmSync(dir, { recursive: true, force: true });
    throw new Error(
      `${JOURNEY_PROJECT_ID} is already running (another journey run?); pass --stack-dir or stop it`,
    );
  }
  process.stdout.write(`starting the journey replay (${JOURNEY_API_URL}) in ${dir}\n`);
  const replay = { dir, owned: true };
  try {
    stack.start(dir);
  } catch (error) {
    stopStack(replay, options);
    throw error;
  }
  return replay;
}

function stopStack(replay, options) {
  if (!replay?.owned || options['keep-stack']) return;
  try {
    stack.stop(replay.dir);
  } finally {
    rmSync(replay.dir, { recursive: true, force: true });
  }
}

function apkFor(options, keys, out) {
  if (options.apk) return checkApk(options.apk);
  const built = build({
    out: join(out, 'apk'),
    publishableKey: keys.publishableKey,
    abi: options.abi,
    fontScale: options['font-scale'],
    gymPilot: options.gymPilot === true,
  });
  return checkApk(built.apk);
}

/**
 * Marks the app installed before `adb install` runs: an install held by a phone prompt (Play Protect) can time out
 * here and still finish later, and the cleanup must then remove it.
 */
export function installApp(serial, record, state, deps = realDeps) {
  state.installed = true;
  installChecked(serial, record, deps);
}

/** The journey app is removed from a phone at the end (an emulator keeps it), unless --keep-app. */
export function uninstallAtEnd(state, options) {
  return state.device?.kind === 'phone' && state.installed === true && !options['keep-app'];
}

/** Everything a run started, undone once: the proxy, the reverse, the app on a phone, the replay. */
function cleanup(state, options) {
  if (state.cleaned) return Promise.resolve();
  state.cleaned = true;
  adb(options.serial, ['reverse', '--remove', `tcp:${PROXY_PORT}`], { allowFailure: true });
  if (uninstallAtEnd(state, options))
    adb(options.serial, ['uninstall', APP_ID], { allowFailure: true });
  const closing = state.proxy ? state.proxy.close() : Promise.resolve();
  stopStack(state.replay, options);
  return closing;
}

/** What one journey needs from the run: its device, the proxy, and the APK record checked at the start. */
export function journeyContext(state, { id, options, keys, out }) {
  return {
    ...{ id, options, keys, out },
    ...{ device: state.device, proxy: state.proxy },
    apk: state.apk,
  };
}

async function runAll(options, state, out) {
  state.replay = startStack(options);
  const keys = stack.keys(state.replay.dir);
  state.apk = apkFor(options, keys, out);
  if (options.network === DIRECT) state.proxy = directProxy();
  else {
    state.proxy = createFaultProxy({
      upstream: JOURNEY_API_URL,
      profile: NETWORK_PROFILES[options.network],
    });
    await state.proxy.listen(PROXY_PORT, CONTROL_PORT);
  }
  adb(options.serial, ['reverse', `tcp:${PROXY_PORT}`, `tcp:${reverseTarget(options)}`]);
  installApp(options.serial, state.apk, state);
  const results = [];
  for (const id of options.journeys)
    results.push(await runJourney(journeyContext(state, { id, options, keys, out })));
  return summarize(results);
}

function report({ options, state, summary, startedAt, out }) {
  const code = exitCode(summary, options.journeys);
  const record = {
    startedAt: startedAt.toISOString(),
    finishedAt: new Date().toISOString(),
    device: state.device,
    build: state.apk ? { ...state.apk, apk: undefined } : null,
    network: { name: options.network, ...(NETWORK_PROFILES[options.network] ?? { direct: true }) },
    broken: options.break ?? null,
    exitCode: code,
    ...summary,
  };
  writeFileSync(join(out, 'summary.json'), `${JSON.stringify(record, null, 2)}\n`);
  writeFileSync(join(out, 'junit.xml'), junitXml(summary));
  const failed = summary.failed.length ? ` (${summary.failed.join(', ')})` : '';
  process.stdout.write(
    `${code === 0 ? 'PASS' : 'FAIL'}: ${summary.passed.length} passed, ${summary.failed.length} failed${failed}; ${out}\n`,
  );
  return code;
}

export async function main(argv = process.argv.slice(2)) {
  let options;
  try {
    options = parseOptions(argv);
  } catch (error) {
    process.stderr.write(`${error.message}\n${USAGE}\n`);
    return 2;
  }
  if (!attachedDevices().includes(options.serial)) {
    process.stderr.write(`${options.serial} is not an attached, authorised device (adb devices)\n`);
    return 2;
  }
  const state = { device: readDevice(options.serial) };
  const startedAt = new Date();
  const out = runDirectory(resolve(options.results), startedAt, deviceLabel(state.device));
  mkdirSync(out, { recursive: true });
  process.stdout.write(
    `journeys ${options.journeys.join(', ')} on ${deviceLabel(state.device)}; results in ${out}\n`,
  );
  const onSignal = (signal) => {
    process.stderr.write(`\n${signal}: cleaning up\n`);
    cleanup(state, options).finally(() => process.exit(130));
  };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);
  let summary = summarize([]);
  try {
    summary = await runAll(options, state, out);
  } finally {
    await cleanup(state, options);
    process.removeListener('SIGINT', onSignal);
    process.removeListener('SIGTERM', onSignal);
  }
  return report({ options, state, summary, startedAt, out });
}

if (invokedDirectly(import.meta.url))
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      process.stderr.write(
        `journeys could not run: ${error instanceof Error ? error.message : error}\n`,
      );
      process.exitCode = 2;
    },
  );
