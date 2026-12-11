/**
 * SC-3 I-05: the phone strips a photo's metadata before upload (PRD 11.1 "metadata stripping as for food"; AC44). The
 * oracle is the server's own check (supabase/functions/personal-image-url-v1/image-check.ts): a camera file with Exif or
 * XMP fails it as picked and passes it once stripped, and the picture bytes are kept exactly.
 */
import { checkImage } from '../../../../../supabase/functions/personal-image-url-v1/image-check';
import { stripImageMetadata } from '../image-strip';

const bytes = (...parts: (number[] | Uint8Array | string)[]) => {
  const chunks = parts.map((p) =>
    typeof p === 'string'
      ? Uint8Array.from(p, (c) => c.charCodeAt(0))
      : p instanceof Uint8Array
        ? p
        : Uint8Array.from(p),
  );
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
};
const segment = (marker: number, body: Uint8Array | string) => {
  const payload = typeof body === 'string' ? bytes(body) : body;
  const length = payload.length + 2;
  return bytes([0xff, marker, length >> 8, length & 0xff], payload);
};
const SOI = [0xff, 0xd8];
const EOI = [0xff, 0xd9];
const JFIF = segment(0xe0, bytes('JFIF\0', [1, 1, 0, 0, 1, 0, 1, 0, 0]));
const ICC = segment(0xe2, bytes('ICC_PROFILE\0', [1, 1, 9, 9]));
const DQT = segment(0xdb, bytes([0], new Uint8Array(64).fill(1)));
const SOF0 = segment(0xc0, bytes([8, 0, 1, 0, 1, 1, 1, 0x11, 0]));
const DHT = segment(0xc4, bytes([0], new Uint8Array(16), []));
const SOS = segment(0xda, bytes([1, 1, 0, 0, 0x3f, 0]));
/** Entropy-coded data with a stuffed 0xFF00, a restart marker and fill, which a stripper must copy, not parse. */
const SCAN = bytes([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56, 0x78]);
const EXIF = segment(0xe1, bytes('Exif\0\0MM\0*', new Uint8Array(40).fill(7)));
const XMP = segment(0xe1, bytes('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>GPS</x:xmpmeta>'));
const IPTC = segment(0xed, bytes('Photoshop 3.0\0', new Uint8Array(12)));
const COMMENT = segment(0xfe, bytes('taken at home'));

const cleanJpeg = bytes(SOI, JFIF, ICC, DQT, SOF0, DHT, SOS, SCAN, EOI);

const crcless = (type: string, data: Uint8Array) =>
  bytes(
    [data.length >>> 24, (data.length >> 16) & 0xff, (data.length >> 8) & 0xff, data.length & 0xff],
    type,
    data,
    [0, 0, 0, 0],
  );
const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const IHDR = crcless('IHDR', bytes([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]));
const SRGB = crcless('sRGB', bytes([0]));
const IDAT = crcless('IDAT', bytes([1, 2, 3, 4, 5]));
const IEND = crcless('IEND', new Uint8Array(0));
const cleanPng = bytes(PNG_SIG, IHDR, SRGB, IDAT, IEND);

describe('stripImageMetadata (I-05 upload)', () => {
  it('removes Exif, XMP, IPTC and comments from a JPEG, so the server check passes, and keeps the picture', () => {
    const camera = bytes(SOI, JFIF, EXIF, XMP, ICC, IPTC, DQT, COMMENT, SOF0, DHT, SOS, SCAN, EOI);
    expect(checkImage(camera, 'image/jpeg')).toEqual({ ok: false, reason: 'metadata' });
    const stripped = stripImageMetadata(camera, 'image/jpeg');
    expect(stripped).toEqual(cleanJpeg);
    expect(checkImage(stripped!, 'image/jpeg')).toEqual({ ok: true });
  });

  it('leaves a clean JPEG byte for byte and drops anything after its end', () => {
    expect(stripImageMetadata(cleanJpeg, 'image/jpeg')).toEqual(cleanJpeg);
    const trailing = bytes(cleanJpeg, 'appended data');
    expect(stripImageMetadata(trailing, 'image/jpeg')).toEqual(cleanJpeg);
  });

  it('strips metadata that sits between two scans', () => {
    const progressive = bytes(SOI, JFIF, DQT, SOF0, DHT, SOS, SCAN, EXIF, DHT, SOS, SCAN, EOI);
    const stripped = stripImageMetadata(progressive, 'image/jpeg');
    expect(stripped).toEqual(bytes(SOI, JFIF, DQT, SOF0, DHT, SOS, SCAN, DHT, SOS, SCAN, EOI));
    expect(checkImage(stripped!, 'image/jpeg')).toEqual({ ok: true });
  });

  it('removes text, eXIf and private chunks from a PNG and keeps the picture chunks', () => {
    const tagged = bytes(
      PNG_SIG,
      IHDR,
      crcless('tEXt', bytes('Location\0home')),
      SRGB,
      crcless('eXIf', bytes('MM\0*', new Uint8Array(8))),
      IDAT,
      crcless('iTXt', bytes('XML:com.adobe.xmp\0\0\0\0\0<x:xmpmeta/>')),
      crcless('prVt', bytes([9])),
      IEND,
      'trailing',
    );
    expect(checkImage(tagged, 'image/png')).toEqual({ ok: false, reason: 'metadata' });
    const stripped = stripImageMetadata(tagged, 'image/png');
    expect(stripped).toEqual(cleanPng);
    expect(checkImage(stripped!, 'image/png')).toEqual({ ok: true });
  });

  it('refuses what it cannot read rather than pass it on', () => {
    expect(stripImageMetadata(cleanPng, 'image/jpeg')).toBeNull();
    expect(stripImageMetadata(cleanJpeg, 'image/png')).toBeNull();
    expect(
      stripImageMetadata(cleanJpeg.subarray(0, cleanJpeg.length - 6), 'image/jpeg'),
    ).toBeNull();
    expect(stripImageMetadata(bytes(SOI, JFIF, EOI), 'image/jpeg')).toBeNull(); // no frame or scan
    expect(stripImageMetadata(cleanPng.subarray(0, cleanPng.length - 4), 'image/png')).toBeNull();
    expect(stripImageMetadata(bytes(PNG_SIG, IDAT, IHDR, IEND), 'image/png')).toBeNull(); // IHDR not first
    expect(stripImageMetadata(new Uint8Array(0), 'image/jpeg')).toBeNull();
  });

  it('never changes the bytes it was given', () => {
    const camera = bytes(SOI, JFIF, EXIF, DQT, SOF0, DHT, SOS, SCAN, EOI);
    const copy = camera.slice();
    stripImageMetadata(camera, 'image/jpeg');
    expect(camera).toEqual(copy);
  });
});
