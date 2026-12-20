// QA-3.rest box 2, daylight contrast: the contrast of the text on a light-theme capture, measured from the phone's own screenshot and
// view tree. For each text node the background is the most common colour inside its bounds and the text colour is the pixel furthest
// from it (anti-aliasing blends the edges of a glyph with the background, so the furthest pixel is the nearest to the true text colour).
// Ratios are WCAG 2.x. Text 24 dp (72 px at 3x) or taller counts as large text and needs 3:1; the rest needs 4.5:1.
import { inflateSync } from 'node:zlib';
import { parseTree } from './a11y-tree.mjs';

const channel = (v) => {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const luminance = ([r, g, b]) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);

/** WCAG 2.x contrast ratio of two [r, g, b] colours, 1 to 21. */
export function contrastRatio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** A PNG (8-bit RGB or RGBA, not interlaced: what `screencap -p` writes) as `{ width, height, at(x, y) }`. */
export function decodePng(bytes) {
  if (bytes.length < 8 || !bytes.subarray(0, 8).equals(SIGNATURE)) throw new Error('not a PNG');
  let width = 0;
  let height = 0;
  let colorType = 0;
  const data = [];
  for (let at = 8; at + 8 <= bytes.length; ) {
    const length = bytes.readUInt32BE(at);
    const type = bytes.toString('latin1', at + 4, at + 8);
    const body = bytes.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      colorType = body[9];
      if (body[8] !== 8 || ![2, 6].includes(colorType) || body[12] !== 0)
        throw new Error('unsupported PNG (need 8-bit RGB or RGBA, not interlaced)');
    } else if (type === 'IDAT') data.push(body);
    at += 12 + length;
  }
  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const raw = inflateSync(Buffer.concat(data));
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i += 1) {
      const left = i >= bpp ? pixels[y * stride + i - bpp] : 0;
      const up = y > 0 ? pixels[(y - 1) * stride + i] : 0;
      const upLeft = y > 0 && i >= bpp ? pixels[(y - 1) * stride + i - bpp] : 0;
      let add = 0;
      if (filter === 1) add = left;
      else if (filter === 2) add = up;
      else if (filter === 3) add = (left + up) >> 1;
      else if (filter === 4) {
        const p = left + up - upLeft;
        const [pa, pb, pc] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - upLeft)];
        add = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
      }
      pixels[y * stride + i] = (line[i] + add) & 0xff;
    }
  }
  return {
    width,
    height,
    at: (x, y) => {
      const o = y * stride + x * bpp;
      return [pixels[o], pixels[o + 1], pixels[o + 2]];
    },
  };
}

const key = ([r, g, b]) => (r << 16) | (g << 8) | b;
const LARGE_PX = 72;
/**
 * Large text is 24 dp or more tall and one line. The tree has no font size, so a box between 24 dp and 40 dp high counts as one line of
 * large text; a taller box holds several lines (a paragraph) and is held to the body ratio.
 */
export const isLargeText = (heightPx, density = 3) =>
  heightPx >= 24 * density && heightPx <= 40 * density;

const RING_PX = 4;
const mostCommon = (counts) => {
  const [colour] = [...counts].sort((a, b) => b[1] - a[1])[0];
  return [(colour >> 16) & 255, (colour >> 8) & 255, colour & 255];
};
const tally = (image, boxes) => {
  const counts = new Map();
  for (const [l, t, r, b] of boxes)
    for (let y = Math.max(0, t); y < Math.min(image.height, b); y += 1)
      for (let x = Math.max(0, l); x < Math.min(image.width, r); x += 1) {
        const k = key(image.at(x, y));
        counts.set(k, (counts.get(k) ?? 0) + 1);
      }
  return counts;
};

const FILL_EDGE_SHARE = 0.9;
const EDGE_INSET = 2;
const differs = (a, b) =>
  Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) > 24;

/**
 * A highlight or fill that is smaller than the text node (the selected figure of the logger: dark text on a selection highlight, the
 * highlight a box inside a node whose own background is the card): the box round everything that is not the node's background, when
 * that box's whole edge is one colour and its inside holds something else (the glyphs). Text on it is measured against that colour.
 * A glyph on its own (a big "I") has no edge of another colour and nothing inside it to read, so it is not taken for a fill.
 */
