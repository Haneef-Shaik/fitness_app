import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { test } from 'node:test';
import { chunk, png } from './png-fixture.mjs';
import {
  contrastRatio,
  controlContrasts,
  decodePng,
  isLargeText,
  measureScreen,
  sameScreen,
  summariseControls,
  textContrasts,
} from './contrast.mjs';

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

test('large text: 24 to 40 dp of one line needs 3:1; a taller box is a paragraph and a shorter one is body text, both 4.5:1', () => {
  assert.equal(isLargeText(71, 3), false);
  assert.equal(isLargeText(72, 3), true);
  assert.equal(isLargeText(120, 3), true);
  assert.equal(isLargeText(121, 3), false);
  assert.equal(isLargeText(48, 2), true);
  assert.equal(isLargeText(47, 2), false);
  const grey = (h) =>
    png(300, 200, (x, y) =>
      y >= 10 && y < 10 + h && x >= 10 && x < 200 && (x + y) % 3 === 0 ? [166, 166, 166] : WHITE,
    );
  // 166 on white is about 2.4:1: under even the large-text ratio, so a single large line fails with "under 3:1"
  const single = measureScreen('Big', grey(80), tree(node('Heading', [10, 10, 200, 90])), {
    density: 3,
  });
  assert.match(single.problems[0], /under 3:1/);
  // a mid-grey of about 3.4:1 passes as a large line but fails as a 150 px tall paragraph
  const mid = (h) =>
    png(300, 200, (x, y) =>
      y >= 10 && y < 10 + h && x >= 10 && x < 200 && (x + y) % 3 === 0 ? [140, 140, 140] : WHITE,
    );
  assert.deepEqual(
    measureScreen('One', mid(80), tree(node('Heading', [10, 10, 200, 90]))).problems,
    [],
  );
  assert.match(
    measureScreen('Para', mid(150), tree(node('A long paragraph', [10, 10, 200, 160]))).problems[0],
    /under 4\.5:1/,
  );
});

test('decodePng reads the average and Paeth filters, which a real screenshot uses', () => {
  // Filtered by hand from a 3 x 2 RGB image, so the decoder is checked against bytes it did not produce.
  const pixels = [
    [
      [10, 20, 30],
      [40, 50, 60],
      [70, 80, 90],
    ],
    [
      [15, 25, 35],
      [45, 55, 65],
      [75, 85, 95],
    ],
  ];
  for (const filter of [3, 4]) {
    const rows = [];
    for (let y = 0; y < 2; y += 1) {
      const line = [];
      for (let x = 0; x < 3; x += 1)
        for (let c = 0; c < 3; c += 1) {
          const cur = pixels[y][x][c];
          const left = x > 0 ? pixels[y][x - 1][c] : 0;
          const up = y > 0 ? pixels[y - 1][x][c] : 0;
          const upLeft = x > 0 && y > 0 ? pixels[y - 1][x - 1][c] : 0;
          let predict = 0;
          if (filter === 3) predict = (left + up) >> 1;
          else {
            const p = left + up - upLeft;
            const [pa, pb, pc] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - upLeft)];
            predict = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
          }
          line.push((cur - predict + 256) & 255);
        }
      rows.push(Buffer.from([filter, ...line]));
    }
    const header = Buffer.alloc(13);
    header.writeUInt32BE(3, 0);
    header.writeUInt32BE(2, 4);
    header.set([8, 2, 0, 0, 0], 8);
    const file = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', header),
      chunk('IDAT', deflateSync(Buffer.concat(rows))),
      chunk('IEND', Buffer.alloc(0)),
    ]);
    const image = decodePng(file);
    for (let y = 0; y < 2; y += 1)
      for (let x = 0; x < 3; x += 1)
        assert.deepEqual(image.at(x, y), pixels[y][x], `filter ${filter} at ${x},${y}`);
  }
});

const control = ([l, t, r, b], name) =>
  `<node index="0" text="${name}" resource-id="" class="android.widget.Button" package="com.fitlog.app.journeys" content-desc="" clickable="true" enabled="true" bounds="[${l},${t}][${r},${b}]" />`;

