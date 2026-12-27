import { settleOccurrences } from '@fitlog/domain';
import type { MemberData } from './types';

const settled = new WeakMap<MemberData, MemberData>();

/**
 * The member's records as every screen reads them: a planned day follows its workout at once, also with no connection. The store
 * keeps the server's own copy of the days, which its commands are written against. One answer per copy, so screens share it.
 */
export function settledData(data: MemberData): MemberData {
  const known = settled.get(data);
  if (known) return known;
  const occurrences = settleOccurrences(data.occurrences, data.sessions);
  const next = occurrences === data.occurrences ? data : { ...data, occurrences: [...occurrences] };
  settled.set(data, next);
  return next;
}
