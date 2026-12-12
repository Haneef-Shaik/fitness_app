import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  checkImage,
  MAX_CHECK_BYTES,
} from '../../supabase/functions/personal-image-url-v1/image-check.ts';

// The Edge Function's media check (MB-6), run under Node: the signature must match the reserved type and no Exif or XMP
// (where GPS location lives) may be embedded. scripts/backend/verify-photos.mjs proves it through the real finalize.

const bytes = (...parts) =>
  Buffer.concat(
    parts.map((p) => (typeof p === 'string' ? Buffer.from(p, 'latin1') : Buffer.from(p))),
  );
const u16 = (n) => [n >> 8, n & 0xff];
const u32 = (n) => [(n >>> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
const segment = (marker, payload) => bytes([0xff, marker, ...u16(payload.length + 2)], payload);
const SOF0 = segment(0xc0, bytes([8, 0, 1, 0, 1, 1, 1, 0x11, 0]));
const jpeg = (...segments) =>
  bytes(
    [0xff, 0xd8],
    ...segments,
    SOF0,
    segment(0xda, bytes([1, 1, 0, 0, 0x3f, 0])),
    Buffer.alloc(64, 0xab),
    [0xff, 0xd9],
  );
const JFIF = segment(0xe0, bytes('JFIF\0', [1, 1, 0, 0, 1, 0, 1, 0, 0]));
const chunk = (type, data) => bytes(u32(data.length), type, data, [0, 0, 0, 0]);
const png = (...chunks) =>
  bytes(
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    chunk('IHDR', Buffer.alloc(13, 1)),
    ...chunks,
    chunk('IDAT', Buffer.alloc(20, 7)),
    chunk('IEND', Buffer.alloc(0)),
  );
const box = (type, data) => bytes(u32(data.length + 8), type, data);
const heic = (meta, brand = 'heic') =>
  bytes(
    box('ftyp', bytes(brand, [0, 0, 0, 0], 'mif1heic')),
    box('meta', meta),
    box('mdat', Buffer.alloc(40, 3)),
  );

test('a plain JPEG, PNG and HEIC of the reserved type pass', () => {
  assert.deepEqual(checkImage(jpeg(JFIF), 'image/jpeg'), { ok: true });
  assert.deepEqual(
    checkImage(jpeg(JFIF, segment(0xe2, bytes('ICC_PROFILE\0', Buffer.alloc(100)))), 'image/jpeg'),
    { ok: true },
  );
  assert.deepEqual(
    checkImage(png(chunk('pHYs', Buffer.alloc(9, 1)), chunk('sRGB', bytes([0]))), 'image/png'),
    { ok: true },
  );
  assert.deepEqual(
    checkImage(jpeg(JFIF, segment(0xee, bytes('Adobe\0', Buffer.alloc(6)))), 'image/jpeg'),
    { ok: true },
  );
  assert.deepEqual(checkImage(heic(bytes('hdlr pict iinf infe hvc1')), 'image/heic'), { ok: true });
  assert.deepEqual(checkImage(heic(bytes('iinf infe hvc1'), 'mif1'), 'image/heic'), { ok: true });
});

test('Exif or XMP metadata, where GPS lives, is refused in every format', () => {
  const exif = bytes('Exif\0\0', 'MM\0*', Buffer.alloc(40, 0)); // a TIFF header that would carry the GPS IFD
  assert.deepEqual(checkImage(jpeg(JFIF, segment(0xe1, exif)), 'image/jpeg'), {
    ok: false,
    reason: 'metadata',
  });
  assert.deepEqual(
    checkImage(
      jpeg(segment(0xe1, bytes('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta/>'))),
      'image/jpeg',
    ),
    { ok: false, reason: 'metadata' },
  );
  assert.deepEqual(checkImage(jpeg(JFIF, segment(0xed, bytes('Photoshop 3.0\0'))), 'image/jpeg'), {
    ok: false,
    reason: 'metadata',
  });
  assert.deepEqual(checkImage(png(chunk('eXIf', exif)), 'image/png'), {
    ok: false,
    reason: 'metadata',
  });
  assert.deepEqual(
    checkImage(png(chunk('iTXt', bytes('XML:com.adobe.xmp\0\0\0\0\0<x/>'))), 'image/png'),
    { ok: false, reason: 'metadata' },
  );
  assert.deepEqual(
    checkImage(png(chunk('zTXt', bytes('Raw profile type exif\0\0x'))), 'image/png'),
    { ok: false, reason: 'metadata' },
  );
  assert.deepEqual(checkImage(heic(bytes('iinf infe Exif')), 'image/heic'), {
    ok: false,
    reason: 'metadata',
  });
  assert.deepEqual(checkImage(heic(bytes('iinf infe mime application/rdf+xml')), 'image/heic'), {
    ok: false,
    reason: 'metadata',
  });
});

test('a file that is not the reserved type, or not an image, is refused by its signature', () => {
  assert.deepEqual(checkImage(png(), 'image/jpeg'), { ok: false, reason: 'signature' });
  assert.deepEqual(checkImage(jpeg(JFIF), 'image/png'), { ok: false, reason: 'signature' });
  assert.deepEqual(checkImage(heic(bytes('x'), 'avif'), 'image/heic'), {
    ok: false,
    reason: 'signature',
  });
  assert.deepEqual(checkImage(bytes('GIF89a', Buffer.alloc(40)), 'image/jpeg'), {
    ok: false,
    reason: 'signature',
  });
  assert.deepEqual(checkImage(jpeg(JFIF), 'image/gif'), { ok: false, reason: 'signature' });
  assert.deepEqual(checkImage(Buffer.alloc(0), 'image/png'), { ok: false, reason: 'signature' });
});

test('a header that is cut off or malformed before the image data is refused, never passed', () => {
  assert.deepEqual(
    checkImage(bytes([0xff, 0xd8, 0xff, 0xe0], Buffer.alloc(100, 0xab)), 'image/jpeg'),
    { ok: false, reason: 'unreadable' },
  );
  assert.deepEqual(
    checkImage(bytes([0xff, 0xd8], segment(0xe0, bytes('JFIF\0', Buffer.alloc(5)))), 'image/jpeg'),
    {
      ok: false,
      reason: 'unreadable',
    },
  );
  assert.deepEqual(checkImage(bytes([0xff, 0xd8, 0xff, 0xe0, 0, 1]), 'image/jpeg'), {
    ok: false,
    reason: 'unreadable',
  });
  assert.deepEqual(checkImage(png(chunk('IHDR', Buffer.alloc(13))).subarray(0, 20), 'image/png'), {
    ok: false,
    reason: 'unreadable',
  });
  assert.deepEqual(
    checkImage(bytes(box('ftyp', bytes('heic', [0, 0, 0, 0])), u32(4), 'meta'), 'image/heic'),
    { ok: false, reason: 'unreadable' },
  );
  assert.deepEqual(
    checkImage(
      bytes(box('ftyp', bytes('heic', [0, 0, 0, 0])), u32(100000), 'meta', Buffer.alloc(10)),
      'image/heic',
    ),
    { ok: false, reason: 'unreadable' },
  );
  assert.equal(MAX_CHECK_BYTES, 5_242_881);
});

test('the whole file is walked: metadata after the image data, between scans or past the first 256 KiB is refused', () => {
  const xmp = bytes('XML:com.adobe.xmp\0\0\0\0\0<x:xmpmeta/>');
  const exif = bytes('Exif\0\0', 'MM\0*', Buffer.alloc(40, 0));
  const pngAfter = (...late) =>
    bytes(
      [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
      chunk('IHDR', Buffer.alloc(13, 1)),
      chunk('IDAT', Buffer.alloc(20, 7)),
      ...late,
      chunk('IEND', Buffer.alloc(0)),
    );
  assert.deepEqual(checkImage(pngAfter(chunk('iTXt', xmp)), 'image/png'), {
    ok: false,
    reason: 'metadata',
  });
  assert.deepEqual(checkImage(pngAfter(chunk('eXIf', exif)), 'image/png'), {
    ok: false,
    reason: 'metadata',
  });
  assert.deepEqual(checkImage(pngAfter(chunk('IDAT', Buffer.alloc(9, 2))), 'image/png'), {
    ok: true,
  });
  // A progressive JPEG: Exif in a segment between two scans.
  const scan = bytes(
    segment(0xda, bytes([1, 1, 0, 0, 0x3f, 0])),
    [0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56],
  );
  const progressive = (...between) =>
    bytes([0xff, 0xd8], JFIF, SOF0, scan, ...between, scan, [0xff, 0xd9]);
  assert.deepEqual(checkImage(progressive(segment(0xc4, Buffer.alloc(20, 1))), 'image/jpeg'), {
    ok: true,
  });
  assert.deepEqual(checkImage(progressive(segment(0xe1, exif)), 'image/jpeg'), {
    ok: false,
    reason: 'metadata',
  });
  assert.deepEqual(
    checkImage(
      jpeg(JFIF, segment(0xe1, bytes('http://ns.adobe.com/xmp/extension/\0', Buffer.alloc(40)))),
      'image/jpeg',
    ),
    { ok: false, reason: 'metadata' },
  );
  // Five 60 KiB APP2 ICC segments (300 KiB) before the Exif: past any fixed head window.
  const padding = Array.from({ length: 5 }, () =>
    segment(0xe2, bytes('ICC_PROFILE\0', Buffer.alloc(60_000, 0x20))),
  );
  assert.deepEqual(checkImage(jpeg(JFIF, ...padding), 'image/jpeg'), { ok: true });
  assert.deepEqual(checkImage(jpeg(JFIF, ...padding, segment(0xe1, exif)), 'image/jpeg'), {
    ok: false,
    reason: 'metadata',
  });
  const uuidXmp = box('uuid', bytes(Buffer.alloc(16, 0xbe), '<x:xmpmeta>application/rdf+xml'));
  assert.deepEqual(checkImage(bytes(heic(bytes('iinf infe hvc1')), uuidXmp), 'image/heic'), {
    ok: false,
    reason: 'metadata',
  });
});

test('a file that is cut off, overruns its own structure, or carries bytes after its end is refused', () => {
  const clean = jpeg(JFIF);
  assert.deepEqual(checkImage(clean.subarray(0, clean.length - 2), 'image/jpeg'), {
    ok: false,
    reason: 'unreadable',
  });
  assert.deepEqual(checkImage(bytes(clean, 'Exif\0\0trailer'), 'image/jpeg'), {
    ok: false,
    reason: 'unreadable',
  });
  const image = png();
  assert.deepEqual(checkImage(image.subarray(0, image.length - 12), 'image/png'), {
    ok: false,
    reason: 'unreadable',
  });
  assert.deepEqual(checkImage(bytes(image, 'tail'), 'image/png'), {
    ok: false,
    reason: 'unreadable',
  });
  assert.deepEqual(
    checkImage(bytes(image.subarray(0, 33), u32(9999), 'IDAT', Buffer.alloc(8)), 'image/png'),
    {
      ok: false,
      reason: 'unreadable',
    },
  );
  const photo = heic(bytes('iinf infe hvc1'));
  assert.deepEqual(checkImage(photo.subarray(0, photo.length - 4), 'image/heic'), {
    ok: false,
    reason: 'unreadable',
  });
  assert.deepEqual(
    checkImage(
      bytes(box('ftyp', bytes('heic', [0, 0, 0, 0])), box('mdat', Buffer.alloc(8))),
      'image/heic',
    ),
    { ok: false, reason: 'unreadable' },
  );
});

test('only known image parts are allowed: text chunks, unknown chunks, comments and other application segments are refused', () => {
  for (const extra of [
    chunk('tEXt', bytes('Software\0FitLog')),
    chunk('zTXt', bytes('Raw profile type APP1\0\0x')),
    chunk('zTXt', bytes('Raw profile type iptc\0\0x')),
    chunk('caBX', Buffer.alloc(10)),
    chunk('zxIf', Buffer.alloc(10)),
  ])
    assert.deepEqual(checkImage(png(extra), 'image/png'), { ok: false, reason: 'metadata' });
  for (const extra of [
    segment(0xe1, bytes('Exif\0', Buffer.alloc(20))), // an Exif header in a lenient form
    segment(0xe1, bytes('MM\0*', Buffer.alloc(20))),
    segment(0xe2, bytes('MPF\0', Buffer.alloc(20))),
    segment(0xe3, Buffer.alloc(20)),
    segment(0xef, Buffer.alloc(20)),
    segment(0xfe, bytes('GPS 51.5N 0.1W')),
    segment(0xe0, bytes('AVI1', Buffer.alloc(10))),
  ])
    assert.deepEqual(checkImage(jpeg(JFIF, extra), 'image/jpeg'), {
      ok: false,
      reason: 'metadata',
    });
  assert.deepEqual(
    checkImage(jpeg(segment(0xe0, bytes('JFXX\0', Buffer.alloc(4)))), 'image/jpeg'),
    { ok: true },
  );
});

test('real container forms pass: 64-bit and to-the-end HEIF boxes', () => {
  const ftyp = box('ftyp', bytes('heic', [0, 0, 0, 0], 'mif1heic'));
  const meta = box('meta', bytes('iinf infe hvc1'));
  const data = Buffer.alloc(40, 3);
  const large = bytes(u32(1), 'mdat', u32(0), u32(16 + data.length), data); // as Apple's encoder writes mdat
  assert.deepEqual(checkImage(bytes(ftyp, meta, large), 'image/heic'), { ok: true });
  assert.deepEqual(checkImage(bytes(ftyp, meta, u32(0), 'mdat', data), 'image/heic'), { ok: true });
  assert.deepEqual(
    checkImage(bytes(ftyp, meta, u32(1), 'mdat', u32(0), u32(9999), data), 'image/heic'),
    { ok: false, reason: 'unreadable' },
  );
  assert.deepEqual(checkImage(bytes(ftyp, meta, u32(1), 'mdat', u32(0)), 'image/heic'), {
    ok: false,
    reason: 'unreadable',
  });
});

test('only picture structure is accepted: a frame and a scan are required, unknown markers and orphan Exif are refused', () => {
  const scanOnly = bytes(
    [0xff, 0xd8],
    JFIF,
    segment(0xda, bytes([1, 1, 0, 0, 0x3f, 0])),
    Buffer.alloc(8, 0xab),
    [0xff, 0xd9],
  );
  assert.deepEqual(checkImage(scanOnly, 'image/jpeg'), { ok: false, reason: 'unreadable' });
  assert.deepEqual(checkImage(bytes([0xff, 0xd8], JFIF, [0xff, 0xd9]), 'image/jpeg'), {
    ok: false,
    reason: 'unreadable',
  });
  assert.deepEqual(checkImage(bytes([0xff, 0xd8], JFIF, SOF0, [0xff, 0xd9]), 'image/jpeg'), {
    ok: false,
    reason: 'unreadable',
  });
  const exif = bytes('Exif\0\0', 'MM\0*', Buffer.alloc(40, 0));
  for (const marker of [0xf1, 0xfd, 0x02, 0xc8])
    assert.deepEqual(checkImage(jpeg(JFIF, segment(marker, exif)), 'image/jpeg'), {
      ok: false,
      reason: 'metadata',
    });
  assert.deepEqual(
    checkImage(
      jpeg(JFIF, segment(0xdb, Buffer.alloc(65, 1)), segment(0xdd, bytes([0, 4]))),
      'image/jpeg',
    ),
    { ok: true },
  );
  const noHeader = bytes(
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    chunk('IDAT', Buffer.alloc(20, 7)),
    chunk('IHDR', Buffer.alloc(13, 1)),
    chunk('IEND', Buffer.alloc(0)),
  );
  assert.deepEqual(checkImage(noHeader, 'image/png'), { ok: false, reason: 'unreadable' });
  const ftyp = box('ftyp', bytes('heic', [0, 0, 0, 0], 'mif1heic'));
  const meta = box('meta', bytes('iinf infe hvc1'));
  for (const left of [
    bytes('Exif\0\0MM\0*', Buffer.alloc(20)),
    bytes('Exif\0\0II*\0', Buffer.alloc(20)),
    bytes('<x:xmpmeta'),
  ])
    assert.deepEqual(
      checkImage(bytes(ftyp, meta, box('mdat', bytes(Buffer.alloc(30, 3), left))), 'image/heic'),
      { ok: false, reason: 'metadata' },
      'Exif or XMP left in the image data after its item was stripped',
    );
});
