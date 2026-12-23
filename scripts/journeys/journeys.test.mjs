import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { JOURNEYS } from './journeys.mjs';

// The wiring of the journeys: which flow runs, which choice is made and which check judges it. None of this runs on a phone in CI, so a
// swapped choice or a check replaced by `() => []` would only show on the phone. These tests pin it.
const FLOWS = join(import.meta.dirname, '../../journeys/flows');
const modules = (id) => JOURNEYS[id].steps.filter((s) => s.module);
const flows = (id) => JOURNEYS[id].steps.filter((s) => s.flow).map((s) => s.flow);

test('every flow a journey names exists in journeys/flows', () => {
  for (const [id, journey] of Object.entries(JOURNEYS))
    for (const step of journey.steps)
      if (step.flow)
        assert.ok(existsSync(join(FLOWS, step.flow)), `${id}: ${step.flow} is missing`);
});

test('the two AC29 journeys are each judged by their own end state', () => {
  // the check receives the server read; a fixture where the strongest set is live is right for Keep server and wrong for the correction
  const fixture = (deleted) => ({
    server: {
      sessions: [1, 2, 3].map((n) => ({
        id: `s${n}`,
        status: n === 3 ? 'in_progress' : 'completed',
        started_at: `2026-12-1${n}T12:00:00Z`,
        deleted_at: null,
      })),
      sets: [
        ['a', 's1', 10, 50],
        ['b', 's1', 6, 100, deleted],
        ['c', 's2', 10, 40, null, 'warmup'],
        ['d', 's2', 8, 80],
        ['e', 's2', 8, 80],
        ['f', 's2', 8, 80],
        ['g', 's3', 5, 60],
      ].map(([id, session_id, reps, load_kg, deleted_at = null, set_type = 'working']) => ({
        id,
        session_id,
        reps,
        load_kg,
        deleted_at,
        set_type,
      })),
    },
  });
  assert.deepEqual(JOURNEYS.CK.check(fixture(null)), []);
  assert.notDeepEqual(JOURNEYS.CK.check(fixture('2026-12-19T01:00:00Z')), []);
  assert.deepEqual(JOURNEYS.CC.check(fixture('2026-12-19T01:00:00Z')), []);
  assert.notDeepEqual(JOURNEYS.CC.check(fixture(null)), []);
});

test('CK and CC run the same steps in the order offline edit, second client, reconnect, review', () => {
  assert.deepEqual(JOURNEYS.CK.steps, JOURNEYS.CC.steps);
  assert.ok(JOURNEYS.CK.onRequest && JOURNEYS.CC.onRequest);
  assert.deepEqual(flows('CK'), [
    'ac29-1-open-editor.yaml',
    'ac29-2-remove-offline.yaml',
    'ac29-3-review.yaml',
  ]);
  const second = modules('CK').map((s) => s.module);
  assert.deepEqual(second, ['second-client']);
  const order = JOURNEYS.CK.steps.map((s) => s.flow ?? s.module ?? s.proxy?.mode);
  // offline for the phone's edit, the second client while it is offline, online again before the review
  assert.deepEqual(order, [
    'pass',
    'ac29-1-open-editor.yaml',
    'offline',
    'ac29-2-remove-offline.yaml',
    'second-client',
    'pass',
    'ac29-3-review.yaml',
  ]);
});

test('WK kills the worker in the middle of each job, in order, and checks what is left at the end', () => {
  const steps = modules('WK').map(
    (s) => `${s.args.action}:${s.args.name ?? ''}:${s.args.kind ?? ''}`,
  );
  const at = (what) => steps.indexOf(what);
  for (const what of [
    'start:export-1:',
    'kill:export-1:export',
    'finish:export-2:export',
    'backdate::',
    'start:erase-1:',
    'kill:erase-1:erasure',
    'finish:erase-2:erasure',
    'gone::',
  ])
    assert.ok(at(what) >= 0, `WK has no ${what}`);
  assert.ok(at('start:export-1:') < at('kill:export-1:export'));
  assert.ok(at('kill:export-1:export') < at('finish:export-2:export'));
  assert.ok(at('finish:export-2:export') < at('backdate::'));
  assert.ok(at('backdate::') < at('start:erase-1:'));
  assert.ok(at('start:erase-1:') < at('kill:erase-1:erasure'));
  assert.ok(at('kill:erase-1:erasure') < at('finish:erase-2:erasure'));
  assert.ok(at('finish:erase-2:erasure') < at('gone::'));
  // a job killed in the middle is claimed again: two claims each
  for (const s of modules('WK').filter((m) => m.args.action === 'finish'))
    assert.equal(s.args.attempts, 2);
  assert.ok(JOURNEYS.WK.onRequest);
});

