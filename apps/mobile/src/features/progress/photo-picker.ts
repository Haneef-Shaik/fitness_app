import { PhotoError, type PhotoFile } from '@/data/photos';
import { stripImageMetadata } from '@/data/image-strip';
import { readJpegOrientation, readJpegSize } from '@/data/jpeg-orientation';

/**
 * I-05: picks one photo and gets it ready to upload. The file's own bytes decide its type (JPEG or PNG; HEIC is refused
 * with its own reason, since its metadata cannot be stripped on the phone). Metadata is stripped here, before the bytes
 * leave the phone (image-strip.ts); a temporary copy the system made is deleted after reading. The picked file itself is
 * never changed.
 *
 * CR-H4: stripping drops the Exif Orientation tag, so a portrait camera JPEG (stored landscape, Orientation 6 or 8) would be
 * kept sideways. A JPEG whose Orientation is not 1 is therefore turned upright first (`upright`, a re-encode by the phone's
 * image library, which applies the Orientation and writes none), and only then stripped. A file that cannot be turned is
 * refused, never stored sideways.
 */
export interface PickedFile {
  readonly uri: string;
  readonly size?: number;
}
export interface PickerDeps {
  choose(): Promise<PickedFile | null>;
  read(uri: string): Promise<Uint8Array>;
  /** The picked JPEG re-encoded the right way up (its Orientation applied); the Orientation is not 1 when this is called. */
  upright(uri: string): Promise<Uint8Array>;
  remove(uri: string): Promise<void>;
  isTemporary(uri: string): boolean;
}
export interface PhotoPicker {
  pick(): Promise<PhotoFile | null>;
}

/** Larger than any phone photo the 5 MB cap could still take after stripping; a bigger file is not read at all. */
const MAX_READ_BYTES = 32 * 1_048_576;

function typeOf(bytes: Uint8Array): PhotoFile['type'] | 'heic' | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47)
    return 'image/png';
  const brand = String.fromCharCode(...bytes.subarray(4, 12));
  if (/^ftyp(heic|heix|heim|heis|hevc|hevx|mif1|msf1)$/.test(brand)) return 'heic';
  return null;
}

/** Orientations 5 to 8 turn the picture a quarter turn, so the width and height swap; 2 to 4 keep them. */
const turnsQuarter = (orientation: number) => orientation >= 5;

/** Turning decodes the whole picture and then copies it, so a picture past this many pixels is refused before it is decoded. */
const MAX_UPRIGHT_PIXELS = 64_000_000;

/**
 * The picture turned upright, checked by its size: for a quarter-turn Orientation (5 to 8) a result whose width and height
 * were not swapped was not turned (or was turned twice), so it is refused rather than stored sideways. Orientations 2 to 4
 * keep the size, so the size cannot show whether they were applied; that rests on the device check, not on this guard.
 */
async function uprightBytes(deps: PickerDeps, uri: string, bytes: Uint8Array): Promise<Uint8Array> {
  const orientation = readJpegOrientation(bytes);
  if (orientation === 1) return bytes;
  const before = readJpegSize(bytes);
  if (!before) throw new PhotoError('unreadable');
  if (before.width * before.height > MAX_UPRIGHT_PIXELS) throw new PhotoError('too_large');
  const result = await deps.upright(uri).catch(() => null);
  const after = result ? readJpegSize(result) : null;
  if (!result || !after) throw new PhotoError('unreadable');
  const expected = turnsQuarter(orientation)
    ? { width: before.height, height: before.width }
    : before;
  if (after.width !== expected.width || after.height !== expected.height)
    throw new PhotoError('unreadable');
  return result;
}

export function photoPicker(deps: PickerDeps): PhotoPicker {
  return {
    async pick() {
      const file = await deps.choose();
      if (!file) return null;
      try {
        if (file.size !== undefined && file.size > MAX_READ_BYTES)
          throw new PhotoError('too_large');
        const bytes = await deps.read(file.uri);
        const type = typeOf(bytes);
        if (type === 'heic') throw new PhotoError('heic');
        const upright = type === 'image/jpeg' ? await uprightBytes(deps, file.uri, bytes) : bytes;
        const stripped = type ? stripImageMetadata(upright, type) : null;
        if (!type || !stripped) throw new PhotoError('unreadable');
        return { bytes: stripped, type };
      } finally {
        if (deps.isTemporary(file.uri)) await deps.remove(file.uri).catch(() => undefined);
      }
    },
  };
}
