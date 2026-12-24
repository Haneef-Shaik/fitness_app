import { useMemo } from 'react';
import { Pressable, View } from 'react-native';
import { sessionSummary, type PerformedSet, type WorkoutSession } from '@fitlog/domain';
import {
  formatCount,
  formatDate,
  formatMeasureNumber,
  formatNumber,
  t,
  tf,
  unitLabel,
  withUnit,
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
  caption: string;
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
      <AppText variant="bodySmall" tone="muted">
        {caption}
      </AppText>
    </View>
  );
}

/**
 * E-08: the finished workout. Four numbers, and only Records in the accent. Every figure is the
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
  const minutes = withUnit(formatNumber(Math.round(summary.durationSeconds / 60)), 'min');
  const synced = workout.syncState === 'synced';
  const muscles = workoutMuscles(workout);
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
          {tf('completeMeta', { date: formatDate(workout.localDate, 'medium'), duration: minutes })}
        </AppText>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.md }}>
        <Tile
          icon="monitoring"
          label={t('completeVolume')}
          figure={
            summary.volume === null
              ? formatMeasureNumber(null, 'kgReps')
              : formatMeasureNumber(summary.volume, 'kgReps')
          }
          unit={summary.volume === null ? undefined : unitLabel('kgReps')}
          caption={summary.volume === null ? t('completeNoVolume') : t('volume')}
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
          caption={formatCount('workingSetCount', summary.workingSets)}
        />
        <Tile
          icon="timer"
          label={t('completeTime')}
          figure={clockText(summary.durationSeconds)}
          caption={formatCount('exerciseCount', summary.exerciseCount)}
        />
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
      {workout.instances.map((item) => (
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
                    second: tf('loggerPair', { first: value, second: t(s.type) }),
                  })}
                </AppText>
              </Pressable>
            );
          })}
        </View>
      ))}
      <AppButton label={t('deleteWorkout')} variant="secondary" onPress={onDelete} />
    </LoggerFrame>
  );
}
