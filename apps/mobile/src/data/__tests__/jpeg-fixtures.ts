/**
 * SC-3.exif test oracle, written apart from the production code on purpose: the JPEG fixtures under ./fixtures (synthetic
 * 64x32 pictures made with Pillow; no real person or place) and a tiny reader for what a stored file really contains.
 * Camera files: camera-o1/o3/o6 carry Exif Orientation 1, 3 and 6 plus a made-up GPS block; camera-noexif has no Exif.
 * upright-o3/o6 are what the phone's re-encoder produces for those two (Orientation applied, no Exif): 64x32 and 32x64.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export type Fixture =
  | 'camera-o1'
  | 'camera-o3'
  | 'camera-o6'
  | 'camera-noexif'
  | 'upright-o3'
  | 'upright-o6';

export const fixture = (name: Fixture): Uint8Array =>
  new Uint8Array(readFileSync(join(__dirname, 'fixtures', `${name}.jpg`)));

const FRAME = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

/** The marker byte of every segment before the scan, in order (0xe1 is an APPn block that can hold Exif). */
export function markers(bytes: Uint8Array): number[] {
  const found: number[] = [];
  let at = 2;
  while (at + 4 <= bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1]!;
    found.push(marker);
    if (marker === 0xda) break;
    at += 2 + ((bytes[at + 2]! << 8) | bytes[at + 3]!);
  }
  return found;
}

/** The picture size as stored, read from the start-of-frame segment. */
export function storedSize(bytes: Uint8Array): { width: number; height: number } {
  let at = 2;
  while (at + 9 <= bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1]!;
    if (FRAME.has(marker))
      return {
        height: (bytes[at + 5]! << 8) | bytes[at + 6]!,
        width: (bytes[at + 7]! << 8) | bytes[at + 8]!,
      };
    at += 2 + ((bytes[at + 2]! << 8) | bytes[at + 3]!);
  }
  throw new Error('no start-of-frame segment');
}

export const hasExif = (bytes: Uint8Array) => markers(bytes).includes(0xe1);
export const hasText = (bytes: Uint8Array, text: string) =>
  Buffer.from(bytes).toString('latin1').includes(text);

const u16 = (n: number, little: boolean) => (little ? [n & 0xff, n >> 8] : [n >> 8, n & 0xff]);
const u32 = (n: number, little: boolean) =>
  little
    ? [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, n >>> 24]
    : [n >>> 24, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];

export type Entry = readonly [tag: number, type: number, count: number, value: readonly number[]];
export const orientation = (value: number, little = false): Entry => [
  0x0112,
  3,
  1,
  [...u16(value, little), 0, 0],
];

interface JpegOptions {
  readonly little?: boolean;
  readonly header?: boolean;
  readonly ifdOffset?: number;
  /** Picture size written in the start-of-frame segment (the scan itself is a stub). */
  readonly width?: number;
  readonly height?: number;
  /** Bytes placed right after the start-of-image marker, before the Exif block (for example an XMP segment or fill bytes). */
  readonly before?: readonly number[];
}

/** A tiny JPEG whose Exif block holds the given IFD0 entries (tag, type, count, value as 4 raw bytes). */
export function jpegWith(
  entries: readonly Entry[],
  {
    little = false,
    header = true,
    ifdOffset = 8,
    width = 1,
    height = 1,
    before = [],
  }: JpegOptions = {},
): Uint8Array {
  const tiff = [
    ...(little ? [0x49, 0x49] : [0x4d, 0x4d]),
    ...u16(header ? 42 : 43, little),
    ...u32(ifdOffset, little),
    ...u16(entries.length, little),
    ...entries.flatMap(([tag, type, count, value]) => [
      ...u16(tag, little),
      ...u16(type, little),
      ...u32(count, little),
      ...value,
    ]),
    ...u32(0, little),
  ];
  const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const length = body.length + 2;
  return Uint8Array.from([
    ...[0xff, 0xd8],
    ...before,
    ...[0xff, 0xe1, length >> 8, length & 0xff, ...body],
    ...[0xff, 0xc0, 0, 11, 8, ...u16(height, false), ...u16(width, false), 1, 1, 0x11, 0],
    ...[0xff, 0xda, 0, 8, 1, 1, 0, 0, 0x3f, 0, 0x12, 0xff, 0xd9],
  ]);
}
