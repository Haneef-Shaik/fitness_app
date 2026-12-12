/** I-05: the photo picker reads a JPEG or PNG, strips its metadata on the phone and refuses anything else (SC-3). */
import { checkImage } from '../../../../../../supabase/functions/personal-image-url-v1/image-check';
import {
  fixture,
  hasExif,
  hasText,
  jpegWith,
  orientation,
  storedSize,
  type Fixture,
} from '../../../data/__tests__/jpeg-fixtures';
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
      upright: jest.fn(async () => {
        throw new Error('upright was not expected');
      }),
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

  describe('upright (I-05, CR-H4): a portrait camera photo is stored the right way up', () => {
    /** The phone's re-encoder, as a double: it hands back the picture with the Orientation applied and no Exif. */
    const withUpright = (camera: Fixture, result: Fixture | null, temporary = false) => {
      const picked = deps({ uri: 'content://cam', size: 900 }, fixture(camera), temporary);
      const upright = jest.fn(async (_uri: string) => fixture(result ?? 'upright-o6'));
      return { ...picked, upright, deps: { ...picked.deps, upright } };
    };

    it('Orientation 6 (a 64x32 file the camera meant as 32x64) is stored as 32x64 with no Exif or GPS', async () => {
      const { deps: d, upright } = withUpright('camera-o6', 'upright-o6');
      const picked = await photoPicker(d).pick();
      expect(upright).toHaveBeenCalledTimes(1);
      expect(upright).toHaveBeenCalledWith('content://cam');
      expect(storedSize(picked!.bytes)).toEqual({ width: 32, height: 64 });
      expect(hasExif(picked!.bytes)).toBe(false);
      expect(hasText(picked!.bytes, 'Exif')).toBe(false);
      expect(picked!.type).toBe('image/jpeg');
      expect(checkImage(picked!.bytes, 'image/jpeg')).toMatchObject({ ok: true });
    });

    it('Orientation 3 (turned 180 degrees, same size) goes through the same step and keeps 64x32 with no Exif', async () => {
      const { deps: d, upright } = withUpright('camera-o3', 'upright-o3');
      const picked = await photoPicker(d).pick();
      expect(upright).toHaveBeenCalledTimes(1);
      expect(storedSize(picked!.bytes)).toEqual({ width: 64, height: 32 });
      expect(hasExif(picked!.bytes)).toBe(false);
      expect(checkImage(picked!.bytes, 'image/jpeg')).toMatchObject({ ok: true });
    });

    it.each(['camera-o1', 'camera-noexif'] as const)(
      '%s is already upright: the file is not re-encoded, only stripped, and stays 64x32',
      async (name) => {
        const { deps: d, upright } = withUpright(name, null);
        const picked = await photoPicker(d).pick();
        expect(upright).not.toHaveBeenCalled();
        expect(storedSize(picked!.bytes)).toEqual({ width: 64, height: 32 });
        expect(hasExif(picked!.bytes)).toBe(false);
        expect(hasText(picked!.bytes, 'Exif')).toBe(false);
        expect(checkImage(picked!.bytes, 'image/jpeg')).toMatchObject({ ok: true });
      },
    );

    it('a PNG never goes through the step', async () => {
      const { deps: d, upright } = withUpright('camera-o6', null);
      const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
      d.read.mockResolvedValue(png);
      await expect(photoPicker(d).pick()).rejects.toMatchObject({ code: 'unreadable' });
      expect(upright).not.toHaveBeenCalled();
    });

    it.each(['camera-o6', 'camera-o3'] as const)(
      'stores nothing when the step fails on %s: it is refused, never kept sideways',
      async (name) => {
        const { deps: d, upright } = withUpright(name, null);
        upright.mockRejectedValue(new Error('decode failed'));
        await expect(photoPicker(d).pick()).rejects.toMatchObject({ code: 'unreadable' });
      },
    );

    it('still removes a temporary copy when the step fails, and after it ran', async () => {
      const failing = withUpright('camera-o6', null, true);
      failing.upright.mockRejectedValue(new Error('decode failed'));
      await expect(photoPicker(failing.deps).pick()).rejects.toMatchObject({ code: 'unreadable' });
      expect(failing.removed).toEqual(['content://cam']);
      const fine = withUpright('camera-o6', 'upright-o6', true);
      await photoPicker(fine.deps).pick();
      expect(fine.removed).toEqual(['content://cam']);
    });

    it('refuses a result that kept the stored size for a quarter-turn Orientation (it was not turned)', async () => {
      const { deps: d } = withUpright('camera-o6', 'camera-noexif');
      await expect(photoPicker(d).pick()).rejects.toMatchObject({ code: 'unreadable' });
    });

    it('refuses a result of the wrong size for a half-turn Orientation (3 keeps the size)', async () => {
      const { deps: d } = withUpright('camera-o3', 'upright-o6');
      await expect(photoPicker(d).pick()).rejects.toMatchObject({ code: 'unreadable' });
    });

    describe.each([1, 2, 3, 4, 5, 6, 7, 8])('Orientation %i on a 64x32 file', (value) => {
      const quarter = value >= 5;
      const stored = { width: 64, height: 32 };
      const shown = quarter ? { width: 32, height: 64 } : stored;
      const pick = async (result: { width: number; height: number }) => {
        const d = deps({ uri: 'content://cam', size: 900 }, jpegWith([orientation(value)], stored));
        const upright = jest.fn(async () => jpegWith([], result));
        return { upright, run: () => photoPicker({ ...d.deps, upright }).pick() };
      };

      it(
        value === 1 ? 'is not turned' : 'is accepted when turned to the size it calls for',
        async () => {
          const { upright, run } = await pick(shown);
          const picked = await run();
          expect(upright).toHaveBeenCalledTimes(value === 1 ? 0 : 1);
          expect(storedSize(picked!.bytes)).toEqual(value === 1 ? stored : shown);
          expect(hasExif(picked!.bytes)).toBe(false);
        },
      );

      if (value > 1)
        it('is refused when the result has the other size (not turned, or turned twice)', async () => {
          const wrong = quarter ? stored : { width: 32, height: 64 };
          const { run } = await pick(wrong);
          await expect(run()).rejects.toMatchObject({ code: 'unreadable' });
        });
    });

    it('refuses a picture past 64 million pixels before decoding it', async () => {
      const big = jpegWith([orientation(6)], { width: 8001, height: 8000 });
      const d = deps({ uri: 'content://cam', size: 900 }, big);
      const upright = jest.fn(async () => big);
      await expect(photoPicker({ ...d.deps, upright }).pick()).rejects.toMatchObject({
        code: 'too_large',
      });
      expect(upright).not.toHaveBeenCalled();
      const ok = jpegWith([orientation(6)], { width: 8000, height: 8000 });
      const e = deps({ uri: 'content://cam', size: 900 }, ok);
      const turned = jest.fn(async () => jpegWith([], { width: 8000, height: 8000 }));
      await expect(photoPicker({ ...e.deps, upright: turned }).pick()).resolves.toMatchObject({
        type: 'image/jpeg',
      });
    });

    it('reads the picked file for the step before it removes a temporary copy', async () => {
      const events: string[] = [];
      const d = deps({ uri: 'file:///inbox/p.jpg', size: 900 }, fixture('camera-o6'), true);
      const upright = jest.fn(async () => {
        events.push('upright');
        return fixture('upright-o6');
      });
      await photoPicker({
        ...d.deps,
        upright,
        remove: jest.fn(async () => {
          events.push('remove');
        }),
      }).pick();
      expect(events).toEqual(['upright', 'remove']);
    });

    it('a real PNG is returned as a PNG and never goes through the step', async () => {
      const chunk = (type: string, data: number[]) => [
        ...[0, 0, 0, data.length],
        ...Array.from(type, (c) => c.charCodeAt(0)),
        ...data,
        ...[0, 0, 0, 0],
      ];
      const png = Uint8Array.from([
        ...[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
        ...chunk('IHDR', [0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]),
        ...chunk('IDAT', [1, 2, 3]),
        ...chunk('IEND', []),
      ]);
      const { deps: d, upright } = withUpright('camera-o6', null);
      d.read.mockResolvedValue(png);
      await expect(photoPicker(d).pick()).resolves.toMatchObject({ type: 'image/png' });
      expect(upright).not.toHaveBeenCalled();
    });

    it('refuses a step result that is not a whole JPEG', async () => {
      const { deps: d, upright } = withUpright('camera-o6', null);
      upright.mockResolvedValue(Uint8Array.from([1, 2, 3]));
      await expect(photoPicker(d).pick()).rejects.toMatchObject({ code: 'unreadable' });
    });
  });
});
