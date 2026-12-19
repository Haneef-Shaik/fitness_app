import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { test } from 'node:test';
import { contrastRatio, decodePng, measureScreen, sameScreen, textContrasts } from './contrast.mjs';

// A solid-colour PNG with rectangles painted on it, encoded here so the decoder is tested on bytes it did not produce.
function crc(buf) {
  let c;
  let table = crc.table;
  if (!table) {
    table = crc.table = Array.from({ length: 256 }, (_, n) => {
      c = n;
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      return c >>> 0;
    });
  }
  let v = 0xffffffff;
  for (const b of buf) v = table[(v ^ b) & 0xff] ^ (v >>> 8);
  return (v ^ 0xffffffff) >>> 0;
}
const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(8 + data.length + 4);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc(body), 8 + data.length);
  return out;
};
function png(width, height, pixel, { filter = 0, colorType = 6 } = {}) {
  const bpp = colorType === 6 ? 4 : 3;
  const rows = [];
  let prev = Buffer.alloc(width * bpp);
  for (let y = 0; y < height; y += 1) {
    const raw = Buffer.alloc(width * bpp);
    for (let x = 0; x < width; x += 1) {
      const [r, g, b] = pixel(x, y);
      raw.set(colorType === 6 ? [r, g, b, 255] : [r, g, b], x * bpp);
    }
    const line = Buffer.alloc(width * bpp);
    for (let i = 0; i < raw.length; i += 1) {
      const left = i >= bpp ? raw[i - bpp] : 0;
      const up = prev[i];
      line[i] = (raw[i] - (filter === 1 ? left : filter === 2 ? up : 0) + 256) & 0xff;
    }
    rows.push(Buffer.concat([Buffer.from([filter]), line]));
    prev = raw;
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, colorType, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const WHITE = [255, 255, 255];
const GREY = [119, 119, 119];

test('the contrast ratio follows WCAG 2.x: black on white is 21, white on white is 1, #777 on white about 4.48', () => {
  assert.equal(contrastRatio([0, 0, 0], WHITE).toFixed(2), '21.00');
  assert.equal(contrastRatio(WHITE, WHITE).toFixed(2), '1.00');
  assert.equal(contrastRatio(GREY, WHITE).toFixed(2), '4.48');
  // symmetric: the order of the two colours does not matter
  assert.equal(contrastRatio(WHITE, GREY).toFixed(2), '4.48');
});

test('decodePng reads RGBA and RGB pixels through the none, sub and up filters', () => {
  for (const colorType of [6, 2]) {
    for (const filter of [0, 1, 2]) {
      const image = decodePng(
        png(4, 3, (x, y) => (x === 2 && y === 1 ? [10, 20, 30] : WHITE), { filter, colorType }),
      );
      assert.deepEqual([image.width, image.height], [4, 3]);
      assert.deepEqual(image.at(2, 1), [10, 20, 30]);
      assert.deepEqual(image.at(0, 0), WHITE);
    }
  }
});

test('decodePng refuses what it cannot read', () => {
  assert.throws(() => decodePng(Buffer.from('not a png')), /not a PNG/);
  assert.throws(() => decodePng(Buffer.alloc(0)), /not a PNG/);
});

const node = (text, [l, t, r, b], extra = '') =>
  `<node index="0" text="${text}" resource-id="" class="android.widget.TextView" package="com.fitlog.app.journeys" content-desc="" clickable="false" enabled="true" ${extra} bounds="[${l},${t}][${r},${b}]" />`;
const tree = (...nodes) =>
  `<?xml version="1.0"?><hierarchy rotation="0">${nodes.join('')}</hierarchy>`;

// A page of 100 x 60 white with grey text pixels in the first label and near-white text pixels in the second.
const page = png(100, 60, (x, y) => {
  if (y >= 5 && y < 15 && x >= 5 && x < 45 && (x + y) % 3 === 0) return GREY;
  if (y >= 35 && y < 45 && x >= 5 && x < 45 && (x + y) % 3 === 0) return [230, 230, 230];
  return WHITE;
});

test('textContrasts measures each text node against its own background and lists the lowest first', () => {
  const found = textContrasts(
    decodePng(page),
    tree(node('Readable', [5, 5, 45, 15]), node('Faint', [5, 35, 45, 45])),
  );
  assert.deepEqual(
    found.map((f) => f.text),
    ['Faint', 'Readable'],
  );
  assert.ok(found[0].ratio < 1.3, `faint ${found[0].ratio}`);
  assert.equal(found[1].ratio.toFixed(2), '4.48');
});

test('a node with no text, an empty box, or one off the screenshot is not measured', () => {
  const found = textContrasts(
    decodePng(page),
    tree(node('', [5, 5, 45, 15]), node('Empty', [5, 5, 5, 15]), node('Off', [200, 5, 300, 15])),
  );
  assert.deepEqual(found, []);
});

test('measureScreen turns ratios under 4.5 into problems and keeps the lowest ten for the evidence', () => {
  const result = measureScreen(
    'Today',
    page,
    tree(node('Readable', [5, 5, 45, 15]), node('Faint', [5, 35, 45, 45])),
  );
  assert.equal(result.name, 'Today');
  assert.equal(result.measured, 2);
  assert.equal(result.lowest[0].text, 'Faint');
  assert.equal(result.problems.length, 2);
  assert.match(result.problems[0], /Today: "Faint" has contrast 1\.\d+:1, under 4\.5:1/);
});

test('large text needs only 3:1', () => {
  const big = png(300, 120, (x, y) =>
    y >= 10 && y < 90 && x >= 10 && x < 200 && (x + y) % 3 === 0 ? [140, 140, 140] : WHITE,
  );
  const result = measureScreen('Big', big, tree(node('Heading', [10, 10, 200, 90])), {
    density: 3,
  });
  // 140 on white is about 3.4:1: fine for text this tall, a failure for body text
  assert.deepEqual(result.problems, []);
  assert.equal(result.lowest[0].large, true);
});

test('sameScreen: identical pictures match, a few moving pixels still match, a shifted layout does not, a non-picture never does', () => {
  const base = (shift) =>
    png(100, 100, (x, y) =>
      y >= 10 + shift && y < 40 + shift && x >= 10 && x < 90 ? [0, 0, 0] : WHITE,
    );
  const a = base(0);
  assert.equal(sameScreen(a, base(0)), true);
  const spec = png(100, 100, (x, y) =>
    (x === 50 && y === 50) || (x === 54 && y === 50) ? [0, 0, 0] : WHITE,
  );
  const spec2 = png(100, 100, () => WHITE);
  assert.equal(sameScreen(spec, spec2), true, 'two specks of 10000 pixels are noise');
  assert.equal(sameScreen(a, base(30)), false, 'a card 30 px lower is another screen');
  assert.equal(sameScreen(a, Buffer.from('nope')), false);
  assert.equal(
    sameScreen(
      a,
      png(50, 50, () => WHITE),
    ),
    false,
    'a different size is another screen',
  );
});
