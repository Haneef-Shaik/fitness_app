import type { StaffVisit } from '@/data/gym-visits-api';

export interface VisitDay {
  readonly day: string;
  readonly visits: readonly StaffVisit[];
}

/** The visits under the gym's own day, in the order the server sent them. */
export function visitDays(visits: readonly StaffVisit[]): readonly VisitDay[] {
  return visits.reduce<readonly VisitDay[]>((days, visit) => {
    const last = days.at(-1);
    return last?.day === visit.localDate
      ? [...days.slice(0, -1), { ...last, visits: [...last.visits, visit] }]
      : [...days, { day: visit.localDate, visits: [visit] }];
  }, []);
}
