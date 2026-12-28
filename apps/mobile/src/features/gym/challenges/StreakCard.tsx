import { useState } from 'react';
import { View } from 'react-native';
import { CHALLENGE_RULES, challengeDisplayName } from '@fitlog/domain';
import { loadMyStreak, memberCommand, type MyStreak } from '@/data/gym-challenges-api';
import { useMember } from '@/data/MemberProvider';
import { LoadGate, useLoad } from '@/features/gym/screens/use-load';
import { formatDate, formatNumber, t, tf, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, Dialog, Icon } from '@/ui';
import type { IconName } from '@/ui/icon-glyphs';
import { adjustmentText, wordsFor } from './challenge-view';
import { ErrorLine } from './ErrorLine';
import { ShareCardSheet } from './ShareCardSheet';
import { freezeSaves, notStarted } from './streak-state';
import { useCommand } from './use-command';

type Streak = NonNullable<MyStreak['streak']>;
type Week = Streak['recent'][number];

const WEEK: Readonly<Record<Week['status'], { icon: IconName; label: CopyKey }>> = {
  met: { icon: 'check', label: 'chlStreakMetWeek' },
  frozen: { icon: 'pause', label: 'chlStreakFrozenWeek' },
  missed: { icon: 'remove', label: 'chlStreakMissedWeek' },
};

/** The last weeks as marks: met, frozen or missed differ by icon and by words, never by colour alone. */
function Weeks({ weeks }: { readonly weeks: readonly Week[] }) {
  const { theme } = useTheme();
  const { colors, radius, spacing, dimensions } = theme;
  return (
    <View style={{ gap: spacing.xs }}>
      <AppText variant="caption" tone="muted">
        {t('chlStreakRecent')}
      </AppText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {weeks.map((week) => (
          <View
            key={week.weekStart}
            accessible
            accessibilityLabel={tf(WEEK[week.status].label, { date: formatDate(week.weekStart) })}
            style={{
              width: dimensions.chipHeight,
              height: dimensions.chipHeight,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: radius.full,
              backgroundColor:
                week.status === 'met' ? colors.primaryContainer : colors.surfaceHighest,
            }}
          >
            <Icon
              name={WEEK[week.status].icon}
              role={week.status === 'met' ? 'onPrimaryContainer' : 'onSurfaceVariant'}
              size={dimensions.iconSmall}
            />
          </View>
        ))}
      </View>
    </View>
  );
}

function WeeksInARow({ weeks }: { readonly weeks: number }) {
  const { theme } = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: theme.spacing.md,
      }}
    >
      <Icon name="local_fire_department" role="primary" size={theme.dimensions.iconLarge} />
      <AppText variant="number" testID="streak-weeks">
        {formatNumber(weeks)}
      </AppText>
      <AppText>{wordsFor(weeks, 'chlStreakWeeksOne', 'chlStreakWeeks')}</AppText>
    </View>
  );
}

/**
 * The private weekly streak (PRD 17, AC39): it needs no challenge and there is no public board for it. A week of three visit
 * days counts; the current week is labelled as so far. One freeze a month keeps the run over the week that just closed.
 */
export function StreakCard({
  gymId,
  gymName,
}: {
  readonly gymId: string;
  readonly gymName: string;
}) {
  const [version, setVersion] = useState(0);
  const { state, reload } = useLoad(() => loadMyStreak(gymId), [gymId, version]);
  const command = useCommand(() => setVersion((n) => n + 1));
  const { profile } = useMember();
  const [freezing, setFreezing] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const name = challengeDisplayName(profile.displayName, null);

  async function send(kind: string, payload: Record<string, unknown>) {
    const done = await command.run(`${kind}:${JSON.stringify(payload)}`, (id) =>
      memberCommand({ id, gymId, kind, payload }),
    );
    if (done) setVersion((n) => n + 1);
  }

  return (
    <Card radius="hero">
      <AppText variant="title" accessibilityRole="header">
        {t('chlStreakTitle')}
      </AppText>
      <AppText tone="muted">{t('chlStreakPrivate')}</AppText>
      <LoadGate state={state} onRetry={reload}>
        {({ streak }) =>
          streak === null ? (
            <>
              <AppText>{t('chlStreakHidden')}</AppText>
              <AppButton
                label={t('chlStreakShow')}
                variant="secondary"
                loading={command.busy}
                onPress={() => void send('streak.display', { hidden: false })}
              />
            </>
          ) : (
            <>
              {notStarted(streak.weeks, streak.recent) ? (
                <AppText>
                  {streak.current.eligibleDays >= streak.current.target
                    ? tf('chlStreakStarts', { count: streak.current.eligibleDays })
                    : tf('chlStreakStart', { target: streak.current.target })}
                </AppText>
              ) : (
                <WeeksInARow weeks={streak.weeks} />
              )}
              <AppText variant="titleMedium">
                {tf('chlStreakCurrent', {
                  count: streak.current.eligibleDays,
                  target: streak.current.target,
                })}
              </AppText>
              <AppText variant="caption" tone="muted">
                {t('chlStreakCounts')}
              </AppText>
              {!notStarted(streak.weeks, streak.recent) && <Weeks weeks={streak.recent} />}
              {streak.adjustments.map((adjustment) => (
                <AppText key={adjustment.localDate} tone="muted">
                  {adjustmentText(adjustment)}
                </AppText>
              ))}
              {streak.freezeWeek !== null && freezeSaves(streak.recent) && (
                <>
                  <AppText>{t('chlStreakFreezeHint')}</AppText>
                  <AppButton
                    label={t('chlStreakFreeze')}
                    variant="secondary"
                    loading={command.busy}
                    onPress={() => setFreezing(streak.freezeWeek)}
                  />
                </>
              )}
              {streak.weeks > 0 && (
                <AppButton
                  label={t('chlStreakShare')}
                  icon="star"
                  onPress={() => setSharing(true)}
                />
              )}
              <AppButton
                label={t('chlStreakHide')}
                variant="outline"
                onPress={() => void send('streak.display', { hidden: true })}
              />
              {sharing && (
                <ShareCardSheet
                  visible
                  gymName={gymName}
                  memberName={name === CHALLENGE_RULES.fallbackName ? null : name}
                  achievements={[
                    {
                      key: 'streak',
                      label: t('chlStreakTitle'),
                      figure: formatNumber(streak.weeks),
                      caption: wordsFor(
                        streak.weeks,
                        'chlShareStreakCaptionOne',
                        'chlShareStreakCaption',
                      ),
                    },
                  ]}
                  onDismiss={() => setSharing(false)}
                />
              )}
            </>
          )
        }
      </LoadGate>
      <ErrorLine copyKey={command.error} />
      <Dialog
        visible={freezing !== null}
        title={t('chlStreakFreezeTitle')}
        message={tf('chlStreakFreezeBody', { date: freezing ? formatDate(freezing) : '' })}
        confirmLabel={t('chlStreakFreezeConfirm')}
        cancelLabel={t('chlCancel')}
        onConfirm={() => {
          const weekStart = freezing;
          setFreezing(null);
          if (weekStart) void send('streak.freeze', { weekStart });
        }}
        onCancel={() => setFreezing(null)}
      />
    </Card>
  );
}
