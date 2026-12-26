import { useMemo } from 'react';
import { Pressable, View } from 'react-native';
import { sessionSummary, type PerformedSet, type WorkoutSession } from '@fitlog/domain';
import {
  formatCount,
  formatDate,
  formatMeasureNumber,
  formatNumber,
  liftedFromKg,
  liftedUnit,
  t,
  tf,
  unitLabel,
} from '@/lib/i18n';
import { Pop } from '@/motion';
import { useTheme } from '@/theme';
import { AppButton, AppText, Icon, ShapeBadge } from '@/ui';
import type { IconName } from '@/ui/icon-glyphs';
import { workoutMuscles } from '../body-map/body-map-model';
import { mainText, secondaryText } from '../body-map/body-map-text';
import { RoleBodyMap } from '../body-map/MuscleBodyMaps';
import { completedRecords } from './live-record';
import { clockText, liveSetsOf, setValueText, type WeightUnit } from './logger-model';
import { IconButton, LoggerFrame } from './LoggerFrame';

function Tile({
  icon,
  label,
  figure,
  unit,
  caption,
  accent = false,
  testID,
}: {
  icon: IconName;
  label: string;
  figure: string;
  unit?: string | undefined;
  /** Only what the figure does not say already. */
  caption?: string | undefined;
  accent?: boolean;
  testID?: string;
}) {
  const { theme } = useTheme();
  return (
    <View
      testID={testID}
      style={{
        flex: 1,
        minWidth: theme.dimensions.summaryMinWidth,
        gap: theme.spacing.xs,
        padding: theme.spacing.lg,
        borderRadius: theme.radius.card,
        backgroundColor: theme.colors.surfaceContainer,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
        <Icon
          name={icon}
          role={accent ? 'dataGold' : 'onSurfaceVariant'}
          size={theme.dimensions.iconSmall}
        />
        <AppText variant="labelLarge" tone="muted">
          {label}
        </AppText>
      </View>
      <View
        testID="tile-figure"
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'flex-end',
          columnGap: theme.spacing.xs,
        }}
      >
        <AppText variant="numberLarge" style={accent ? { color: theme.colors.dataGold } : null}>
          {figure}
        </AppText>
        {unit && (
          <AppText variant="labelLarge" tone="muted">
            {unit}
          </AppText>
        )}
      </View>
      {caption && (
        <AppText variant="bodySmall" tone="muted">
          {caption}
        </AppText>
      )}
    </View>
  );
}

/**
 * E-08: the finished workout. Four numbers, and only New bests in the accent. Every figure is the
 * workout's own: no invented streak, comparison or gym name. Records are provisional until the
 * workout has synced (PRD 7.1: an offline finish is provisional).
 */
