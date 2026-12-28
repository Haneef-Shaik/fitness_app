import {
  completedLate,
  sessionSummary,
  type Occurrence,
  type WorkoutSession,
} from '@fitlog/domain';
import {
  formatCount,
  formatDate,
  formatDay,
  formatLifted,
  formatMeasure,
  formatNumber,
  t,
  tf,
  weekdayName,
} from '@/lib/i18n';
import { trainedIn } from '../logger/logger-model';
import { dayTitle } from '../programmes/focus';

/** A change with its sign, using a true minus so a screen reader and the eye both read it as a decrease. */
export function signed(value: number): string {
  if (value === 0) return formatNumber(0);
  return `${value > 0 ? '+' : '\u2212'}${formatNumber(Math.abs(value))}`;
}

/** What to call a finished workout: what was logged, not all it planned, with its own name beside it. */
export const sessionTitle = (session: WorkoutSession) => dayTitle(session.name, trainedIn(session));

/** "Sat 26 Dec", with the year only when it is not the one `today` is in. */
export const shortDay = (date: string, today: string): string =>
  tf('trainSchedDate', {
    weekday: weekdayName(date, 'short'),
    date: formatDay(date, today),
  });

/** "Saturday, 26 December", with the year on the same terms. */
export const longDay = (date: string, today: string): string =>
  formatDate(date, sameYear(date, today) ? 'weekdayDayMonth' : 'full');
const sameYear = (a: string, b: string) => a.slice(0, 4) === b.slice(0, 4);

/** "5 sets · 52 min": what a finished workout shows on a row and at the top of its page. */
export function summaryLine(session: WorkoutSession): string {
  const summary = sessionSummary(session);
  return tf('trainSessionSummary', {
    sets: formatCount('workingSetCount', summary.workingSets),
    duration: formatMeasure(Math.round(summary.durationSeconds / 60), 'min'),
  });
}

export function volumeText(session: WorkoutSession, unit: 'kg' | 'lb'): string | null {
  const { volume } = sessionSummary(session);
  return volume === null ? null : formatLifted(volume, unit);
}

/** The occurrence a session counted toward and whether that was later than planned (PRD 6.3). */
export function lateNote(session: WorkoutSession, occurrences: readonly Occurrence[]) {
  const occurrence = occurrences.find((o) => o.sessionId === session.id);
  if (!occurrence || !completedLate(occurrence, session.localDate)) return null;
  return { occurrence, label: t('trainSessionLate') };
}
