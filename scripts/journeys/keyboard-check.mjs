// QA-3: is the soft keyboard covering the focused input or the action button? Reads uiautomator's view tree: the keyboard is the
// window of an input-method package, the focused input is the node with focused="true". Pure functions, so they are tested on
// recorded trees (keyboard-check.test.mjs); the runner feeds them the tree of the phone between two flows.

const NODE = /<node\b([^>]*?)\/?>/g;
const ATTR = /([\w-]+)="([^"]*)"/g;
const BOUNDS = /^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/;
const IME = /inputmethod|\.ime\b|keyboard/i;

/** Every node of the tree: its attributes and its bounds as numbers. */
export function parseNodes(xml) {
  const nodes = [];
  for (const [, attrs] of xml.matchAll(NODE)) {
    const node = Object.fromEntries([...attrs.matchAll(ATTR)].map(([, k, v]) => [k, v]));
    const match = BOUNDS.exec(node.bounds ?? '');
    if (!match) continue;
    const [left, top, right, bottom] = match.slice(1).map(Number);
    nodes.push({ ...node, left, top, right, bottom });
  }
  return nodes;
}

/**
 * Where the keyboard's top edge is, or null when it is not on screen. A dump of every window names the keyboard's window
 * (TYPE_INPUT_METHOD) with its own bounds, which is the keyboard itself; the input method's root view inside it is as tall as the
 * whole screen. A dump without windows has only the nodes of the keyboard package, which is the fallback. `known` is the keyboard's
 * top read from the window manager's own insets (see `imeTop` in device.mjs), which wins when given.
 */
export function keyboardTopOf(xml, nodes = parseNodes(xml), known = null) {
  if (known !== null && known !== undefined) return known;
  const windows = [...xml.matchAll(/<window\b([^>]*)>/g)]
    .map(([, attrs]) => Object.fromEntries([...attrs.matchAll(ATTR)].map(([, k, v]) => [k, v])))
    .filter((w) => w.type === 'TYPE_INPUT_METHOD' && BOUNDS.test(w.bounds ?? ''))
    .map((w) => Number(BOUNDS.exec(w.bounds)[2]));
  if (windows.length) return Math.min(...windows);
  const keyboard = nodes.filter((n) => IME.test(n.package ?? ''));
  return keyboard.length ? Math.min(...keyboard.map((n) => n.top)) : null;
}

const labelOf = (node) => node['content-desc'] || node.text || '';

/**
 * The problems with how the keyboard sits on the screen: it is open and the focused input is wholly above it (`check: 'input'`),
 * and, after the screen has been scrolled with the keyboard still open, the action button is wholly above it (`check: 'action'`;
 * `both` is the two together). A button under the keyboard before that scroll is only reachable by scrolling, so it is not a
 * problem by itself: the second capture is the proof that it can be reached without closing the keyboard.
 */
export function keyboardProblems(xml, { action, keyboardTop, check = 'both' } = {}) {
  const nodes = parseNodes(xml);
  const top = keyboardTopOf(xml, nodes, keyboardTop);
  if (top === null) return ['the soft keyboard is not open'];
  const problems = [];
  const app = nodes.filter((n) => !IME.test(n.package ?? ''));
  if (check !== 'action') {
    const focused = app.find((n) => n.focused === 'true' && /EditText/.test(n.class ?? ''));
    if (!focused) problems.push('no input has the focus');
    else if (focused.bottom > top)
      problems.push(
        `the focused input (bottom ${focused.bottom}) is covered by the keyboard (top ${top})`,
      );
    else if (focused.top >= top)
      problems.push('the focused input is below the top of the keyboard');
  }
  if (action && check !== 'input') {
    const button = app.find((n) => labelOf(n) === action && n.clickable === 'true');
    if (!button && check === 'action')
      problems.push(`the "${action}" button is not on screen with the keyboard open`);
    else if (button && button.bottom > top)
      problems.push(
        `the "${action}" button (bottom ${button.bottom}) is covered by the keyboard (top ${top})`,
      );
  }
  return problems;
}

/** What a capture of the check records: where the keyboard, the input and the button are, in pixels. */
export function keyboardGeometry(xml, { action, keyboardTop: known } = {}) {
  const nodes = parseNodes(xml);
  const keyboardTop = keyboardTopOf(xml, nodes, known);
  const app = nodes.filter((n) => !IME.test(n.package ?? ''));
  const focused = app.find((n) => n.focused === 'true' && /EditText/.test(n.class ?? ''));
  const button = action
    ? app.find((n) => labelOf(n) === action && n.clickable === 'true')
    : undefined;
  return {
    keyboardTop,
    focusedBottom: focused?.bottom ?? null,
    buttonBottom: button?.bottom ?? null,
    screenBottom: Math.max(...nodes.map((n) => n.bottom), 0),
  };
}
