import type { CopyKey } from '@/lib/i18n';
import { normalisePhone } from '../import/table';

const COUNTRY = '+91';
/** Enough to catch a slip of the thumb; the server keeps the address as typed. */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** A typed phone in the one form the register keeps, '' when none was typed, and null when it is not a mobile number. */
export function phoneToSend(typed: string): string | null {
  const read = normalisePhone(typed);
  if ('problem' in read) return null;
  if (read.phone === '' || read.phone.startsWith(COUNTRY)) return read.phone;
  return `${COUNTRY}${read.phone}`;
}

export type MemberFormProblems = Partial<Record<'name' | 'phone' | 'email', CopyKey>>;

/** What stops a member from being saved, one line for each field. Only the name is needed. */
export function memberFormProblems(value: {
  readonly name: string;
  readonly phone: string;
  readonly email: string;
}): MemberFormProblems {
  const email = value.email.trim();
  return {
    ...(value.name.trim() === '' ? { name: 'deskNameNeeded' as const } : {}),
    ...(phoneToSend(value.phone) === null ? { phone: 'deskPhoneBad' as const } : {}),
    ...(email !== '' && !EMAIL.test(email) ? { email: 'deskEmailBad' as const } : {}),
  };
}
