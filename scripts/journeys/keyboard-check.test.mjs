import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keyboardGeometry, keyboardProblems, parseNodes } from './keyboard-check.mjs';

const node = (pkg, cls, bounds, extra = '') =>
  `<node index="0" text="" resource-id="" class="${cls}" package="${pkg}" content-desc="" ${extra} bounds="${bounds}" />`;
const tree = (...nodes) => `<?xml version='1.0'?><hierarchy>${nodes.join('')}</hierarchy>`;
const keyboard = node(
  'com.google.android.inputmethod.latin',
  'android.widget.FrameLayout',
  '[0,1500][1080,2400]',
);
const field = (bottom, focused = 'true') =>
  node(
    'com.fitlog.app.journeys',
    'android.widget.EditText',
    `[60,${bottom - 150}][1020,${bottom}]`,
    `focused="${focused}"`,
  );
const button = (bottom) =>
  `<node text="" class="android.view.ViewGroup" package="com.fitlog.app.journeys" content-desc="Log in" clickable="true" bounds="[60,${bottom - 150}][1020,${bottom}]" />`;

test('parses every node with its bounds', () => {
  const nodes = parseNodes(tree(field(900), keyboard));
  assert.equal(nodes.length, 2);
  assert.deepEqual(
    [nodes[0].left, nodes[0].top, nodes[0].right, nodes[0].bottom],
    [60, 750, 1020, 900],
  );
});

test('a focused input and a button above the keyboard are no problem', () => {
  assert.deepEqual(
    keyboardProblems(tree(field(900), button(1300), keyboard), { action: 'Log in' }),
    [],
  );
});

test('a focused input under the top of the keyboard is a problem', () => {
  const problems = keyboardProblems(tree(field(1700), keyboard));
  assert.match(problems[0], /covered by the keyboard/);
});

test('a button under the keyboard is a problem; one that is not on screen is left to the flow that scrolls to it', () => {
  assert.match(
    keyboardProblems(tree(field(900), button(1800), keyboard), { action: 'Log in' })[0],
    /"Log in" button/,
  );
  assert.deepEqual(keyboardProblems(tree(field(900), keyboard), { action: 'Log in' }), []);
});

test('no keyboard, or no focused input, is reported rather than passed', () => {
  assert.deepEqual(keyboardProblems(tree(field(900))), ['the soft keyboard is not open']);
  assert.deepEqual(keyboardProblems(tree(field(900, 'false'), keyboard)), [
    'no input has the focus',
  ]);
});

test('the geometry names where the keyboard, the input and the button are', () => {
  assert.deepEqual(
    keyboardGeometry(tree(field(900), button(1300), keyboard), { action: 'Log in' }),
    {
      keyboardTop: 1500,
      focusedBottom: 900,
      buttonBottom: 1300,
      screenBottom: 2400,
    },
  );
});
