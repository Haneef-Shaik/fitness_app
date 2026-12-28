import { addDays } from '@fitlog/domain';
import type { StaffVisit } from '@/data/gym-visits-api';
import { formatDate, t } from '@/lib/i18n';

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

/** Today and yesterday by name, any other day by its date. `today` is the gym's own day, never the phone's. */
export function dayName(day: string, today: string): string {
  if (day === today) return t('today');
  return day === addDays(today, -1) ? t('visitYesterday') : formatDate(day);
}
