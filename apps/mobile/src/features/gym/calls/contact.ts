import * as Linking from 'expo-linking';

/**
 * The only place in the app that builds or opens a call or chat link (G20.app; a source scan in `__tests__/no-automated-call.test.ts`
 * holds it to that). Nothing here places a call: `tel:` opens the phone's dialler with the number filled in, and the chat link opens the
 * chat app with no message written. Both happen only when `openContact` is called, which the screens do from a button press and nowhere
 * else. A number is never logged or shown.
 */

export interface ContactTarget {
  readonly channel: 'call' | 'chat';
  readonly url: string;
}

/** Spaces, dashes, brackets and dots are how a number is typed; anything else makes it something we do not dial. */
const SEPARATORS = /[\s\-().]/g;
const DIALABLE = /^\+?\d{8,15}$/;
const INDIAN_MOBILE = /^(?:91|0)?([6-9]\d{9})$/;

/** The digits of a number with its country code, or null when the country cannot be told. */
function international(number: string): string | null {
  if (number.startsWith('+')) return number.slice(1);
  const indian = INDIAN_MOBILE.exec(number);
  return indian ? `91${indian[1]}` : null;
}

/** What may be offered for a member. A member who turned off gym messages gets nothing, whatever the register holds. */
export function contactTargets(input: {
  readonly contactAllowed: boolean;
  readonly phone: string | null | undefined;
}): readonly ContactTarget[] {
  if (input.contactAllowed !== true) return [];
  const number = (input.phone ?? '').replace(SEPARATORS, '');
  if (!DIALABLE.test(number)) return [];
  const call: ContactTarget = { channel: 'call', url: `tel:${number}` };
  const full = international(number);
  return full ? [call, { channel: 'chat', url: `https://wa.me/${full}` }] : [call];
}

/** Opens one target because a person pressed its button. Returns false when no app could open it. */
export async function openContact(target: ContactTarget): Promise<boolean> {
  try {
    await Linking.openURL(target.url);
    return true;
  } catch {
    // The platform's message names the link, which carries the number, so it is not kept or shown.
    return false;
  }
}