test('SN and PERM are judged by the real checks, not by a pass-through', () => {
  assert.notDeepEqual(JOURNEYS.SN.check({ server: { sessions: [], sets: [] } }), []);
  assert.notDeepEqual(
    JOURNEYS.PERM.check({ server: { sessions: [], sets: [], mealItems: [] } }),
    [],
  );
});

test('the Reduce Motion journey looks at each screen twice and the contrast journey starts signed out', () => {
  const steady = JOURNEYS.RM.steps.filter((s) => s.steady).map((s) => s.steady.name);
  assert.deepEqual(steady, ['Settings', 'Today', 'Food', 'Progress']);
  const contrasts = JOURNEYS.CT.steps.filter((s) => s.contrast).map((s) => s.contrast.name);
  assert.deepEqual(contrasts.slice(0, 2), ['Welcome', 'Log in']);
});

test('no journey drives TalkBack (owner decision 20 Dec 2026), and the phone wrapper has no mode that turns it on', async () => {
  for (const [id, journey] of Object.entries(JOURNEYS))
    for (const step of journey.steps)
      assert.ok(!/talkback/i.test(step.module ?? ''), `${id} drives TalkBack`);
  const { readFileSync } = await import('node:fs');
  const wrapper = readFileSync(
    join(import.meta.dirname, '../../docs/evidence/QA-3.rest/tools/device-settings.sh'),
    'utf8',
  );
  assert.ok(!/^\s*talkback\)/m.test(wrapper), 'device-settings.sh still has a talkback mode');
});

test('CL measures the live logger through Maestro and is judged by nothing having been logged', () => {
  assert.deepEqual(flows('CL'), ['cs-1-sign-in.yaml', 'ct-2-logger.yaml']);
  assert.deepEqual(
    modules('CL').map((s) => [s.module, s.args.name]),
    [['maestro-contrast', 'Logger']],
  );
  assert.equal(JOURNEYS.CL.onRequest, true);
  assert.deepEqual(JOURNEYS.CL.check({ server: { sets: [] } }), []);
  assert.notDeepEqual(JOURNEYS.CL.check({ server: { sets: [{ id: 'a' }] } }), []);
});

// G18.app and G18.join (AC07): the gym-link journeys. Each is on request and needs the gym pilot build. Members sign in by email and are
// confirmed by the gym; G18O is the owner's side of the confirmation. No journey signs in by mobile number (OD23-PH).
const EMAIL_IN = 'g18-1-email-sign-in.yaml';
const G18 = {
  G18E: EMAIL_IN,
  G18H: EMAIL_IN,
  G18D: EMAIL_IN,
  G18M: EMAIL_IN,
  G18O: 'g18-9-staff-confirm.yaml',
};
const moduleSteps = (id) =>
  JOURNEYS[id].steps.map((step) => step.flow ?? step.module).filter(Boolean);

test('the gym-link journeys are on request, need the gym pilot build and each signs in by its own route first', () => {
  for (const [id, signIn] of Object.entries(G18)) {
    assert.ok(JOURNEYS[id], `${id} is missing`);
    assert.equal(JOURNEYS[id].onRequest, true, `${id} must not join the default suite`);
    assert.equal(JOURNEYS[id].needsGymPilot, true, `${id} needs the gym pilot build`);
    assert.equal(typeof JOURNEYS[id].prepare, 'function');
    assert.equal(flows(id)[0], signIn, id);
    for (const flow of flows(id))
      assert.ok(existsSync(new URL(`../../journeys/flows/${flow}`, import.meta.url)), flow);
  }
});

test('the email member asks, the gym confirms, and the member checks again and opens the card, in English and in Hindi', () => {
  assert.deepEqual(moduleSteps('G18E'), moduleSteps('G18H'));
  assert.deepEqual(moduleSteps('G18E'), [
    EMAIL_IN,
    'g18-6-ask.yaml',
    'gym-join-confirm',
    'g18-7-confirmed.yaml',
    'g18-3-card.yaml',
  ]);
  assert.ok(existsSync(new URL('./steps/gym-join-confirm.mjs', import.meta.url)));
});

test('each journey is judged by its own end state: linked for the joins and the staff confirmation, not linked for decline and minor', async () => {
  const seen = [];
  const prepared = { check: async (want) => (seen.push(want), []) };
  for (const id of Object.keys(G18)) await JOURNEYS[id].check({ prepared, server: {} });
  assert.deepEqual(seen, [
    { expectLinked: true },
    { expectLinked: true },
    { expectLinked: false, setupMayAdvance: true },
    { expectLinked: false },
    { expectLinked: true },
  ]);
  const failing = { check: async () => ['the register row was linked'] };
  assert.deepEqual(await JOURNEYS.G18M.check({ prepared: failing, server: {} }), [
    'the register row was linked',
  ]);
});

