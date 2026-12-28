import { View } from 'react-native';
import type { RetentionCalls } from '@fitlog/domain';
import { formatDate, t, tf, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Banner, Card } from '@/ui';
import { LARGE_TEXT } from '@/ui/large-text';
import { SideButton, SideButtons } from '../SideButtons';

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
  const { theme, fontScale } = useTheme();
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
            <View
              style={{
                flexDirection: day.state === null || fontScale >= LARGE_TEXT ? 'column' : 'row',
                gap: theme.spacing.sm,
              }}
            >
              {/* A day with one thing left to say has its words and its button on one line. */}
              <View
                style={{ flexGrow: 1, flexShrink: 1, flexBasis: 'auto', justifyContent: 'center' }}
              >
                <AppText variant="label">{tf(stateKey(day.state), { date })}</AppText>
              </View>
              <SideButtons>
                {day.state !== 'complete' && (
                  <SideButton
                    label={t('gymCallsMarkCompleteShort')}
                    name={tf('gymCallsMarkComplete', { date })}
                    disabled={busy}
                    onPress={() => onMark(day.date, 'complete')}
                  />
                )}
                {day.state !== 'partial' && (
                  <SideButton
                    label={t('gymCallsMarkPartialShort')}
                    name={tf('gymCallsMarkPartial', { date })}
                    kind="outline"
                    disabled={busy}
                    onPress={() => onMark(day.date, 'partial')}
                  />
                )}
              </SideButtons>
            </View>
          </Card>
        );
      })}
    </Card>
  );
}
