import type { RetentionCalls } from '@fitlog/domain';
import { formatDate, t, tf, type CopyKey } from '@/lib/i18n';
import { AppButton, AppText, Banner, Card } from '@/ui';

type Day = RetentionCalls['coverage']['days'][number];

const stateKey = (state: Day['state']): CopyKey =>
  state === 'complete'
    ? 'gymCallsDayComplete'
    : state === 'partial'
      ? 'gymCallsDayPartial'
      : 'gymCallsDayUnchecked';

/**
 * The open days an absence is judged on, each marked by its own tap. A day nobody marked stays "not checked": nothing here, and no
 * default, turns it into a captured day.
 */
export function CoverageCard({
  days,
  busy,
  problem,
  onMark,
}: {
  readonly days: readonly Day[];
  readonly busy: boolean;
  readonly problem: CopyKey | null;
  readonly onMark: (date: string, state: 'complete' | 'partial') => void;
}) {
  return (
    <Card tone="high" testID="call-coverage">
      <AppText variant="titleMedium" accessibilityRole="header">
        {t('gymCallsCoverageTitle')}
      </AppText>
      <AppText variant="bodyMedium" tone="muted">
        {t('gymCallsCoverageBody')}
      </AppText>
      {problem && <Banner kind="error" message={t(problem)} />}
      {days.map((day) => {
        const date = formatDate(day.date, 'dayMonth');
        return (
          <Card key={day.date} radius="list">
            <AppText variant="label">{tf(stateKey(day.state), { date })}</AppText>
            {day.state !== 'complete' && (
              <AppButton
                label={tf('gymCallsMarkComplete', { date })}
                variant="secondary"
                disabled={busy}
                onPress={() => onMark(day.date, 'complete')}
              />
            )}
            {day.state !== 'partial' && (
              <AppButton
                label={tf('gymCallsMarkPartial', { date })}
                variant="outline"
                disabled={busy}
                onPress={() => onMark(day.date, 'partial')}
              />
            )}
          </Card>
        );
      })}
    </Card>
  );
}