test('the refusal journeys show the right refusal, and the decline journey returns to the setup step', () => {
  assert.deepEqual(flows('G18D').slice(1), ['g18-4-decline.yaml']);
  assert.deepEqual(flows('G18M').slice(1), ['g18-8-refused-ask.yaml']);
  assert.equal(flows('G18O').length, 1);
});

test('AP7 runs only when asked: it needs the phone to reach Open Food Facts', () => {
  assert.equal(JOURNEYS.AP7.onRequest, true);
  assert.deepEqual(
    JOURNEYS.AP7.steps.filter((step) => step.flow).map((step) => step.flow),
    ['ap7-1-permission.yaml', 'ap7-2-product.yaml', 'ap7-3-unknown.yaml'],
  );
});

test('the G19.app check-in journeys need the pilot and probe builds, and each is judged by its own want', async () => {
  for (const id of ['G19A', 'G19B', 'G19C', 'G19T', 'G19O']) {
    assert.equal(JOURNEYS[id].needsGymPilot, true, id);
    assert.equal(JOURNEYS[id].needsCheckinProbe, true, id);
    assert.equal(JOURNEYS[id].onRequest, true, id);
  }
  const seen = [];
  const prepared = { check: (want) => (seen.push(want), []) };
  for (const id of ['G19A', 'G19B', 'G19T', 'G19O']) JOURNEYS[id].check({ prepared });
  assert.deepEqual(seen, [
    { count: 1 },
    { count: 1, minDelayMs: 12_000 },
    { count: null },
    { count: 1, minDelayMs: 12_000 },
  ]);
});

test('each G19.app check-in journey joins by the email sign-in and the gym’s confirmation before the card', () => {
  for (const id of ['G19A', 'G19B', 'G19C', 'G19T', 'G19O'])
    assert.deepEqual(
      moduleSteps(id).slice(0, 5),
      [EMAIL_IN, 'g18-6-ask.yaml', 'gym-join-confirm', 'g18-7-confirmed.yaml', 'g19-1-card.yaml'],
      id,
    );
});

test('the offline cold start journey does the start and the check-in offline, waits, and only then lets the network back', () => {
  const steps = JOURNEYS.G19O.steps;
  const offline = steps.findIndex((s) => s.module === 'g19-offline');
  const wait = steps.findIndex((s) => s.module === 'pause');
  const back = steps.findLastIndex((s) => s.proxy?.mode === 'pass');
  assert.ok(offline > 0 && offline < wait && wait < back);
});

test('the offline check-in journey goes offline before it scans, waits, and only then lets the network back', () => {
  const steps = JOURNEYS.G19B.steps;
  const at = (match) => steps.findIndex((s) => match(s));
  const offline = at((s) => s.proxy?.mode === 'offline');
  const scan = at((s) => s.flow === 'g19-2-checkin.yaml');
  const wait = at((s) => s.module === 'pause');
  const back = steps.findLastIndex((s) => s.proxy?.mode === 'pass');
  assert.ok(offline > 0 && offline < scan && scan < wait && wait < back);
  assert.ok(steps[wait].args.ms >= 12_000, 'the wait is longer than the delay the judge asks for');
});

test('the timing journey makes at least 30 check-ins and 30 cold starts unless a trial run lowers it', async () => {
  const { g19Runs } = await import('./journeys.mjs');
  assert.equal(g19Runs({}), 30);
  assert.equal(g19Runs({ JOURNEY_G19_RUNS: '4' }), 4);
  assert.equal(g19Runs({ JOURNEY_G19_RUNS: '0' }), 30);
  assert.deepEqual(
    modules('G19T')
      .filter((s) => s.module === 'g19-timing')
      .map((s) => Object.keys(s.args)[0]),
    ['coldCards', 'checkins'],
  );
});

test('AP-6 reads offline only between turning airplane mode on and checking it held, with the proxy refusing', () => {
  const steps = JOURNEYS.OFF.steps.map(
    (s) => s.flow ?? s.proxy?.mode ?? (s.module ? `${s.module}:${s.args.set}` : 'stop'),
  );
  assert.deepEqual(steps, [
    'pass',
    'off-1-sign-in.yaml',
    'offline',
    'stop',
    'airplane:on',
    'off-2-offline-reads.yaml',
    'airplane:check',
    'airplane:off',
    'pass',
  ]);
  assert.ok(JOURNEYS.OFF.onRequest);
});

test('AP-6 writes nothing: the server holds what was seeded and no more', () => {
  const server = {
    sessions: [1, 2, 3].map((n) => ({ id: `s${n}` })),
    // The names verify-server.mjs's reader returns: meals are `mealItems`.
    mealItems: [1, 2].map((n) => ({ id: `m${n}` })),
  };
  assert.deepEqual(JOURNEYS.OFF.check({ server }), []);
  const more = { ...server, mealItems: [...server.mealItems, { id: 'm3' }] };
  assert.notDeepEqual(JOURNEYS.OFF.check({ server: more }), []);
});
