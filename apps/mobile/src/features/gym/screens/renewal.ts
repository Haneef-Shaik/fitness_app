interface TermRow {
  readonly id: string;
  readonly starts_on: string;
  readonly ends_on: string;
  readonly cancelled_on: string | null;
}

/** The membership a renewal continues: the one that ends last, ignoring cancelled ones. */
export function renewalTarget<T extends TermRow>(memberships: readonly T[]): T | null {
  const open = memberships.filter((m) => m.cancelled_on === null);
  return open.reduce<T | null>(
    (best, m) => (best === null || m.ends_on > best.ends_on ? m : best),
    null,
  );
}

/** Where a renewal starts by default: the end of the open term while it has not passed, otherwise today. */
export function defaultRenewalStart(target: TermRow | null, today: string): string {
  return target !== null && target.ends_on >= today ? target.ends_on : today;
}

/** The membership that already covers part of these days, if one does: the gym's records take one at a time. The end day is free. */
export function overlapping<T extends TermRow>(
  memberships: readonly T[],
  startsOn: string,
  endsOn: string,
): T | undefined {
  return memberships.find(
    (m) => m.cancelled_on === null && m.starts_on < endsOn && startsOn < m.ends_on,
  );
}
