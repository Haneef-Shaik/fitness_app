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

const labelOf = (node) => node['content-desc'] || node.text || '';

/**
 * The problems with how the keyboard sits on the screen: none when it is open, the focused input is wholly above it, and the
 * action button is either wholly above it or can be scrolled to (not on screen is reported separately: the flow that follows
 * scrolls to it and taps it, and that is the proof it is reachable).
 */
export function keyboardProblems(xml, { action } = {}) {
  const nodes = parseNodes(xml);
  const keyboard = nodes.filter((n) => IME.test(n.package ?? ''));
  if (keyboard.length === 0) return ['the soft keyboard is not open'];
  const top = Math.min(...keyboard.map((n) => n.top));
  const problems = [];
  const app = nodes.filter((n) => !IME.test(n.package ?? ''));
  const focused = app.find((n) => n.focused === 'true' && /EditText/.test(n.class ?? ''));
  if (!focused) problems.push('no input has the focus');
  else if (focused.bottom > top)
    problems.push(
      `the focused input (bottom ${focused.bottom}) is covered by the keyboard (top ${top})`,
    );
  else if (focused.top >= top) problems.push('the focused input is below the top of the keyboard');
  if (action) {
    const button = app.find((n) => labelOf(n) === action && n.clickable === 'true');
    if (button && button.bottom > top)
      problems.push(
        `the "${action}" button (bottom ${button.bottom}) is covered by the keyboard (top ${top})`,
      );
  }
  return problems;
}

/** What a capture of the check records: where the keyboard, the input and the button are, in pixels. */
export function keyboardGeometry(xml, { action } = {}) {
  const nodes = parseNodes(xml);
  const keyboard = nodes.filter((n) => IME.test(n.package ?? ''));
  const app = nodes.filter((n) => !IME.test(n.package ?? ''));
  const focused = app.find((n) => n.focused === 'true' && /EditText/.test(n.class ?? ''));
  const button = action
    ? app.find((n) => labelOf(n) === action && n.clickable === 'true')
    : undefined;
  return {
    keyboardTop: keyboard.length ? Math.min(...keyboard.map((n) => n.top)) : null,
    focusedBottom: focused?.bottom ?? null,
    buttonBottom: button?.bottom ?? null,
    screenBottom: Math.max(...nodes.map((n) => n.bottom), 0),
  };
}
