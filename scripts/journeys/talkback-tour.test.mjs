import assert from 'node:assert/strict';
import { test } from 'node:test';
import { APP_ID } from './config.mjs';
import {
  centreOf,
  describeNodes,
  focusedControl,
  focusOrder,
  run,
  SYSTEM_PACKAGES,
  turnTalkBackOff,
  unnamedControls,
} from './steps/talkback-tour.mjs';

const node = (attrs, bounds, children = '') =>
  `<node ${attrs} package="${APP_ID}" bounds="[${bounds[0]},${bounds[1]}][${bounds[2]},${bounds[3]}]">${children}</node>`;
const tree = (...nodes) => `<?xml version="1.0"?><hierarchy>${nodes.join('')}</hierarchy>`;

const xml = tree(
  node('text="Train" class="android.widget.TextView" clickable="false"', [0, 2200, 200, 2300]),
  node(
    'text="" content-desc="Settings" class="android.widget.Button" clickable="true"',
    [900, 300, 1000, 400],
  ),
  node(
    'text="Workout reminder" class="android.widget.Switch" clickable="true" checkable="true" checked="true"',
    [0, 800, 1080, 900],
  ),
  node('text="Other app" class="android.widget.TextView" clickable="true"', [0, 0, 10, 10]).replace(
    APP_ID,
    'com.other',
  ),
);

test('centreOf finds a node by its exact text or description, or by a pattern, and is null when there is none', () => {
  assert.deepEqual(centreOf(xml, 'Train'), [100, 2250]);
  assert.deepEqual(centreOf(xml, 'Settings'), [950, 350]);
  assert.deepEqual(centreOf(xml, /^Workout/), [540, 850]);
  assert.equal(centreOf(xml, 'Train and more'), null);
  assert.equal(centreOf(xml, 'Nothing here'), null);
});

test('a clickable control with no text or description is listed with an empty name, and unnamedControls reports it', () => {
  const bare = tree(
    node(
      'text="" content-desc="" class="android.widget.Button" clickable="true"',
      [0, 0, 100, 100],
    ),
    node('text="Search" class="android.widget.Button" clickable="true"', [0, 200, 100, 300]),
    node('text="" class="android.view.View" clickable="false"', [0, 400, 100, 500]),
  );
  const nodes = describeNodes(bare);
  assert.deepEqual(
    nodes.map((n) => n.name),
    ['', 'Search'],
  );
  assert.deepEqual(
    unnamedControls(nodes).map((n) => n.bounds),
    [[0, 0, 100, 100]],
  );
});

test('centreOf can be limited to system packages, so a restore never taps an app that has the same words', () => {
  const mixed = tree(
    node('text="Stop" class="android.widget.Button" clickable="true"', [0, 0, 100, 100]).replace(
      APP_ID,
      'com.example.game',
    ),
    node('text="Stop" class="android.widget.Button" clickable="true"', [0, 200, 100, 300]).replace(
      APP_ID,
      'com.android.settings',
    ),
  );
  assert.deepEqual(centreOf(mixed, 'Stop', SYSTEM_PACKAGES), [50, 250]);
  assert.deepEqual(centreOf(mixed, 'Stop'), [50, 50]);
  assert.equal(
    centreOf(
      tree(node('text="Stop"', [0, 0, 10, 10]).replace(APP_ID, 'com.example.game')),
      'Stop',
      SYSTEM_PACKAGES,
    ),
    null,
  );
});

/** A fake phone for turnTalkBackOff: a script of screens (view trees), TalkBack on until "Stop" is double tapped. */
function fakePhone(screens, { stopWorks = true } = {}) {
  const taps = [];
  const calls = [];
  let on = true;
  let i = 0;
  return {
    taps,
    calls,
    adb: (...args) => {
      calls.push(args.join(' '));
      if (args.includes('enabled_accessibility_services'))
        return on ? 'com.google.android.marvin.talkback/Service' : '';
      return '';
    },
    dump: () => screens[Math.min(i++, screens.length - 1)],
    doubleTap: (at) => {
      taps.push(at);
      if (stopWorks && at[0] === 7 && at[1] === 7) on = false;
    },
  };
}
const sys = (attrs, b) => node(attrs, b).replace(APP_ID, 'com.android.settings');

