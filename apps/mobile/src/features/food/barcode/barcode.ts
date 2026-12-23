// AP-7: reads a product barcode (GTIN) from a scan or from what the member typed. Only a number that passes its check digit
// is ever looked up, so a QR code, a web address or a mistyped digit never leaves the phone.

export interface Barcode {
  /** The canonical digits: 13 for an EAN-13 or UPC-A/E, 8 for an EAN-8. */
  readonly code: string;
  /** A number a shop prints for its own weighed or packed goods (GS1 restricted circulation): no shared database has it. */
  readonly inStore: boolean;
}

/** GS1 mod 10: from the right, the digits before the check digit weigh 3, 1, 3, 1 ... */
function checkDigit(body: string): number {
  let sum = 0;
  for (let i = 0; i < body.length; i += 1)
    sum += Number(body[body.length - 1 - i]) * (i % 2 === 0 ? 3 : 1);
  return (10 - (sum % 10)) % 10;
}

const checks = (digits: string) => checkDigit(digits.slice(0, -1)) === Number(digits.slice(-1));

/**
 * The UPC-A a zero-suppressed UPC-E stands for. Eight digits are number system, six and check; six alone assume number
 * system 0 and have their check digit worked out. Null when the digits are not a UPC-E.
 */
function expandUpcE(digits: string): string | null {
  const [system, six, check] =
    digits.length === 6
      ? ['0', digits, null]
      : [digits.slice(0, 1), digits.slice(1, 7), digits.slice(7)];
  if (six.length !== 6 || (system !== '0' && system !== '1')) return null;
  const [a, b, c, d, e, last] = six as unknown as [string, string, string, string, string, string];
  const middle =
    last <= '2'
      ? `${a}${b}${last}0000${c}${d}${e}`
      : last === '3'
        ? `${a}${b}${c}00000${d}${e}`
        : last === '4'
          ? `${a}${b}${c}${d}00000${e}`
          : `${a}${b}${c}${d}${e}0000${last}`;
  const body = `${system}${middle}`;
  const upcA = `${body}${check ?? checkDigit(body)}`;
  return checks(upcA) ? upcA : null;
}

/** Scanner type names differ by platform ("upc_e", "org.gs1.UPC-E"): compare them without the punctuation. */
const kindOf = (type: string) => type.toLowerCase().replace(/[^a-z0-9]/g, '');

export function readBarcode(raw: string, type = ''): Barcode | null {
  const digits = raw.replace(/\s+/g, '');
  if (!/^\d{6,14}$/.test(digits) || /^0+$/.test(digits)) return null;
  const kind = kindOf(type);
  // A typed 8-digit number starting 0 or 1 is read as UPC-E first: such an EAN-8 is only ever a shop's own number.
  const upcE =
    kind.endsWith('upce') || (!kind && digits.length === 8) ? expandUpcE(digits) : null;
  if (upcE) return product(`0${upcE}`);
  if (kind.endsWith('upce')) return null;
  if (![8, 12, 13, 14].includes(digits.length) || !checks(digits)) return null;
  if (digits.length === 14) return digits.startsWith('0') ? product(digits.slice(1)) : null;
  return product(digits.length === 12 ? `0${digits}` : digits);
}

function product(code: string): Barcode {
  const inStore = code.length === 8 ? /^[02]/.test(code) : /^(?:02|04|2)/.test(code);
  return { code, inStore };
}
