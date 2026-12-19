import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditScreen, nameOf, parseTree, smallControls, unnamedControls } from './a11y-tree.mjs';

const node = (attrs, children = '') =>
  `<node ${Object.entries({
    clickable: 'true',
    enabled: 'true',
    package: 'com.fitlog.app.journeys',
    ...attrs,
  })
    .map(([k, v]) => `${k}="${v}"`)
    .join(' ')}>${children}</node>`;
const leaf = (text, bounds = '[0,0][200,200]') =>
  node({ text, clickable: 'false', bounds, class: 'android.widget.TextView' });
const wrap = (...children) => `<?xml version="1.0"?><hierarchy>${children.join('')}</hierarchy>`;

test('the tree keeps nesting, and a control is named by its description, its text or its children', () => {
  const tree = parseTree(
    wrap(
      node({ bounds: '[0,0][300,300]', 'content-desc': 'Log set' }),
      node({ bounds: '[0,0][300,300]' }, leaf('Add food')),
    ),
  );
  assert.equal(tree.length, 2);
  assert.equal(tree[1].children.length, 1);
  assert.equal(nameOf(tree[0]), 'Log set');
  assert.equal(nameOf(tree[1]), 'Add food');
});

test('an unnamed control is reported, a named one and a label-less container are not', () => {
  const xml = wrap(
    node({ bounds: '[0,0][300,300]' }),
    node({ bounds: '[0,300][300,600]', 'content-desc': 'Save' }),
    node({ bounds: '[0,600][300,900]', clickable: 'false' }),
  );
  assert.equal(unnamedControls(xml).length, 1);
});

test('a control under 48 dp in either direction is reported at the phone density, and a big one is not', () => {
  const xml = wrap(
    node({ bounds: '[0,0][143,300]', 'content-desc': 'narrow' }),
    node({ bounds: '[0,0][300,143]', 'content-desc': 'short' }),
    node({ bounds: '[0,0][144,144]', 'content-desc': 'exact' }),
  );
  assert.deepEqual(
    smallControls(xml, 144).map((n) => n['content-desc']),
    ['narrow', 'short'],
  );
});

test('the keyboard, the status bar and disabled or empty-sized nodes are not audited', () => {
  const xml = wrap(
    node({ bounds: '[0,0][10,10]', package: 'com.google.android.inputmethod.latin' }),
    node({ bounds: '[0,0][10,10]', package: 'com.android.systemui' }),
    node({ bounds: '[0,0][10,10]', enabled: 'false' }),
    node({ bounds: '[0,0][0,0]' }),
  );
  assert.deepEqual(auditScreen(xml), { controls: 0, problems: [] });
});

test('the audit lists each problem with what and where, and counts the controls', () => {
  const xml = wrap(
    node({ bounds: '[0,0][100,100]', class: 'android.view.ViewGroup' }),
    node({ bounds: '[0,200][400,400]', 'content-desc': 'Log set' }),
  );
  const result = auditScreen(xml);
  assert.equal(result.controls, 2);
  assert.equal(result.problems.length, 2);
  assert.match(result.problems[0], /no name: ViewGroup "" 100x100px/);
  assert.match(result.problems[1], /under 48 dp/);
});

test('a control cut off by the edge of its scrolling area is not measured by its visible part, one in the middle is', () => {
  const tree = (top, bottom) =>
    '<node scrollable="true" bounds="[0,0][1080,2000]">' +
    `<node clickable="true" enabled="true" package="x" content-desc="Discard workout" bounds="[96,${top}][984,${bottom}]"/>` +
    '</node>';
  assert.deepEqual(smallControls(tree(1975, 2000), 144), [], 'cut off at the bottom edge');
  assert.deepEqual(smallControls(tree(0, 30), 144), [], 'cut off at the top edge');
  assert.equal(
    smallControls(tree(900, 925), 144).length,
    1,
    'a small control in the middle is flagged',
  );
  assert.equal(
    smallControls(tree(1500, 1700).replace('96,', '900,'), 144).length,
    1,
    'too narrow is flagged wherever it is',
  );
});
