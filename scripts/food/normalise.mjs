// Names, shared by both sources: one tidy display name, and one key two records share only when they are the same food.

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/g;

/** A display name: control characters removed, white space collapsed, trimmed. */
export const tidy = (value) =>
  String(value ?? '')
    .replace(CONTROL, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Sentence-style capitalisation for the all-caps names some sources use; mixed-case names are left as written. */
export function sentenceCase(name) {
  const text = tidy(name);
  const letters = text.replace(/[^A-Za-z]/g, '');
  if (letters.length < 3 || letters !== letters.toUpperCase()) return text;
  return text.charAt(0) + text.slice(1).toLowerCase();
}

/** The key that makes two records the same food: lower case, letters and digits only (any script), single spaces. */
export const distinctKey = (...parts) =>
  parts
    .map((part) =>
      tidy(part)
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
        .trim(),
    )
    .filter(Boolean)
    .join('|');
