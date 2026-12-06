import { GYM_IMPORT_BYTES_MAX } from '@fitlog/domain';
import type { CsvResult } from './csv';
import { hasUnsupportedName, readImportBytes } from './read-import-file';

/**
 * Picking and reading the owner's member file. The picker, the file system and the "is this our own copy" test are
 * passed in (native-picker.ts has the real ones), so every path here runs in tests. The size comes from the picker's
 * metadata before the file is opened, a temporary copy is deleted whatever happens, the owner's original is never
 * touched, and nothing from the file (its bytes, its names, an error that quotes it) is written to a log.
 */

export interface PickedAsset {
  readonly uri: string;
  readonly name: string;
  readonly size?: number;
}

export interface FileHandle {
  readonly exists: boolean;
  /** Bytes; 0 when the file cannot be read. */
  readonly size: number;
  bytes(): Promise<Uint8Array>;
  delete(): void;
}

export interface PickerDeps {
  /** Opens the system file picker. Resolves null when the owner backs out. */
  pick(): Promise<PickedAsset | null>;
  open(uri: string): FileHandle;
  /** True for a copy this app made in its own cache, which is ours to delete. */
  isTemporary(uri: string): boolean;
}

export type PickOutcome =
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'read'; readonly name: string; readonly result: CsvResult };

const refused = (
  name: string,
  problem: 'tooLarge' | 'missing' | 'unreadable' | 'unsupportedType',
): PickOutcome => ({
  kind: 'read',
  name,
  result: { ok: false, problem },
});

async function read(handle: FileHandle, asset: PickedAsset): Promise<PickOutcome> {
  if (hasUnsupportedName(asset.name)) return refused(asset.name, 'unsupportedType');
  if (!handle.exists) return refused(asset.name, 'missing');
  if (handle.size > GYM_IMPORT_BYTES_MAX) return refused(asset.name, 'tooLarge');
  let bytes: Uint8Array;
  try {
    bytes = await handle.bytes();
  } catch {
    return refused(asset.name, 'missing');
  }
  return { kind: 'read', name: asset.name, result: readImportBytes(bytes, asset.name) };
}

/** Lets the owner choose a file and reads it into import rows, or says why it cannot be used. */
export async function pickImportFile(deps: PickerDeps): Promise<PickOutcome> {
  let asset: PickedAsset | null;
  try {
    asset = await deps.pick();
  } catch {
    return refused('', 'unreadable');
  }
  if (asset === null) return { kind: 'cancelled' };
  const handle = deps.open(asset.uri);
  try {
    if (asset.size !== undefined && asset.size > GYM_IMPORT_BYTES_MAX) {
      return refused(asset.name, 'tooLarge');
    }
    return await read(handle, asset);
  } finally {
    if (deps.isTemporary(asset.uri)) {
      try {
        handle.delete();
      } catch {
        // The copy is in the cache the system clears; a failed delete changes nothing the owner sees.
      }
    }
  }
}