test('controlContrasts measures a control by its fill or its border against the surround, lowest first, and lists borderless ones apart', () => {
  const CREAM = [255, 253, 247];
  const PALE = [238, 238, 232];
  const BORDER = [120, 120, 112];
  const LIME = [200, 255, 0];
  const image = decodePng(
    png(300, 200, (x, y) => {
      // a pale chip with no border (about 1.1:1), a bordered outline button (about 4:1), a lime filled button, and a text-only button
      if (x >= 10 && x < 110 && y >= 10 && y < 50) return PALE;
      if (x >= 10 && x < 110 && y >= 70 && y < 110)
        return x < 13 || x >= 107 || y < 73 || y >= 107 ? BORDER : CREAM;
      if (x >= 10 && x < 110 && y >= 130 && y < 170) return LIME;
      return CREAM;
    }),
  );
  const xml = tree(
    control([10, 10, 110, 50], 'Chip'),
    control([10, 70, 110, 110], 'Outline'),
    control([10, 130, 110, 170], 'Filled'),
    control([150, 10, 250, 50], 'Text only'),
  );
  const { measured, borderless } = controlContrasts(image, xml);
  assert.deepEqual(
    measured.map((m) => m.name),
    ['Chip', 'Filled', 'Outline'],
  );
  assert.ok(measured[0].ratio > 1.05 && measured[0].ratio < 1.3, `chip ${measured[0].ratio}`);
  assert.ok(measured.at(-1).ratio > 3.5, `outline ${measured.at(-1).ratio}`);
  assert.deepEqual(
    borderless.map((m) => m.name),
    ['Text only'],
  );
  // a control that is not pressable, or lies partly off the screen, is not measured
  assert.deepEqual(controlContrasts(image, tree(node('Label', [10, 10, 110, 50]))), {
    measured: [],
    borderless: [],
  });
  assert.deepEqual(
    controlContrasts(image, tree(control([250, 150, 400, 250], 'Off'))).measured,
    [],
  );
});

test('summariseControls counts, rounds, caps at ten and puts the lowest first; empty gives zeros', () => {
  const entry = (ratio) => ({ name: 'c', ratio });
  const measured = [1.234, 2.999, 3, 3.0001, 4, 5, 6, 7, 8, 9, 10, 11].map(entry);
  const summary = summariseControls({ measured, borderless: [entry(1), entry(1)] });
  assert.equal(summary.measured, 12);
  assert.equal(summary.under3, 2, '3.0 and 3.0001 are not under 3:1');
  assert.equal(summary.borderless, 2);
  assert.equal(summary.lowest.length, 10);
  assert.equal(summary.lowest[0].ratio, 1.23);
  assert.deepEqual(summariseControls({ measured: [], borderless: [] }), {
    measured: 0,
    under3: 0,
    borderless: 0,
    lowest: [],
  });
});

test('controlContrasts skips small controls, measures one flush with the screen edge, and names it from its description', () => {
  const image = decodePng(
    png(100, 100, (x, y) => (x < 100 && y < 40 ? [200, 255, 0] : [255, 253, 247])),
  );
  const named = (b, extra) =>
    `<node index="0" text="" content-desc="${extra}" class="android.widget.Button" package="x" clickable="true" bounds="[${b[0]},${b[1]}][${b[2]},${b[3]}]" />`;
  const result = controlContrasts(
    image,
    tree(
      named([0, 0, 100, 40], 'Flush with the top and sides'),
      named([10, 60, 30, 80], 'Too small'),
    ),
  );
  assert.deepEqual(
    result.measured.map((m) => m.name),
    ['Flush with the top and sides'],
  );
  assert.ok(Number.isFinite(result.measured[0].ratio) && result.measured[0].ratio > 1.1);
  assert.deepEqual(result.borderless, []);
});

