/** I-05 (SC-3.exif): reads the Exif Orientation (1 to 8) of a camera JPEG so the picker knows which files need turning. */
import { readJpegOrientation, readJpegSize } from '../jpeg-orientation';
import { fixture, jpegWith, orientation } from './jpeg-fixtures';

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

describe('readJpegOrientation: segment walking', () => {
  const xmp = [0xff, 0xe1, 0, 8, 0x58, 0x4d, 0x50, 0, 0, 0]; // an XMP-like APP1 ahead of the Exif one, as cameras write
  // an APP1 that is not Exif but whose bytes after the identifier position look like a big-endian TIFF block with Orientation 6
  const lookalike = [
    0xff, 0xe1, 0, 24, 0x4e, 0x6f, 0x74, 0x45, 0x78, 0x69, 0x66, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0,
    1, 0x01, 0x12, 0, 3,
  ];

  it('finds the Exif block after another APP1 block', () => {
    expect(readJpegOrientation(jpegWith([orientation(6)], { before: xmp }))).toBe(6);
  });

  it('does not take a block for Exif by its look: the identifier decides', () => {
    expect(readJpegOrientation(jpegWith([], { before: lookalike }))).toBe(1);
  });

  it('skips fill bytes and length-less markers before the Exif block', () => {
    expect(readJpegOrientation(jpegWith([orientation(8)], { before: [0xff, 0xff, 0xff] }))).toBe(8);
    expect(readJpegOrientation(jpegWith([orientation(8)], { before: [0xff, 0x01] }))).toBe(8);
    expect(readJpegOrientation(jpegWith([orientation(8)], { before: [0xff, 0xd3] }))).toBe(8);
  });

  it('reads the size past fill bytes too', () => {
    expect(readJpegSize(jpegWith([], { before: [0xff, 0xff], width: 40, height: 30 }))).toEqual({
      width: 40,
      height: 30,
    });
  });

  it('does not read past a Exif length that is shorter than its own IFD', () => {
    const whole = jpegWith([orientation(6)]);
    const cut = Uint8Array.from(whole);
    cut[5] = 20; // the Exif segment now ends inside the IFD entry
    expect(readJpegOrientation(cut)).toBe(1);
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
