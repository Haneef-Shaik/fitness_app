/**
 * A minimal XML reader for the parts of an .xlsx file. It is a scanner, not a full parser, and on purpose:
 * a DOCTYPE or ENTITY declaration is refused outright (so nothing is ever expanded: no "billion laughs"), only the
 * five built-in entities and character references are decoded, and it never fetches or follows anything.
 */

export class XmlError extends Error {
  constructor(readonly kind: 'unsafe' | 'malformed') {
    super(kind === 'unsafe' ? 'The XML declares entities or a DOCTYPE' : 'The XML is malformed');
  }
}

export interface XmlHandlers {
  open?(name: string, attrs: Readonly<Record<string, string>>): void;
  close?(name: string): void;
  text?(text: string): void;
}

const BUILT_IN: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

const REFERENCE = /&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|amp|lt|gt|quot|apos);/g;
// Excel writes characters XML cannot hold as _x000D_ and the like.
const ESCAPED_CODE = /_x([0-9A-Fa-f]{4})_/g;

function fromReference(ref: string, whole: string): string {
  if (ref[0] !== '#') return BUILT_IN[ref] as string;
  const point = ref[1] === 'x' ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
  const valid = point > 0 && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff);
  return valid ? String.fromCodePoint(point) : whole;
}

/** Decodes the five built-in entities and character references in one pass. Any other `&name;` stays as written. */
export function decodeEntities(text: string): string {
  return text.includes('&')
    ? text.replace(REFERENCE, (whole, ref: string) => fromReference(ref, whole))
    : text;
}

/** Decodes Excel's _xHHHH_ escapes in a string cell. */
export function decodeEscapedCodes(text: string): string {
  return text.includes('_x')
    ? text.replace(ESCAPED_CODE, (_whole, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    : text;
}

// XML whitespace is a space, tab, line feed or carriage return: every one is at or below 0x20. These scans use character
// codes, not one-character strings or regular expressions: on a phone's JavaScript engine that is several times faster.
const isSpace = (code: number) => code <= 0x20;

/** The index of the first whitespace character at or after `from`, or -1. */
function spaceAt(text: string, from: number): number {
  for (let i = from; i < text.length; i += 1) if (isSpace(text.charCodeAt(i))) return i;
  return -1;
}

function parseAttrs(source: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  let i = 0;
  while (i < source.length) {
    while (i < source.length && isSpace(source.charCodeAt(i))) i += 1;
    const eq = source.indexOf('=', i);
    if (eq === -1) break;
    const name = source.slice(i, eq).trim();
    let j = eq + 1;
    while (j < source.length && isSpace(source.charCodeAt(j))) j += 1;
    const quote = source[j];
    if (quote !== '"' && quote !== "'") throw new XmlError('malformed');
    const end = source.indexOf(quote, j + 1);
    if (end === -1) throw new XmlError('malformed');
    if (name !== '') attrs[name] = decodeEntities(source.slice(j + 1, end));
    i = end + 1;
  }
  return attrs;
}

/** The index of the `>` that ends the tag starting at `from`, skipping any `>` inside a quoted attribute. */
function tagEnd(xml: string, from: number): number {
  let quote = 0;
  for (let i = from; i < xml.length; i += 1) {
    const code = xml.charCodeAt(i);
    if (quote !== 0) {
      if (code === quote) quote = 0;
    } else if (code === 0x22 || code === 0x27) quote = code;
    else if (code === 0x3e) return i;
  }
  return -1;
}

/** The element name without a namespace prefix: `x:sheetData` is `sheetData` (the OpenXML SDK writes every tag so). */
const localName = (name: string): string => name.slice(name.indexOf(':') + 1);

/** Walks the XML once, calling the handlers. Throws XmlError for a declaration it refuses or for broken XML. */
export function scanXml(xml: string, handlers: XmlHandlers): void {
  const stack: string[] = [];
  let i = 0;
  while (i < xml.length) {
    const lt = xml.indexOf('<', i);
    const textEnd = lt === -1 ? xml.length : lt;
    if (textEnd > i && stack.length > 0 && handlers.text)
      handlers.text(decodeEntities(xml.slice(i, textEnd)));
    if (lt === -1) break;
    if (xml.startsWith('<!--', lt)) {
      const end = xml.indexOf('-->', lt + 4);
      if (end === -1) throw new XmlError('malformed');
      i = end + 3;
    } else if (xml.startsWith('<![CDATA[', lt)) {
      const end = xml.indexOf(']]>', lt + 9);
      if (end === -1) throw new XmlError('malformed');
      if (stack.length > 0) handlers.text?.(xml.slice(lt + 9, end));
      i = end + 3;
    } else if (xml.startsWith('<!', lt)) {
      // <!DOCTYPE, <!ENTITY, <!ELEMENT, <!ATTLIST and anything else that starts like a declaration.
      throw new XmlError('unsafe');
    } else if (xml.startsWith('<?', lt)) {
      const end = xml.indexOf('?>', lt + 2);
      if (end === -1) throw new XmlError('malformed');
      i = end + 2;
    } else if (xml[lt + 1] === '/') {
      const end = xml.indexOf('>', lt + 2);
      if (end === -1) throw new XmlError('malformed');
      const name = xml.slice(lt + 2, end).trim();
      if (stack.pop() !== name) throw new XmlError('malformed');
      handlers.close?.(localName(name));
      i = end + 1;
    } else {
      const end = tagEnd(xml, lt + 1);
      if (end === -1) throw new XmlError('malformed');
      const selfClosing = xml[end - 1] === '/';
      const inner = xml.slice(lt + 1, selfClosing ? end - 1 : end);
      const space = spaceAt(inner, 0);
      const name = space === -1 ? inner : inner.slice(0, space);
      if (name === '') throw new XmlError('malformed');
      handlers.open?.(localName(name), space === -1 ? {} : parseAttrs(inner.slice(space)));
      if (selfClosing) handlers.close?.(localName(name));
      else stack.push(name);
      i = end + 1;
    }
  }
  if (stack.length > 0) throw new XmlError('malformed');
}