// QA-3.rest attempt 3: the selected reps figure on the logger is dark text on an olive highlight that is smaller than the text node.
// The measurer took the card around the highlight as the background and the highlight as the text, and logged 5.04:1 for a real 2.0:1.
const CARD = [239, 238, 228];
const OLIVE = [85, 109, 0];
const INK = [56, 56, 51];
const selected = (fill, ink) =>
  png(120, 80, (x, y) => {
    if (x >= 40 && x < 80 && y >= 10 && y < 70) {
      // the highlight (40 x 60) inside a node of 100 x 70; the glyph is a 4 px bar with a 4 px foot
      if (x >= 58 && x < 62 && y >= 20 && y < 60) return ink;
      if (x >= 50 && x < 70 && y >= 56 && y < 60) return ink;
      return fill;
    }
    return CARD;
  });

test('text on a selection highlight smaller than its node is measured against the highlight, not the card around it', () => {
  const rows = tree(node('5', [10, 5, 110, 75], 'class="android.widget.EditText"'));
  const [found] = textContrasts(decodePng(selected(OLIVE, INK)), rows);
  assert.deepEqual(found.background_rgb, OLIVE);
  assert.deepEqual(found.text_rgb, INK);
  assert.ok(found.ratio > 1.9 && found.ratio < 2.2, `ratio ${found.ratio}`);
  const measured = measureScreen('Logger', selected(OLIVE, INK), rows);
  assert.equal(measured.problems.length, 1, 'a 2.0:1 figure is a problem');
  assert.match(measured.problems[0], /contrast 2\.0\d:1/);
  // a readable highlight is not a problem
  const pale = [220, 232, 180];
  assert.deepEqual(measureScreen('Logger', selected(pale, INK), rows).problems, []);
});

test('a solid glyph, or a big letter on the card, is not mistaken for a highlight', () => {
  // a bar 12 px wide and 60 tall alone on the card (the letter I at a large size): its box is all glyph, with nothing inside to read
  const bar = png(60, 80, (x, y) => (x >= 24 && x < 36 && y >= 10 && y < 70 ? INK : CARD));
  const [found] = textContrasts(decodePng(bar), tree(node('I', [0, 0, 60, 80])));
  assert.deepEqual(found.background_rgb, CARD);
  assert.ok(found.ratio > 8, `ratio ${found.ratio}`);
});

test('a big letter H on the card (two bars and a crossbar) is read against the card, not a fill', () => {
  const h = png(60, 80, (x, y) =>
    (x >= 14 && x < 22 && y >= 10 && y < 70) ||
    (x >= 38 && x < 46 && y >= 10 && y < 70) ||
    (x >= 22 && x < 38 && y >= 36 && y < 44)
      ? INK
      : CARD,
  );
  const [found] = textContrasts(decodePng(h), tree(node('H', [0, 0, 60, 80])));
  assert.deepEqual(found.background_rgb, CARD);
  assert.deepEqual(found.text_rgb, INK);
});

test('the highlight is found when it fills more of the node than the card does, and its blended outer pixel is not read as text', () => {
  const BLEND = [210, 213, 185];
  const big = png(80, 80, (x, y) => {
    if (x >= 4 && x < 76 && y >= 4 && y < 76) {
      if (x === 4 || x === 75 || y === 4 || y === 75) return BLEND;
      if (x >= 38 && x < 42 && y >= 14 && y < 66) return INK;
      return OLIVE;
    }
    return CARD;
  });
  const [found] = textContrasts(decodePng(big), tree(node('5', [0, 0, 80, 80])));
  assert.deepEqual(found.background_rgb, OLIVE);
  assert.deepEqual(found.text_rgb, INK);
  assert.ok(found.ratio > 1.9 && found.ratio < 2.2, `ratio ${found.ratio}`);
});

// Edge cases of the highlight finder (from the tdd-guide audit of attempt 3).
const BLEND2 = [210, 213, 185];
const base = (extra) => (x, y) => {
  if (x >= 40 && x < 80 && y >= 10 && y < 70) {
    const e = extra?.(x, y);
    if (e) return e;
    if (x >= 58 && x < 62 && y >= 20 && y < 60) return INK;
    if (x >= 50 && x < 70 && y >= 56 && y < 60) return INK;
    return OLIVE;
  }
  return CARD;
};
const rowsA = tree(node('5', [10, 5, 110, 75], 'class="android.widget.EditText"'));

