/** I-05 (SC-3.exif): reads the Exif Orientation (1 to 8) of a camera JPEG so the picker knows which files need turning. */
import { readJpegOrientation, readJpegSize } from '../jpeg-orientation';
import { fixture } from './jpeg-fixtures';

const u16 = (n: number, little: boolean) => (little ? [n & 0xff, n >> 8] : [n >> 8, n & 0xff]);
const u32 = (n: number, little: boolean) =>
  little
    ? [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, n >>> 24]
    : [n >>> 24, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];

type Entry = readonly [tag: number, type: number, count: number, value: readonly number[]];

/** A tiny JPEG whose Exif block holds the given IFD0 entries (tag, type, count, value as 4 raw bytes). */
function jpegWith(
  entries: readonly Entry[],
  { little = false, header = true, ifdOffset = 8 } = {},
) {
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
    0xff,
    0xd8,
    0xff,
    0xe1,
    length >> 8,
    length & 0xff,
    ...body,
    0xff,
    0xc0,
    0,
    11,
    8,
    0,
    1,
    0,
    1,
    1,
    1,
    0x11,
    0,
    0xff,
    0xda,
    0,
    8,
    1,
    1,
    0,
    0,
    0x3f,
    0,
    0x12,
    0xff,
    0xd9,
  ]);
}
const orientation = (value: number, little: boolean) =>
  [0x0112, 3, 1, [...u16(value, little), 0, 0]] satisfies Entry;

describe('readJpegOrientation', () => {
  it.each([
    ['camera-o1', 1],
    ['camera-o3', 3],
    ['camera-o6', 6],
    ['camera-noexif', 1],
  ] as const)('reads %s as Orientation %i', (name, expected) => {
    expect(readJpegOrientation(fixture(name))).toBe(expected);
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8])('reads %i in both byte orders', (value) => {
    expect(readJpegOrientation(jpegWith([orientation(value, false)]))).toBe(value);
    expect(readJpegOrientation(jpegWith([orientation(value, true)], { little: true }))).toBe(value);
  });

  it('finds the tag among other entries', () => {
    const other = [0x010f, 2, 4, [0x41, 0x42, 0x43, 0]] as const;
    expect(readJpegOrientation(jpegWith([other, orientation(8, false)]))).toBe(8);
  });

  it.each([0, 9, 255, 65535])('treats the out-of-range value %i as upright', (value) => {
    expect(readJpegOrientation(jpegWith([orientation(value, false)]))).toBe(1);
  });

  it('treats a block with no Orientation entry as upright', () => {
    expect(readJpegOrientation(jpegWith([[0x010f, 2, 4, [0x41, 0x42, 0x43, 0]]]))).toBe(1);
  });

  it('treats a wrong tag type or count as upright', () => {
    expect(readJpegOrientation(jpegWith([[0x0112, 4, 1, [0, 0, 0, 6]]]))).toBe(1);
    expect(readJpegOrientation(jpegWith([[0x0112, 3, 2, [0, 6, 0, 0]]]))).toBe(1);
  });

  it('treats a bad TIFF header or IFD offset as upright', () => {
    expect(readJpegOrientation(jpegWith([orientation(6, false)], { header: false }))).toBe(1);
    expect(readJpegOrientation(jpegWith([orientation(6, false)], { ifdOffset: 9999 }))).toBe(1);
  });

  it('treats a truncated Exif block as upright, never throws', () => {
    const whole = jpegWith([orientation(6, false)]);
    const entryEnd = 2 + 4 + 6 + 8 + 2 + 12; // the file up to the end of the Orientation entry
    for (let n = 0; n < entryEnd; n += 1) expect(readJpegOrientation(whole.subarray(0, n))).toBe(1);
    expect(readJpegOrientation(whole.subarray(0, entryEnd))).toBe(6);
  });

  it('treats a non-JPEG and an empty file as upright', () => {
    expect(readJpegOrientation(new Uint8Array())).toBe(1);
    expect(readJpegOrientation(Uint8Array.from([0x89, 0x50, 0x4e, 0x47]))).toBe(1);
  });

  it('reads only the Exif block, not a lookalike in another segment', () => {
    const xmp = Uint8Array.from([
      0xff, 0xd8, 0xff, 0xe1, 0, 8, 0x58, 0x4d, 0x50, 0, 0, 0, 0xff, 0xd9,
    ]);
    expect(readJpegOrientation(xmp)).toBe(1);
  });
});

describe('readJpegSize', () => {
  it('reads the stored width and height of the fixtures', () => {
    expect(readJpegSize(fixture('camera-o6'))).toEqual({ width: 64, height: 32 });
    expect(readJpegSize(fixture('upright-o6'))).toEqual({ width: 32, height: 64 });
  });

  it('gives null for no JPEG, no frame before the scan, or a cut-off frame', () => {
    expect(readJpegSize(Uint8Array.from([1, 2, 3]))).toBeNull();
    expect(readJpegSize(Uint8Array.from([0xff, 0xd8, 0xff, 0xda, 0, 2, 0xff, 0xd9]))).toBeNull();
    expect(readJpegSize(fixture('camera-o6').subarray(0, 4))).toBeNull();
    const cut = fixture('camera-noexif');
    const frame = cut.findIndex((b, i) => b === 0xff && cut[i + 1] === 0xc0);
    expect(readJpegSize(cut.subarray(0, frame + 6))).toBeNull();
    expect(readJpegSize(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 1, 0, 0]))).toBeNull();
  });
});
