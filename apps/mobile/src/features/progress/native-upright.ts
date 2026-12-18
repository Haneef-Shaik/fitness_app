import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { File } from 'expo-file-system';

/**
 * CR-H4: turns a picked camera JPEG upright with the phone's own image library. Loading the picture applies its Exif
 * Orientation (Android: the image loader; iOS: the manipulator's own orientation fix) and saving writes a new JPEG with no
 * Exif at all, so the Orientation is applied once and not carried. Nothing is cropped or resized. Quality 0.9 keeps a 12
 * megapixel photo well under the 5 MiB cap; photos.ts still refuses anything over it. The re-encoded file lives in the app's
 * cache and is deleted here after its bytes are read. Never leaves the phone; no network.
 */
export const UPRIGHT_JPEG_QUALITY = 0.9;

export async function uprightJpeg(uri: string): Promise<Uint8Array> {
  const context = ImageManipulator.manipulate(uri);
  let saved: string | null = null;
  try {
    const image = await context.renderAsync();
    try {
      const result = await image.saveAsync({
        format: SaveFormat.JPEG,
        compress: UPRIGHT_JPEG_QUALITY,
      });
      saved = result.uri;
      return await new File(result.uri).bytes();
    } finally {
      image.release();
    }
  } finally {
    context.release();
    if (saved) removeQuietly(saved);
  }
}

/** The cache copy is only a leftover if this fails; the photo itself has already been read, so it is not worth a failure. */
function removeQuietly(uri: string) {
  try {
    new File(uri).delete();
  } catch {
    // the system clears the cache directory on its own
  }
}
