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
