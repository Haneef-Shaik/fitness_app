// Test helper: PNG files made in memory (RGB or RGBA, 8 bit), so the decoder is tested on bytes it did not produce.
import { deflateSync } from 'node:zlib';

// A solid-colour PNG with rectangles painted on it, encoded here so the decoder is tested on bytes it did not produce.
export function crc(buf) {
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
export const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(8 + data.length + 4);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc(body), 8 + data.length);
  return out;
};
export function png(width, height, pixel, { filter = 0, colorType = 6 } = {}) {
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
