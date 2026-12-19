import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  keyboardGeometry,
  keyboardProblems,
  keyboardTopOf,
  parseNodes,
} from './keyboard-check.mjs';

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

test('a dump of every window gives the keyboard window top, not the top of the input method root view inside it', () => {
  const xml =
    '<displays><display id="0">' +
    '<window type="TYPE_INPUT_METHOD" bounds="[0,1515][1080,2412]"><hierarchy>' +
    '<node package="com.google.android.inputmethod.latin" bounds="[0,110][1080,2412]"/></hierarchy></window>' +
    '<window type="TYPE_APPLICATION" bounds="[0,0][1080,2412]"><hierarchy>' +
    '<node package="com.fitlog.app.journeys" class="android.widget.EditText" focused="true" bounds="[48,1104][1032,1275]"/>' +
    '<node package="com.fitlog.app.journeys" content-desc="Log in" clickable="true" bounds="[48,1900][1032,2068]"/>' +
    '</hierarchy></window></display></displays>';
  assert.equal(keyboardTopOf(xml), 1515);
  assert.deepEqual(keyboardGeometry(xml, { action: 'Log in' }).keyboardTop, 1515);
  const found = keyboardProblems(xml, { action: 'Log in' });
  assert.equal(found.length, 1);
  assert.match(found[0], /"Log in" button \(bottom 2068\) is covered by the keyboard \(top 1515\)/);
  assert.equal(
    keyboardTopOf('<node package="com.fitlog.app.journeys" bounds="[0,0][1080,2412]"/>'),
    null,
  );
});

test('a keyboard top read from the window manager wins over the dump', () => {
  const xml =
    '<node package="com.fitlog.app.journeys" class="android.widget.EditText" focused="true" bounds="[48,1104][1032,1275]"/>';
  assert.deepEqual(keyboardProblems(xml, { keyboardTop: 1428 }), []);
  assert.match(
    keyboardProblems(xml, { keyboardTop: 1200 }).join(),
    /covered by the keyboard \(top 1200\)/,
  );
  assert.deepEqual(keyboardProblems(xml, { keyboardTop: null }), ['the soft keyboard is not open']);
  assert.equal(keyboardGeometry(xml, { keyboardTop: 1428 }).keyboardTop, 1428);
});

test('the input check ignores a button under the keyboard; the action check needs the button on screen and above it', () => {
  const tree = (buttonBottom) =>
    '<node package="x" class="android.widget.EditText" focused="true" bounds="[48,1000][1032,1100]"/>' +
    (buttonBottom
      ? `<node package="x" content-desc="Log in" clickable="true" bounds="[48,${buttonBottom - 168}][1032,${buttonBottom}]"/>`
      : '');
  const base = { action: 'Log in', keyboardTop: 1500 };
  assert.deepEqual(keyboardProblems(tree(2000), { ...base, check: 'input' }), []);
  assert.match(
    keyboardProblems(tree(2000), { ...base, check: 'action' }).join(),
    /"Log in" button \(bottom 2000\) is covered/,
  );
  assert.deepEqual(keyboardProblems(tree(1400), { ...base, check: 'action' }), []);
  assert.match(
    keyboardProblems(tree(null), { ...base, check: 'action' }).join(),
    /not on screen with the keyboard open/,
  );
  assert.deepEqual(keyboardProblems(tree(null), { ...base, check: 'input' }), []);
  // The action check does not need a focused input (it may have scrolled out of view).
  assert.deepEqual(
    keyboardProblems(
      '<node package="x" content-desc="Log in" clickable="true" bounds="[0,1200][900,1368]"/>',
      {
        ...base,
        check: 'action',
      },
    ),
    [],
  );
});
