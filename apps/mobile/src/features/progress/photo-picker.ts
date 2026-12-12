import { PhotoError, type PhotoFile } from '@/data/photos';
import { stripImageMetadata } from '@/data/image-strip';

/**
 * I-05: picks one photo and gets it ready to upload. The file's own bytes decide its type (JPEG or PNG; HEIC is refused
 * with its own reason, since its metadata cannot be stripped on the phone). Metadata is stripped here, before the bytes
 * leave the phone (image-strip.ts); a temporary copy the system made is deleted after reading. The picked file itself is
 * never changed.
 */
export interface PickedFile {
  readonly uri: string;
  readonly size?: number;
}
export interface PickerDeps {
  choose(): Promise<PickedFile | null>;
  read(uri: string): Promise<Uint8Array>;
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
        const stripped = type ? stripImageMetadata(bytes, type) : null;
        if (!type || !stripped) throw new PhotoError('unreadable');
        return { bytes: stripped, type };
      } finally {
        if (deps.isTemporary(file.uri)) await deps.remove(file.uri).catch(() => undefined);
      }
    },
  };
}
