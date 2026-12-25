import { addDays } from '@fitlog/domain';
import { formatDate, tf } from '@/lib/i18n';

/** The days a pause covers. `endsOn` is the first day back, so a pause of one day is that day alone. */
export function pauseDates(startsOn: string, endsOn: string): string {
  const last = addDays(endsOn, -1);
  return last <= startsOn
    ? formatDate(startsOn)
    : tf('deskDates', { start: formatDate(startsOn), end: formatDate(last) });
}
