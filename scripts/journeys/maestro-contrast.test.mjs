import assert from 'node:assert/strict';
import { test } from 'node:test';
import { png } from './png-fixture.mjs';
import { hierarchyToXml, run } from './steps/maestro-contrast.mjs';
import { parseTree } from './a11y-tree.mjs';

const tree = {
  attributes: { bounds: '[0,0][100,60]', clickable: 'false', class: 'android.widget.FrameLayout' },
  children: [
    {
      attributes: {
        text: 'Log set',
        bounds: '[5,5][45,15]',
        clickable: 'true',
        class: 'android.widget.Button',
      },
      children: [],
    },
    {
      attributes: {
        accessibilityText: 'Weight "kg" & more',
        bounds: '[5,20][45,30]',
        clickable: 'false',
      },
      children: [],
    },
  ],
};

test('hierarchyToXml turns Maestro hierarchy JSON, after a log line, into the dump shape the measurers read', () => {
  const xml = hierarchyToXml(`Running on device\n${JSON.stringify(tree)}`);
  const [root] = parseTree(xml);
  assert.deepEqual([root.left, root.top, root.right, root.bottom], [0, 0, 100, 60]);
  assert.equal(root.children[0].text, 'Log set');
  assert.equal(root.children[0].clickable, 'true');
  assert.equal(root.children[1]['content-desc'], 'Weight "kg" & more');
});

test('hierarchyToXml refuses output with no tree', () => {
  assert.throws(() => hierarchyToXml('no device'), /no tree/);
  assert.throws(() => hierarchyToXml('{broken'), /JSON|Unexpected|Expected/);
});

test('run measures the screen from a screenshot and the hierarchy, and reports the text problems', async () => {
  const shot = png(100, 60, (x, y) =>
    y >= 5 && y < 15 && x >= 5 && x < 45 && (x + y) % 3 === 0 ? [238, 238, 238] : [255, 255, 255],
  );
  const dir = (await import('node:fs')).mkdtempSync((await import('node:os')).tmpdir() + '/mc-');
  const result = await run({
    serial: 'x',
    dir,
    args: { name: 'Logger' },
    deps: { screenshot: () => shot, hierarchy: async () => JSON.stringify(tree) },
  });
  assert.equal(result.stages[0].name, 'Logger');
  assert.equal(result.stages[0].settled, true);
  assert.equal(result.stages[0].source, 'maestro hierarchy');
  assert.ok(
    result.problems.some((p) => /Log set/.test(p)),
    'pale text on white is a problem',
  );
  assert.ok('controls' in result.stages[0]);
});
