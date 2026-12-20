import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
  assert.throws(() => hierarchyToXml('{broken'), /no tree/);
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

const page = png(100, 60, () => [255, 255, 255]);
const other = png(100, 60, (x, y) => (x < 50 ? [0, 0, 0] : [255, 255, 255]));
const withDir = async (body) => {
  const dir = mkdtempSync(join(tmpdir(), 'mc-'));
  try {
    return await body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

test('a screen that never settles is a problem, after five reads', () =>
  withDir(async (dir) => {
    let reads = 0;
    let shots = 0;
    const result = await run({
      serial: 'x',
      dir,
      args: { name: 'Logger' },
      deps: {
        screenshot: () => (shots++ % 2 ? other : page),
        hierarchy: async () => (reads++, JSON.stringify(tree)),
        pause: async () => undefined,
      },
    });
    assert.equal(reads, 5);
    assert.equal(result.stages[0].settled, false);
    assert.ok(result.problems.some((p) => /kept changing/.test(p)));
  }));

test('a screen that settles on the third read stops there, and the picture is saved under a safe name', () =>
  withDir(async (dir) => {
    let reads = 0;
    let shots = 0;
    const result = await run({
      serial: 'x',
      dir,
      args: { name: 'Log set / kg' },
      deps: {
        // attempts 1 and 2 differ between their two pictures; attempt 3 matches
        screenshot: () => (shots++ < 4 ? (shots % 2 ? page : other) : page),
        hierarchy: async () => (reads++, JSON.stringify(tree)),
        pause: async () => undefined,
      },
    });
    assert.equal(reads, 3);
    assert.equal(result.stages[0].settled, true);
    const file = join(dir, 'contrast-Log-set-kg.png');
    assert.ok(existsSync(file));
    assert.ok(readFileSync(file).equals(page));
  }));

test('a failing hierarchy read rejects, and hierarchyToXml copes with a node with no attributes or children, hint text and boolean clickable', async () => {
  await assert.rejects(
    run({
      serial: 'x',
      dir: tmpdir(),
      deps: {
        screenshot: () => page,
        hierarchy: async () => {
          throw new Error('no device');
        },
      },
    }),
    /no device/,
  );
  const xml = hierarchyToXml(
    'log {not json}\n' +
      JSON.stringify({
        attributes: { bounds: '[0,0][9,9]' },
        children: [{}, { attributes: { hintText: 'a<b>', clickable: true, bounds: '[1,1][5,5]' } }],
      }) +
      '\ntrailer',
  );
  const [root] = parseTree(xml);
  assert.equal(root.children[1].text, 'a<b>');
  assert.equal(root.children[1].clickable, 'true');
});