export function WorkoutComplete({
  workout,
  sessions,
  unit,
  onDone,
  onEditSet,
  onDelete,
}: {
  workout: WorkoutSession;
  sessions: readonly WorkoutSession[];
  unit: WeightUnit;
  onDone: () => void;
  onEditSet: (set: PerformedSet) => void;
  onDelete: () => void;
}) {
  const { theme } = useTheme();
  const summary = sessionSummary(workout);
  const records = useMemo(() => completedRecords(sessions, workout), [sessions, workout]);
  const warmups = workout.sets.filter((s) => !s.deletedAt && s.type === 'warmup').length;
  const exercises = formatCount('exerciseCount', summary.exerciseCount);
  const synced = workout.syncState === 'synced';
  const muscles = workoutMuscles(workout);
  const trained = workout.instances.filter((i) => liveSetsOf(workout, i.id).length > 0);
  const worked = muscles.primary.length > 0 || muscles.secondary.length > 0;
  return (
    <LoggerFrame
      header={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
          <IconButton icon="close" label={t('close')} onPress={onDone} />
          <AppText variant="titleLarge" accessibilityRole="header" style={{ flex: 1 }}>
            {t('workoutComplete')}
          </AppText>
        </View>
      }
      footer={<AppButton label={t('completeDone')} icon="check" size="logger" onPress={onDone} />}
    >
      <View testID="workout-complete" style={{ alignItems: 'center', gap: theme.spacing.sm }}>
        <Pop from={0.4}>
          <ShapeBadge icon="check" tone="tonal" shape="cookie12" size={theme.dimensions.heroArt} />
        </Pop>
        <AppText variant="displaySmall" style={{ textAlign: 'center' }}>
          {tf('completeTitle', { name: workout.name })}
        </AppText>
        <AppText variant="bodyMedium" tone="muted">
          {formatDate(workout.localDate, 'full')}
        </AppText>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.md }}>
        <Tile
          icon="monitoring"
          label={t('completeVolume')}
          figure={formatMeasureNumber(
            summary.volume === null ? null : liftedFromKg(summary.volume, unit),
            liftedUnit(unit),
          )}
          unit={summary.volume === null ? undefined : unitLabel(liftedUnit(unit))}
          caption={summary.volume === null ? t('completeNoVolume') : undefined}
        />
        <Tile
          testID="complete-records"
          icon="trophy"
          label={t('completeRecords')}
          figure={formatNumber(records.length)}
          caption={records.length ? records.join(', ') : t('completeNoRecords')}
          accent={records.length > 0}
        />
        <Tile
          icon="check_circle"
          label={t('completeSets')}
          figure={formatNumber(summary.workingSets)}
          caption={
            warmups
              ? tf('loggerPair', {
                  first: exercises,
                  second: tf('completeWarmups', { warmups: formatCount('warmupCount', warmups) }),
                })
              : exercises
          }
        />
        <Tile icon="timer" label={t('completeTime')} figure={clockText(summary.durationSeconds)} />
      </View>
      <AppText
        testID={synced ? 'complete-synced' : 'complete-provisional'}
        variant="bodyMedium"
        tone="muted"
      >
        {t(synced ? 'completeSynced' : 'completeProvisional')}
      </AppText>
      {worked && (
        <View style={{ gap: theme.spacing.sm }}>
          <AppText variant="titleMedium">{t('bodyMapTitle')}</AppText>
          <Pop from={0.9}>
            <RoleBodyMap {...muscles} />
          </Pop>
          {muscles.primary.length > 0 && <AppText>{mainText(muscles.primary)}</AppText>}
          {muscles.secondary.length > 0 && (
            <AppText tone="muted">{secondaryText(muscles.secondary)}</AppText>
          )}
        </View>
      )}
      <AppText variant="titleMedium">{t('completeSetList')}</AppText>
      {trained.map((item) => (
        <View key={item.id} style={{ gap: theme.spacing.xs }}>
          <AppText variant="labelLarge">{item.exercise.name}</AppText>
          {liveSetsOf(workout, item.id).map((s, i) => {
            const value = setValueText(s, item.exercise, unit);
            return (
              <Pressable
                key={s.id}
                accessibilityRole="button"
                accessibilityLabel={tf('loggerSetDone', { n: formatNumber(i + 1), value })}
                onPress={() => onEditSet(s)}
                style={{ minHeight: theme.dimensions.touchTarget, justifyContent: 'center' }}
              >
                <AppText>
                  {tf('loggerPair', {
                    first: tf('loggerSetN', { n: formatNumber(i + 1) }),
                    // Only a set that is not a normal one says what it was.
                    second:
                      s.type === 'working'
                        ? value
                        : tf('loggerPair', { first: value, second: t(s.type) }),
                  })}
                </AppText>
              </Pressable>
            );
          })}
        </View>
      ))}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('deleteWorkout')}
        onPress={onDelete}
        style={{
          minHeight: theme.dimensions.touchTarget,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <AppText variant="label" tone="muted">
          {t('deleteWorkout')}
        </AppText>
      </Pressable>
    </LoggerFrame>
  );
}
