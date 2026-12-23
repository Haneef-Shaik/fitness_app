/** A code as typed at a desk, ready to send: no spaces or hyphens, upper case; null when it cannot be a code. */
export function typedCode(text: string): string | null {
  const code = text.replace(/[\s-]/g, '').toUpperCase();
  return /^[A-Z0-9]{10}$/.test(code) ? code : null;
}
