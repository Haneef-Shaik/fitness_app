import { View } from 'react-native';
import { addDays, type Programme, type TodaySummary } from '@fitlog/domain';
import type { useMember } from '@/data/MemberProvider';
import { formatCount, formatDate, formatNumber, t, tf, weekdayName } from '@/lib/i18n';
import { followedPlan } from '@/features/training/schedule/plan-schedule';
import { planWeek, weekTally } from '@/features/training/schedule/plan-week';
import { useTheme } from '@/theme';
import { AppText, Card } from '@/ui';
import { MomentumAsset } from '@/ui/MomentumAsset';
import { WeekChecklist } from './WeekChecklist';
import { weekLeft } from './today-model';

interface WeekCardProps {
  summary: TodaySummary;
  member: ReturnType<typeof useMember>;
  date: string;
}

/**
 * This week: the plan's days as a checklist for a member who follows one, else the days they trained against their goal. A plan
 * that starts next week shows that week too, so choosing one on a Sunday still shows what it asks for.
 */
export function WeekCard({ summary, member, date }: WeekCardProps) {
  const { programmes, occurrences, sessions } = member.data;
  const plan = followedPlan(programmes, occurrences, date);
  const rows = plan ? planWeek(plan, occurrences, sessions, date) : [];
  if (!plan || rows.length === 0)
    return (
      <>
        <TrainedDays week={summary.week} date={date} />
        {plan && <NextWeek plan={plan} member={member} date={date} />}
      </>
    );
  const { done, planned } = weekTally(rows);
  const { completed, goal } = summary.week;
  // The goal is said only when it is not the same count the line above it gives.
  const ownGoal = goal !== null && (goal !== planned || completed !== done);
  return (
    <Card>
      <View>
        <AppText variant="title" accessibilityRole="header">
          {t('weekYours')}
        </AppText>
        <AppText tone="accent">
          {tf('adherenceLine', { done: formatNumber(done), due: formatNumber(planned) })}
        </AppText>
        {ownGoal && (
          <AppText tone="muted">
            {tf('weekGoalLine', { done: formatNumber(completed), goal: formatNumber(goal) })}
          </AppText>
        )}
      </View>
      <WeekChecklist plan={plan} rows={rows} today={date} />
    </Card>
  );
}

function NextWeek({ plan, member, date }: Omit<WeekCardProps, 'summary'> & { plan: Programme }) {
  const { occurrences, sessions } = member.data;
  const rows = planWeek(plan, occurrences, sessions, date, addDays(date, 7));
  if (rows.length === 0) return null;
  return (
    <Card>
      <View>
        <AppText variant="title" accessibilityRole="header">
          {t('trainSchedNextWeek')}
        </AppText>
        <AppText tone="accent">{formatCount('sessionCount', weekTally(rows).planned)}</AppText>
      </View>
      <WeekChecklist plan={plan} rows={rows} today={date} />
    </Card>
  );
}

function TrainedDays({ week, date }: { week: TodaySummary['week']; date: string }) {
  const { theme } = useTheme();
  const left = weekLeft(week);
  return (
    <Card>
      <AppText variant="title">
        {tf('weekProgress', {
          done: formatNumber(week.completed),
          goal: formatNumber(week.goal ?? 0),
        })}
      </AppText>
      {left !== null && left > 0 && (
        <AppText tone="accent">{formatCount('sessionsLeft', left)}</AppText>
      )}
      {left === 0 && week.completed > 0 && <AppText tone="accent">{t('todayWeekClosed')}</AppText>}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        {Array.from({ length: 7 }, (_, i) => addDays(week.from, i)).map((d) => {
          const logged = week.days.includes(d);
          const day = formatDate(d, 'full');
          return (
            <View
              key={d}
              accessible
              accessibilityLabel={tf(logged ? 'todayDayLogged' : 'todayDayOpen', { day })}
              style={{ alignItems: 'center', gap: theme.spacing.sm }}
            >
              <View
                style={{
                  width: theme.dimensions.dayMarker,
                  height: theme.dimensions.dayMarker,
                  borderRadius: theme.radius.full,
                  backgroundColor: logged
                    ? theme.colors.primaryContainer
                    : theme.colors.surfaceHighest,
                  borderWidth: d === date ? theme.dimensions.focusRing : 0,
                  borderColor: theme.colors.primary,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {logged && (
                  <MomentumAsset
                    name="imgCheck"
                    size={theme.dimensions.iconSmall}
                    tint={theme.colors.onPrimaryContainer}
                  />
                )}
              </View>
              <AppText variant="caption" tone={d === date ? 'accent' : 'muted'}>
                {weekdayName(d, 'narrow')}
              </AppText>
            </View>
          );
        })}
      </View>
    </Card>
  );
}