function fillInside(image, [left, top, right, bottom], bg) {
  let [l, t, r, b] = [right, bottom, left, top];
  for (let y = top; y < bottom; y += 1)
    for (let x = left; x < right; x += 1)
      if (differs(image.at(x, y), bg)) {
        l = Math.min(l, x);
        t = Math.min(t, y);
        r = Math.max(r, x + 1);
        b = Math.max(b, y + 1);
      }
  // A box that reaches the node's own edge is the node's background seen from the other side, not a fill inside it.
  if (r - l < 8 || b - t < 8 || l <= left || t <= top || r >= right || b >= bottom) return null;
  // The ring is taken two pixels in from the box: the outermost pixels of a highlight are blended with what is around it.
  const edge = new Map();
  let edgePixels = 0;
  const onEdge = (x, y) => {
    const k = key(image.at(x, y));
    edge.set(k, (edge.get(k) ?? 0) + 1);
    edgePixels += 1;
  };
  const [il, it, ir, ib] = [l + EDGE_INSET, t + EDGE_INSET, r - EDGE_INSET, b - EDGE_INSET];
  if (ir - il < 4 || ib - it < 4) return null;
  for (let x = il; x < ir; x += 1) (onEdge(x, it), onEdge(x, ib - 1));
  for (let y = it + 1; y < ib - 1; y += 1) (onEdge(il, y), onEdge(ir - 1, y));
  const [fillKey, share] = [...edge].sort((a, c) => c[1] - a[1])[0];
  if (share / edgePixels < FILL_EDGE_SHARE) return null;
  const fill = [(fillKey >> 16) & 255, (fillKey >> 8) & 255, fillKey & 255];
  if (!differs(fill, bg)) return null;
  for (let y = it + 1; y < ib - 1; y += 1)
    for (let x = il + 1; x < ir - 1; x += 1)
      if (differs(image.at(x, y), fill)) return { fill, box: [il, it, ir, ib] };
  return null;
}

/** The text nodes of a view tree with the contrast of their text against their background, lowest first. */
export function textContrasts(image, xml) {
  const found = [];
  const visit = (nodes) => {
    for (const n of nodes) {
      const text = (n.text || '').trim();
      const left = Math.max(0, n.left);
      const top = Math.max(0, n.top);
      const right = Math.min(image.width, n.right);
      const bottom = Math.min(image.height, n.bottom);
      if (text && right - left >= 2 && bottom - top >= 2) {
        let counts = tally(image, [[left, top, right, bottom]]);
        let bg = mostCommon(counts);
        // The node's two commonest colours can each be the card round a highlight (the highlight may fill more of the node than the card).
        const ranked = [...counts].sort((a, c) => c[1] - a[1]).slice(0, 2);
        for (const [k] of ranked) {
          const inside = fillInside(
            image,
            [left, top, right, bottom],
            [(k >> 16) & 255, (k >> 8) & 255, k & 255],
          );
          if (inside) {
            // the text sits on a fill smaller than its node: read only the fill's box, against the fill's colour
            counts = tally(image, [inside.box]);
            bg = inside.fill;
            break;
          }
        }
        let best = { ratio: 1, colour: bg };
        for (const [k] of counts) {
          const colour = [(k >> 16) & 255, (k >> 8) & 255, k & 255];
          const ratio = contrastRatio(colour, bg);
          if (ratio > best.ratio) best = { ratio, colour };
        }
        found.push({
          text,
          ratio: best.ratio,
          large: isLargeText(bottom - top, LARGE_PX / 24),
          text_rgb: best.colour,
          background_rgb: bg,
          bounds: [left, top, right, bottom],
        });
      }
      visit(n.children);
    }
  };
  visit(parseTree(xml));
  return found.sort((a, b) => a.ratio - b.ratio);
}

/**
 * WCAG 1.4.11, the visible edge of each pressable control against what lies around it: the control's fill against the surround
 * (a ring just outside its box), and its border (the colour furthest from the surround in a thin band on the box's edge). The better of
 * the two is the control's ratio. A control with neither (a text-only button) has no edge to measure and is listed as `borderless`,
 * never as a pass. Lowest first.
 */
