import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { stripImageMetadata } from '@/data/image-strip';

/** The longest edge sent: the worker refuses more (supabase/functions/_shared/ai/worker.ts MAX_IMAGE_EDGE). */
export const AI_PHOTO_EDGE = 2048;
const QUALITY = 0.85;

export interface PreparedPhoto {
  /** A JPEG no larger than AI_PHOTO_EDGE on either side, with no metadata. */
  readonly bytes: Uint8Array;
  /** The same picture as a file in this app's cache, for the preview. */
  readonly previewUri: string;
  dispose(): void;
}

/** A leftover in the app's cache is cleared by the system; failing to delete it is not worth failing the photo. */
function removeQuietly(uri: string) {
  try {
    if (uri.startsWith('file://')) new File(uri).delete();
  } catch {
    // see above
  }
}

/** Turns any picked or taken picture (HEIC included) into what may be uploaded: upright, small, stripped. */
export async function preparePhoto(uri: string): Promise<PreparedPhoto> {
  const context = ImageManipulator.manipulate(uri);
  try {
    let image = await context.renderAsync();
    const edge = Math.max(image.width, image.height);
    if (edge > AI_PHOTO_EDGE) {
      const side = image.width >= image.height ? 'width' : 'height';
      image.release();
      context.resize({ [side]: AI_PHOTO_EDGE });
      image = await context.renderAsync();
    }
    try {
      const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: QUALITY });
      try {
        const bytes = stripImageMetadata(await new File(saved.uri).bytes(), 'image/jpeg');
        if (!bytes) throw new Error('unreadable photo');
        return { bytes, previewUri: saved.uri, dispose: () => removeQuietly(saved.uri) };
      } catch (error) {
        removeQuietly(saved.uri);
        throw error;
      }
    } finally {
      image.release();
    }
  } finally {
    context.release();
    // The camera's and the picker's cache copies still carry the original metadata.
    removeQuietly(uri);
  }
}

/** The system photo picker; null when the member backs out. */
export async function pickPhoto(): Promise<string | null> {
  const picked = await DocumentPicker.getDocumentAsync({
    type: ['image/jpeg', 'image/png', 'image/heic', 'image/heif'],
    copyToCacheDirectory: true,
    multiple: false,
  });
  return picked.canceled ? null : (picked.assets[0]?.uri ?? null);
}
