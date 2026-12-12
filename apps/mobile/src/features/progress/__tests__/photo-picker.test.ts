/** I-05: the photo picker reads a JPEG or PNG, strips its metadata on the phone and refuses anything else (SC-3). */
import { photoPicker, type PickedFile } from '../photo-picker';

const exifJpeg = Uint8Array.from([
  ...[0xff, 0xd8],
  ...[
    0xff, 0xe1, 0x00, 0x0e, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00,
  ],
  ...[0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00],
  ...[0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00],
  ...[0x12, 0x34],
  ...[0xff, 0xd9],
]);
const heic = Uint8Array.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63]);

function deps(file: PickedFile | null, bytes: Uint8Array, temporary = false) {
  const removed: string[] = [];
  return {
    removed,
    deps: {
      choose: jest.fn(async () => file),
      read: jest.fn(async () => bytes),
      remove: jest.fn(async (uri: string) => {
        removed.push(uri);
      }),
      isTemporary: () => temporary,
    },
  };
}

describe('photoPicker', () => {
  it('returns the picked JPEG without its Exif block', async () => {
    const { deps: d } = deps({ uri: 'content://a', size: exifJpeg.length }, exifJpeg);
    const picked = await photoPicker(d).pick();
    expect(picked?.type).toBe('image/jpeg');
    expect(picked!.bytes.length).toBe(exifJpeg.length - 16);
    expect(Array.from(picked!.bytes.subarray(0, 4))).toEqual([0xff, 0xd8, 0xff, 0xc0]);
  });

  it('gives nothing when the member cancels', async () => {
    const { deps: d } = deps(null, exifJpeg);
    await expect(photoPicker(d).pick()).resolves.toBeNull();
    expect(d.read).not.toHaveBeenCalled();
  });

  it('refuses HEIC with its own reason, and an unknown file as unreadable', async () => {
    await expect(
      photoPicker(deps({ uri: 'content://h', size: 12 }, heic).deps).pick(),
    ).rejects.toMatchObject({
      code: 'heic',
    });
    await expect(
      photoPicker(
        deps({ uri: 'content://t', size: 5 }, Uint8Array.from([1, 2, 3, 4, 5])).deps,
      ).pick(),
    ).rejects.toMatchObject({ code: 'unreadable' });
  });

  it('a PNG is sniffed, stripped and returned as image/png', async () => {
    const chunk = (type: string, data: number[]) => [
      ...[0, 0, 0, data.length],
      ...Array.from(type, (c) => c.charCodeAt(0)),
      ...data,
      ...[0, 0, 0, 0],
    ];
    const png = Uint8Array.from([
      ...[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
      ...chunk('IHDR', [0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]),
      ...chunk(
        'tEXt',
        Array.from('GPS 12N', (c) => c.charCodeAt(0)),
      ),
      ...chunk('IDAT', [1, 2, 3]),
      ...chunk('IEND', []),
    ]);
    const picked = await photoPicker(
      deps({ uri: 'content://p', size: png.length }, png).deps,
    ).pick();
    expect(picked?.type).toBe('image/png');
    expect(new TextDecoder().decode(picked!.bytes)).not.toContain('tEXt');
    expect(picked!.bytes.length).toBe(png.length - (12 + 7));
  });

  it.each(['mif1', 'heix', 'hevc', 'hevx', 'msf1'])(
    'gives the heic reason for the %s brand',
    async (brand) => {
      const file = Uint8Array.from([
        0,
        0,
        0,
        0x18,
        0x66,
        0x74,
        0x79,
        0x70,
        ...Array.from(brand, (c) => c.charCodeAt(0)),
      ]);
      await expect(
        photoPicker(deps({ uri: 'content://h', size: file.length }, file).deps).pick(),
      ).rejects.toMatchObject({ code: 'heic' });
    },
  );

  it('reads a file of exactly 32 MiB and refuses one byte more unread', async () => {
    const at = deps({ uri: 'content://edge', size: 33_554_432 }, exifJpeg);
    await photoPicker(at.deps).pick();
    expect(at.deps.read).toHaveBeenCalled();
    const over = deps({ uri: 'content://edge', size: 33_554_433 }, exifJpeg);
    await expect(photoPicker(over.deps).pick()).rejects.toMatchObject({ code: 'too_large' });
    expect(over.deps.read).not.toHaveBeenCalled();
  });

  it('refuses a very large file before reading it', async () => {
    const { deps: d } = deps({ uri: 'content://big', size: 40_000_000 }, exifJpeg);
    await expect(photoPicker(d).pick()).rejects.toMatchObject({ code: 'too_large' });
    expect(d.read).not.toHaveBeenCalled();
  });

  it('deletes a temporary copy after reading it', async () => {
    const { deps: d, removed } = deps(
      { uri: 'file:///cache/x.jpg', size: exifJpeg.length },
      exifJpeg,
      true,
    );
    await photoPicker(d).pick();
    expect(removed).toEqual(['file:///cache/x.jpg']);
  });
});
