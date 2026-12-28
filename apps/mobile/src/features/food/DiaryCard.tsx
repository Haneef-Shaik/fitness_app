import { useRouter } from 'expo-router';
import { View } from 'react-native';
import {
  formatMeasure,
  formatMeasureNumber,
  t,
  tf,
  type CopyKey,
  type MeasureUnit,
} from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Card, Chip } from '@/ui';
import { ProgressRing } from '@/ui/ProgressRing';
import type { DayFigures, FigureRow } from './food-diary';

/** The calories column stays narrow enough for the other figures beside it on a small phone. */
const CALORIES_MAX_WIDTH = 152;

const unitOf = (key: FigureRow['key']): MeasureUnit => (key === 'kcal' ? 'kcal' : 'g');
const labelOf = (key: FigureRow['key']): CopyKey => (key === 'kcal' ? 'calories' : key);

/** The sentence under a figure: what is left, or how far over target the day is. */
export function remainingText(row: FigureRow): string | null {
  const line = row.remaining;
  if (!line) return null;
  if (line.kind === 'reached') return t('todayTargetReached');
  const value = formatMeasure(line.amount, unitOf(row.key));
  // More protein than the target is the aim met, not a limit passed.
  const reached = row.key === 'protein';
  if (line.kind === 'left') return tf('foodLeft', { value });
  if (line.kind === 'over') return tf(reached ? 'foodReached' : 'foodOver', { value });
  return tf(reached ? 'foodReachedAtLeast' : 'foodOverAtLeast', { value });
}

/** The day's targets in one line, only those that are set; null when there are none. */
function targetsLine(figures: DayFigures): string | null {
  const set = figures.rows.filter((row) => row.target !== null);
  if (!set.length) return null;
  const parts = set.map((row) =>
    row.key === 'kcal'
      ? formatMeasure(row.target, 'kcal')
      : `${t(labelOf(row.key))} ${formatMeasure(row.target, 'g')}`,
  );
  return tf('foodTargetLine', { value: parts.join(' · ') });
}

/** The way from the diary to the targets it is measured against. */
function TargetsLink({ figures }: { figures: DayFigures }) {
  const router = useRouter();
  const some = figures.rows.some((row) => row.target !== null);
  return (
    <Chip
      label={t(some ? 'foodTargetsEdit' : 'foodTargetsSet')}
      icon="edit"
      tone="neutral"
      onPress={() => router.push('/nutrition-targets')}
    />
  );
}

/** H-01 on a day with nothing logged: one line saying so, never zeros (AC18), and what the day is aiming for. */
export function EmptyDayCard({ figures }: { figures: DayFigures }) {
  const targets = targetsLine(figures);
  return (
    <Card testID="diary-card">
      <AppText variant="titleMedium">{t('foodDayEmptyTitle')}</AppText>
      {targets && <AppText tone="muted">{targets}</AppText>}
      <TargetsLink figures={figures} />
    </Card>
  );
}

/**
 * H-01's summary card: calories in the ring, with protein, carbs and fat beside them, each against its target, in whole
 * figures. A value no item states is a dash, never zero (AC18); an incomplete value is a known subtotal and says so, with
 * how many items state it; over target is allowed and stated.
 */
export function DiaryCard({ figures }: { figures: DayFigures }) {
  const { theme } = useTheme();
  const calories = figures.rows.find((row) => row.key === 'kcal')!;
  return (
    <Card testID="diary-card">
      <View
        style={{
          flexDirection: 'row',
          gap: theme.spacing.xl,
          alignItems: 'center',
          flexWrap: 'wrap',
        }}
      >
        <Calories row={calories} />
        <View
          style={{ gap: theme.spacing.md, flex: 1, minWidth: theme.dimensions.summaryMinWidth }}
        >
          {figures.rows
            .filter((row) => row !== calories)
            .map((row) => (
              <FigureLine key={row.key} row={row} />
            ))}
        </View>
      </View>
      <TargetsLink figures={figures} />
    </Card>
  );
}

/** A macro against its target: "89 of 150 g", or the figure alone when there is no target. */
const figureText = (row: FigureRow) =>
  row.target === null
    ? formatMeasure(row.known, unitOf(row.key))
    : tf('foodTargetOf', {
        known: formatMeasureNumber(row.known, unitOf(row.key)),
        target: formatMeasure(row.target, unitOf(row.key)),
      });

/** How much of the day the figure stands for when an item does not state the value. */
const coverageOf = (row: FigureRow) =>
  [
    row.incomplete && row.known !== null ? t('incomplete') : null,
    row.coverage && tf('coverageKnown', { known: row.coverage.known, total: row.coverage.total }),
  ].filter((note): note is string => !!note);

/** The day's calories, said once in the ring, then what is left and the target. An unknown total has no ring to fill. */
function Calories({ row }: { row: FigureRow }) {
  const { theme } = useTheme();
  const centred = { textAlign: 'center' as const };
  const remaining = remainingText(row);
  const target =
    row.target === null ? null : tf('foodTargetLine', { value: formatMeasure(row.target, 'kcal') });
  return (
    <View
      testID="figure-kcal"
      style={{ alignItems: 'center', gap: theme.spacing.xs, maxWidth: CALORIES_MAX_WIDTH }}
    >
      {row.known === null ? (
        <>
          <AppText variant="caption" tone="muted">
            {t('calories')}
          </AppText>
          <AppText variant="title">{formatMeasure(null, 'kcal')}</AppText>
        </>
      ) : (
        <ProgressRing
          value={row.known}
          target={row.target}
          label={t('calories')}
          unit={t('unitKcal')}
          incomplete={row.incomplete}
        />
      )}
      {remaining && (
        <AppText variant="titleSmall" style={centred}>
          {remaining}
        </AppText>
      )}
      {[target, ...coverageOf(row)].filter(Boolean).map((note) => (
        <AppText key={note} variant="caption" tone="muted" style={centred}>
          {note}
        </AppText>
      ))}
    </View>
  );
}

function FigureLine({ row }: { row: FigureRow }) {
  return (
    <View testID={`figure-${row.key}`}>
      <AppText variant="caption" tone="muted">
        {t(labelOf(row.key))}
      </AppText>
      <AppText variant="title">{figureText(row)}</AppText>
      {[remainingText(row), ...coverageOf(row)].filter(Boolean).map((note) => (
        <AppText key={note} variant="caption" tone="muted">
          {note}
        </AppText>
      ))}
    </View>
  );
}