export function controlContrasts(image, xml, { minPx = 24 } = {}) {
  const measured = [];
  const borderless = [];
  const visit = (nodes) => {
    for (const n of nodes) {
      const [l, t, r, b] = [n.left, n.top, n.right, n.bottom];
      if (
        n.clickable === 'true' &&
        r - l >= minPx &&
        b - t >= minPx &&
        l >= 0 &&
        t >= 0 &&
        r <= image.width &&
        b <= image.height
      ) {
        const name = (n.text || n['content-desc'] || '').trim().slice(0, 40);
        const ring = [
          [l - RING_PX, t - RING_PX, r + RING_PX, t],
          [l - RING_PX, b, r + RING_PX, b + RING_PX],
          [l - RING_PX, t, l, b],
          [r, t, r + RING_PX, b],
        ];
        const band = [
          [l, t, r, t + RING_PX],
          [l, b - RING_PX, r, b],
          [l, t, l + RING_PX, b],
          [r - RING_PX, t, r, b],
        ];
        const around = tally(image, ring);
        if (around.size) {
          const surround = mostCommon(around);
          const inner = tally(image, [[l + RING_PX, t + RING_PX, r - RING_PX, b - RING_PX]]);
          const fill = inner.size ? mostCommon(inner) : surround;
          let border = surround;
          for (const [k] of tally(image, band)) {
            const colour = [(k >> 16) & 255, (k >> 8) & 255, k & 255];
            if (contrastRatio(colour, surround) > contrastRatio(border, surround)) border = colour;
          }
          const ratio = Math.max(contrastRatio(fill, surround), contrastRatio(border, surround));
          const entry = {
            name,
            ratio,
            fill_rgb: fill,
            border_rgb: border,
            surround_rgb: surround,
            bounds: [l, t, r, b],
          };
          (ratio < 1.05 ? borderless : measured).push(entry);
        }
      }
      visit(n.children);
    }
  };
  visit(parseTree(xml));
  return { measured: measured.sort((a, b) => a.ratio - b.ratio), borderless };
}

/** The ten lowest control ratios and how many pressable controls have no visible edge. */
export function summariseControls({ measured, borderless }) {
  return {
    measured: measured.length,
    under3: measured.filter((m) => m.ratio < 3).length,
    borderless: borderless.length,
    lowest: measured.slice(0, 10).map((m) => ({ ...m, ratio: Number(m.ratio.toFixed(2)) })),
  };
}

/** One captured screen: the problems (text under its WCAG AA ratio) and the ten lowest ratios for the evidence file. */
export function measureScreen(name, pngBytes, xml, { density = 3 } = {}) {
  const image = decodePng(pngBytes);
  const found = textContrasts(image, xml).map((f) => ({
    ...f,
    large: isLargeText(f.bounds[3] - f.bounds[1], density),
  }));
  const problems = found
    .filter((f) => f.ratio < (f.large ? 3 : 4.5))
    .map(
      (f) =>
        `${name}: "${f.text.slice(0, 40)}" has contrast ${f.ratio.toFixed(2)}:1, under ${f.large ? 3 : 4.5}:1`,
    );
  return {
    name,
    measured: found.length,
    lowest: found.slice(0, 10).map((f) => ({ ...f, ratio: Number(f.ratio.toFixed(2)) })),
    // Non-text contrast (WCAG 1.4.11) is evidence, not a failing check: it is listed for the accessibility audit to judge.
    controls: summariseControls(controlContrasts(image, xml)),
    problems,
  };
}

/**
 * Whether two pictures show the same screen: at most `tolerance` of a grid of sampled pixels differ. An element that keeps moving
 * (a progress ring) changes a few pixels in every picture and must not stop a steady screen from being measured; a card still sliding in
 * changes a great many.
 */
export function sameScreen(a, b, { tolerance = 0.01, step = 6 } = {}) {
  if (a.equals(b)) return true;
  let first;
  let second;
  try {
    first = decodePng(a);
    second = decodePng(b);
  } catch {
    return false;
  }
  if (first.width !== second.width || first.height !== second.height) return false;
  let sampled = 0;
  let different = 0;
  for (let y = 0; y < first.height; y += step)
    for (let x = 0; x < first.width; x += step) {
      sampled += 1;
      const [p, q] = [first.at(x, y), second.at(x, y)];
      if (Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) + Math.abs(p[2] - q[2]) > 24)
        different += 1;
    }
  return different / sampled <= tolerance;
}
