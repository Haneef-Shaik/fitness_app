// AP-7: text that came from outside (the public database, a link) before it is shown or saved.

/**
 * One line of printable characters, at most `max` long as the schema counts (UTF-16 units) and never cut inside a
 * character: the server refuses half a surrogate pair. Anything that is not a string is empty.
 */
export function cleanText(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  const line = value
    .replace(/\p{Cs}/gu, '')
    .replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ')
    .trim();
  let kept = '';
  for (const character of line) {
    if (kept.length + character.length > max) break;
    kept += character;
  }
  return kept.trim();
}
