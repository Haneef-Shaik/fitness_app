import assert from 'node:assert/strict';
import { test } from 'node:test';
import { APP_ID } from './config.mjs';
import { centreOf, SYSTEM_PACKAGES, turnTalkBackOff } from './steps/talkback-restore.mjs';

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

test('turnTalkBackOff answers the permission prompt whichever apostrophe it uses, and only in a system package', () => {
  const curly = fakePhone([
    tree(sys('text="Don\u2019t allow" class="android.widget.Button"', [0, 0, 20, 20])),
    tree(
      sys('text="Stop TalkBack?" class="android.widget.TextView"', [0, 0, 10, 10]),
      sys('text="Stop" class="android.widget.Button"', [0, 0, 14, 14]),
    ),
  ]);
  assert.equal(turnTalkBackOff(curly), true);
  assert.deepEqual(curly.taps[0], [10, 10]);
  // the same button in a game is not tapped: the restore never touches an app that is not a system screen
  const game = fakePhone(
    [
      tree(
        node('text="Don\'t allow" class="android.widget.Button"', [0, 0, 20, 20]).replace(
          APP_ID,
          'com.game',
        ),
      ),
    ],
    { stopWorks: false },
  );
  assert.equal(turnTalkBackOff(game), false);
  assert.ok(!game.taps.some((t) => t[0] === 10 && t[1] === 10));
});

test('turnTalkBackOff presses the Turn off TalkBack row and does not press a Stop with no Stop TalkBack? title', () => {
  const row = fakePhone([
    tree(sys('text="Turn off TalkBack" class="android.widget.Button"', [0, 0, 14, 14])),
  ]);
  assert.equal(turnTalkBackOff(row), true);
  assert.deepEqual(row.taps, [[7, 7]]);
  const stray = fakePhone(
    [tree(sys('text="Stop" class="android.widget.Button"', [0, 0, 14, 14]))],
    {
      stopWorks: false,
    },
  );
  assert.equal(turnTalkBackOff(stray), false);
  assert.ok(stray.taps.length === 0, 'a Stop button under no Stop TalkBack? title is not pressed');
});
