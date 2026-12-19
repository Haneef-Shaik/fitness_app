// QA-3 box 2, on the phone: what a screen reader is given. TalkBack reads the view tree that uiautomator also dumps (a focusable node's
// content description, else its own and its children's text), so the tree answers two questions without switching any accessibility
// service on: does every control have a name, and is every control at least 48 dp in both directions. Pure functions over the tree text,
// tested on recorded trees (a11y-tree.test.mjs); the runner feeds them the tree of the phone between two flows.

const TAG = /<(\/?)node\b([^>]*?)(\/?)>/g;
const ATTR = /([\w-]+)="([^"]*)"/g;
const BOUNDS = /^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/;

const decode = (text) =>
  text
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&');

/** The tree as nested nodes: attributes, bounds as numbers and children. The root is the first node. */
export function parseTree(xml) {
  const roots = [];
  const stack = [];
  for (const [, closing, attrs, selfClosing] of xml.matchAll(TAG)) {
    if (closing) {
      stack.pop();
      continue;
    }
    const node = Object.fromEntries([...attrs.matchAll(ATTR)].map(([, k, v]) => [k, decode(v)]));
    const match = BOUNDS.exec(node.bounds ?? '');
    const [left, top, right, bottom] = match ? match.slice(1).map(Number) : [0, 0, 0, 0];
    const entry = { ...node, left, top, right, bottom, children: [] };
    (stack.at(-1)?.children ?? roots).push(entry);
    if (!selfClosing) stack.push(entry);
  }
  return roots;
}

function* walk(nodes) {
  for (const node of nodes) {
    yield node;
    yield* walk(node.children);
  }
}

/** What a screen reader says for a node: its description, else its text, else its descendants' words. */
export function nameOf(node) {
  if (node['content-desc']) return node['content-desc'];
  if (node.text) return node.text;
  return node.children.map(nameOf).filter(Boolean).join(' ');
}

const IME = /inputmethod|\.ime\b|keyboard/i;
const SYSTEM = /^com\.android\.systemui$/;
const controls = (xml) =>
  [...walk(parseTree(xml))].filter(
    (node) =>
      node.clickable === 'true' &&
      node.enabled !== 'false' &&
      !IME.test(node.package ?? '') &&
      !SYSTEM.test(node.package ?? '') &&
      node.right > node.left &&
      node.bottom > node.top,
  );

/** Controls a screen reader would announce without a name. */
export function unnamedControls(xml) {
  return controls(xml).filter((node) => !nameOf(node).trim());
}

/** Controls smaller than `minPx` in either direction (48 dp at the phone's density). */
export function smallControls(xml, minPx) {
  return controls(xml).filter(
    (node) => node.right - node.left < minPx || node.bottom - node.top < minPx,
  );
}

const describe = (node) =>
  `${node.class?.split('.').at(-1) ?? 'node'} "${nameOf(node).slice(0, 40)}" ${node.right - node.left}x${node.bottom - node.top}px at [${node.left},${node.top}]`;

/** One screen's audit: problems as lines, and counts for the evidence file. */
export function auditScreen(xml, { minDp = 48, density = 3 } = {}) {
  const minPx = Math.round(minDp * density);
  const all = controls(xml);
  const unnamed = unnamedControls(xml);
  const small = smallControls(xml, minPx);
  return {
    controls: all.length,
    problems: [
      ...unnamed.map((node) => `a control has no name: ${describe(node)}`),
      ...small.map((node) => `a control is under ${minDp} dp: ${describe(node)}`),
    ],
  };
}
