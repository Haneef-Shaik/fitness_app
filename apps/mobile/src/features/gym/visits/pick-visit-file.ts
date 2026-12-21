import { GYM_IMPORT_BYTES_MAX } from '@fitlog/domain';
import type { FileHandle, PickerDeps } from '../import/pick-import-file';
import { visitRowsFromBytes, type VisitFileResult } from './visit-file';

export type VisitPickOutcome =
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'read'; readonly name: string; readonly result: VisitFileResult };

const refused = (name: string, problem: 'tooLarge' | 'unreadable'): VisitPickOutcome => ({
  kind: 'read',
  name,
  result: { ok: false, problem },
});

/** Lets the owner choose a device file and reads it into visit rows, or says why it cannot be used. The bytes are never kept. */
export async function pickVisitFile(deps: PickerDeps, zone: string): Promise<VisitPickOutcome> {
  let asset;
  try {
    asset = await deps.pick();
  } catch {
    return refused('', 'unreadable');
  }
  if (asset === null) return { kind: 'cancelled' };
  let handle: FileHandle;
  try {
    handle = deps.open(asset.uri);
  } catch {
    return refused(asset.name, 'unreadable');
  }
  try {
    if (!handle.exists) return refused(asset.name, 'unreadable');
    const size = asset.size ?? handle.size;
    if (size > GYM_IMPORT_BYTES_MAX) return refused(asset.name, 'tooLarge');
    // No size from the picker and none from the file system: the file could be of any length, so it is not read.
    if (size === 0 && asset.size === undefined) return refused(asset.name, 'unreadable');
    const bytes = await handle.bytes();
    return { kind: 'read', name: asset.name, result: visitRowsFromBytes(bytes, asset.name, zone) };
  } catch {
    return refused(asset.name, 'unreadable');
  } finally {
    if (deps.isTemporary(asset.uri)) {
      try {
        handle.delete();
      } catch {
        // The copy is in the cache the system clears.
      }
    }
  }
}