test('a faint shade difference in the card (ripple, shadow) is still the card', () => {
  const shade = [CARD[0] - 6, CARD[1] - 6, CARD[2] - 6];
  const img = png(120, 80, (x, y) => (x < 40 || x >= 80 ? (x >= 95 ? shade : CARD) : base()(x, y)));
  const [f] = textContrasts(decodePng(img), rowsA);
  assert.deepEqual(f.background_rgb, OLIVE);
});

test('a highlight with rounded (blended) corners is still found', () => {
  const corner = (x, y) => ((x < 44 || x >= 76) && (y < 14 || y >= 66) ? CARD : undefined);
  const [f] = textContrasts(decodePng(png(120, 80, base(corner))), rowsA);
  assert.deepEqual(f.background_rgb, OLIVE);
});

test('left side not uniform -> not a fill', () => {
  const [f] = textContrasts(
    decodePng(
      png(
        120,
        80,
        base((x) => (x < 46 ? BLEND2 : undefined)),
      ),
    ),
    rowsA,
  );
  assert.deepEqual(f.background_rgb, CARD);
});
test('bottom side not uniform -> not a fill', () => {
  const [f] = textContrasts(
    decodePng(
      png(
        120,
        80,
        base((x, y) => (y >= 64 ? BLEND2 : undefined)),
      ),
    ),
    rowsA,
  );
  assert.deepEqual(f.background_rgb, CARD);
});

test('a narrow highlight (12 x 24) is found', () => {
  const img = png(120, 80, (x, y) => {
    if (x >= 54 && x < 66 && y >= 20 && y < 44)
      return x >= 59 && x < 61 && y >= 25 && y < 39 ? INK : OLIVE;
    return CARD;
  });
  const [f] = textContrasts(decodePng(img), tree(node('1', [10, 5, 110, 75])));
  assert.deepEqual(f.background_rgb, OLIVE);
});

test('a highlight only a little apart from the card (45 over three channels) is still found (a pale or dark-theme highlight)', () => {
  const near = [224, 223, 213]; // 15 below the card on each channel
  const img = png(120, 80, (x, y) => {
    if (x >= 40 && x < 80 && y >= 10 && y < 70)
      return x >= 58 && x < 62 && y >= 20 && y < 60 ? INK : near;
    return CARD;
  });
  const [f] = textContrasts(decodePng(img), tree(node('5', [10, 5, 110, 75])));
  assert.deepEqual(f.background_rgb, near);
});

test('dark theme: light figure on a dark highlight', () => {
  const DCARD = [30, 30, 26],
    DOL = [60, 72, 20],
    LINK = [230, 230, 220];
  const img = png(120, 80, (x, y) => {
    if (x >= 40 && x < 80 && y >= 10 && y < 70)
      return x >= 58 && x < 62 && y >= 20 && y < 60 ? LINK : DOL;
    return DCARD;
  });
  const [f] = textContrasts(decodePng(img), rowsA);
  assert.deepEqual(f.background_rgb, DOL);
  assert.ok(f.ratio > 4.5, `${f.ratio}`);
});

test('uniform node, one colour: ratio 1, no throw', () => {
  const [f] = textContrasts(decodePng(png(60, 40, () => CARD)), tree(node('x', [0, 0, 60, 40])));
  assert.equal(f.ratio, 1);
});

test('highlight with a stray pixel on its edge and a blank inside is not a fill', () => {
  const img = png(120, 80, (x, y) =>
    x >= 40 && x < 80 && y >= 10 && y < 70 ? (x === 42 && y === 12 ? INK : OLIVE) : CARD,
  );
  const [f] = textContrasts(decodePng(img), rowsA);
  assert.deepEqual(f.background_rgb, CARD);
});
