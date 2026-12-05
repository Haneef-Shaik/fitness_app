const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

/**
 * A short reference the member can quote to support (PRD §19.3). It is a hash of an opaque id (an
 * operation id, or one made when the failure happened), so it can never carry a stack trace, an error
 * message, a token or any health data, whatever the id turns out to be.
 */
export function supportReference(id: string): string {
  let hash = FNV_OFFSET;
  for (let i = 0; i < id.length; i += 1) {
    hash = Math.imul(hash ^ id.charCodeAt(i), FNV_PRIME) >>> 0;
  }
  return `FL-${hash.toString(16).toUpperCase().padStart(8, '0')}`;
}
