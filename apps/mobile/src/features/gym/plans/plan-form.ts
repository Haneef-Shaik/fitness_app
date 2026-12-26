import { parseRupees } from '@fitlog/domain';
import type { CopyKey } from '@/lib/i18n';

const CODE_MAX = 16;
const FALLBACK_CODE = 'PLAN';
/** The server's own limits on a plan. */
const LENGTH_MAX = 3660;
const PAUSE_MAX = 366;

/** A short code made from a plan's name, because the member import file names a plan by its code. Never one that is taken. */
export function planCodeFrom(name: string, taken: readonly string[]): string {
  if (name.trim() === '') return '';
  const base =
    name
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, CODE_MAX) || FALLBACK_CODE;
  const used = new Set(taken.map((code) => code.toUpperCase()));
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${base}${n}`)) n += 1;
  return `${base}${n}`;
}

export interface PlanFormValue {
  readonly name: string;
  readonly code: string;
  readonly fee: string;
  readonly duration: string;
  readonly unit: string;
  readonly freeze: string;
}
export type PlanFormProblems = Partial<Record<'name' | 'fee' | 'duration' | 'freeze', CopyKey>>;

const wholeBetween = (text: string, min: number, max: number) =>
  /^\d+$/.test(text.trim()) && Number(text) >= min && Number(text) <= max;

function feeReads(text: string): boolean {
  try {
    parseRupees(text);
    return true;
  } catch {
    return false;
  }
}

/** What stops a plan from being saved, one line for each field. A free plan is allowed. */
export function planFormProblems(value: PlanFormValue): PlanFormProblems {
  return {
    ...(value.name.trim() === '' ? { name: 'deskNameNeeded' as const } : {}),
    ...(feeReads(value.fee) ? {} : { fee: 'deskPlanPriceBad' as const }),
    ...(wholeBetween(value.duration, 1, LENGTH_MAX)
      ? {}
      : { duration: 'deskPlanLengthBad' as const }),
    ...(wholeBetween(value.freeze, 0, PAUSE_MAX) ? {} : { freeze: 'deskPlanPauseBad' as const }),
  };
}
