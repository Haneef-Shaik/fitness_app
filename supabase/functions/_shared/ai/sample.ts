// The two fixed, synthetic requests of the operator check (ai-check-v1): a meal in words and a generated picture. They hold no
// member data. The schema here is the sample's own; the meal proposal contract is AI-3's.

import type { AiRequest } from './gateway.ts';
import type { AiImage } from './provider.ts';

export type SampleKind = 'text' | 'photo';

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['items'],
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'quantity', 'unit'],
        properties: {
          name: { type: 'string' },
          quantity: { type: 'number' },
          unit: { type: 'string' },
        },
      },
    },
  },
};
const INSTRUCTIONS =
  'List each food in the input with its quantity and unit. If there is no food, return an empty list.';

function parse(value: unknown) {
  if (!Array.isArray((value as { items?: unknown } | null)?.items)) throw new Error('no items');
  return value;
}

// ---- a generated PNG at the longest edge a member photo is sent at (PRD 10.1), so its cost is a fair sample ----

const WIDTH = 2048;
const HEIGHT = 1536;

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (bytes: Uint8Array) =>
  (bytes.reduce((c, byte) => CRC[(c ^ byte) & 0xff] ^ (c >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0;

const words = (...values: number[]) => {
  const out = new Uint8Array(values.length * 4);
  values.forEach((value, i) => new DataView(out.buffer).setUint32(i * 4, value));
  return out;
};
const join = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  parts.reduce((at, part) => (out.set(part, at), at + part.length), 0);
  return out;
};
const chunk = (type: string, data: Uint8Array) => {
  const body = join([new TextEncoder().encode(type), data]);
  return join([words(data.length), body, words(crc32(body))]);
};

export async function samplePhoto(): Promise<AiImage> {
  const row = 1 + WIDTH * 3;
  const pixels = new Uint8Array(row * HEIGHT);
  for (let y = 0; y < HEIGHT; y += 1)
    for (let x = 0; x < WIDTH; x += 1) {
      const at = y * row + 1 + x * 3;
      pixels.set([(x >> 3) & 0xff, (y >> 3) & 0xff, 0x80], at);
    }
  const packed = new Response(
    new Blob([pixels]).stream().pipeThrough(new CompressionStream('deflate')),
  );
  const png = join([
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    // 8 bits a channel, truecolour, no interlace.
    chunk('IHDR', join([words(WIDTH, HEIGHT), new Uint8Array([8, 2, 0, 0, 0])])),
    chunk('IDAT', new Uint8Array(await packed.arrayBuffer())),
    chunk('IEND', new Uint8Array()),
  ]);
  let binary = '';
  for (let at = 0; at < png.length; at += 0x8000)
    binary += String.fromCharCode(...png.subarray(at, at + 0x8000));
  return { mediaType: 'image/png', data: btoa(binary) };
}

export async function sampleRequest(kind: SampleKind): Promise<Omit<AiRequest, 'dispatchId'>> {
  const shared = { instructions: INSTRUCTIONS, schema: SCHEMA, parse };
  return kind === 'text'
    ? { ...shared, kind, text: '2 eggs, 3 rotis and 200 g chicken' }
    : { ...shared, kind, image: await samplePhoto() };
}
