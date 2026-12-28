import { addDays } from '@fitlog/domain';
import { formatCount, formatDay, t, tf } from '@/lib/i18n';

/** How long ago a membership ended, in days as the server counted them, and the last day it covered. */
export function endedLine(renewal: {
  readonly lastIncluded: string;
  readonly daysOverdue: number;
}): string {
  const { lastIncluded, daysOverdue } = renewal;
  if (daysOverdue === 1) return t('gymCallsEndedYesterday');
  const date = formatDay(lastIncluded, addDays(lastIncluded, daysOverdue));
  return tf('gymCallsEnded', { days: formatCount('dayCount', daysOverdue), date });
}