test('turnTalkBackOff does the one thing each screen needs and stops once TalkBack is off', () => {
  const d = fakePhone([
    tree(sys('text="Don\'t allow" class="android.widget.Button"', [0, 0, 20, 20])),
    tree(
      sys('text="Stop TalkBack?" class="android.widget.TextView"', [0, 0, 10, 10]),
      sys('text="Stop" class="android.widget.Button"', [0, 0, 14, 14]),
    ),
  ]);
  assert.equal(turnTalkBackOff(d), true);
  assert.deepEqual(d.taps, [
    [10, 10],
    [7, 7],
  ]);
});

test('turnTalkBackOff gives up after fourteen tries and says TalkBack is still on', () => {
  const d = fakePhone(
    [tree(sys('text="Vision" class="android.widget.TextView"', [0, 0, 10, 10]))],
    { stopWorks: false },
  );
  assert.equal(turnTalkBackOff(d), false);
  assert.equal(d.taps.length, 14);
});

test('turnTalkBackOff opens Accessibility settings when no known screen is up, and ignores an app that has the words', () => {
  const d = fakePhone(
    [
      tree(
        node('text="Stop TalkBack?" class="android.widget.TextView"', [0, 0, 10, 10]).replace(
          APP_ID,
          'com.example.game',
        ),
      ),
    ],
    { stopWorks: false },
  );
  assert.equal(turnTalkBackOff(d), false);
  assert.equal(d.taps.length, 0);
  assert.ok(d.calls.some((c) => c.includes('android.settings.ACCESSIBILITY_SETTINGS')));
});

test('describeNodes lists the app nodes TalkBack would read: name, role and state, and leaves other apps and unnamed nodes out', () => {
  const nodes = describeNodes(xml);
  assert.deepEqual(
    nodes.map((n) => [n.name, n.role, n.clickable]),
    [
      ['Train', 'TextView', false],
      ['Settings', 'Button', true],
      ['Workout reminder', 'Switch', true],
    ],
  );
  assert.equal(nodes[2].checked, true);
  assert.equal(nodes[0].checked, undefined);
});

const focusTree = (focusedName) =>
  tree(
    ...['Today', 'Train', 'Food'].map((name, i) =>
      node(
        `text="${name}" class="android.widget.Button" clickable="true"${name === focusedName ? ' focused="true"' : ''}`,
        [i * 300, 2200, i * 300 + 200, 2300],
      ),
    ),
  );

test('focusedControl is the node that has focus, with its name and role', () => {
  assert.equal(focusedControl(focusTree(null)), null);
  const found = focusedControl(focusTree('Train'));
  assert.equal(found.name, 'Train');
  assert.equal(found.role, 'Button');
});

test('focusOrder presses Tab, reads the focused node each time, and stops when the first control comes round again', () => {
  const sequence = ['Today', 'Train', 'Food', 'Today', 'Train'];
  const keys = [];
  let at = 0;
  const d = {
    adb: (...args) => {
      keys.push(args.at(-1));
      return '';
    },
    dump: () => focusTree(sequence[at++]),
  };
  const order = focusOrder(d, { pauseMs: 0 });
  assert.deepEqual(
    order.map((n) => n.name),
    ['Today', 'Train', 'Food'],
  );
  assert.ok(keys.every((k) => k === 'KEYCODE_TAB'));
  assert.equal(keys.length, 4);
});

test('focusOrder gives up on a screen where Tab never focuses anything, and does not repeat a control that stays focused', () => {
  const none = { adb: () => '', dump: () => focusTree(null) };
  assert.deepEqual(focusOrder(none, { pauseMs: 0 }), []);
  const stuck = { adb: () => '', dump: () => focusTree('Food') };
  assert.deepEqual(
    focusOrder(stuck, { max: 5, pauseMs: 0 }).map((n) => n.name),
    ['Food'],
  );
});

test('an unknown TalkBack part is refused before TalkBack is touched', async () => {
  await assert.rejects(
    run({ serial: 'x', dir: '/x', args: { part: 'nope' } }),
    /unknown TalkBack part/,
  );
});
