import assert from 'node:assert/strict';
import { test } from 'node:test';
import { APP_ID } from './config.mjs';
import { centreOf, describeNodes } from './steps/talkback-tour.mjs';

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
