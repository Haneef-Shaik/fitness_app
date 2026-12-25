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

const unitOf = (key: FigureRow['key']): MeasureUnit => (key === 'kcal' ? 'kcal' : 'g');
const labelOf = (key: FigureRow['key']): CopyKey => (key === 'kcal' ? 'calories' : key);

/** The sentence under a figure: what is left, or how far over target the day is. */
export function remainingText(row: FigureRow): string | null {
  const line = row.remaining;
  if (!line) return null;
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
 * H-01's summary card: the protein ring and each nutrient's known figure against its target. A value no
 * item states is a dash, never zero (AC18); an incomplete value is a known subtotal and says so, with how many items state
 * it; over target is allowed and stated.
 */
export function DiaryCard({ figures }: { figures: DayFigures }) {
  const { theme } = useTheme();
  const protein = figures.rows.find((row) => row.key === 'protein')!;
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
        {protein.known === null ? (
          <View
            style={{ alignItems: 'center', gap: theme.spacing.xs, minWidth: theme.dimensions.ring }}
          >
            <AppText variant="numberSmall">—</AppText>
            <AppText variant="caption" tone="muted">
              {t('protein')}
            </AppText>
          </View>
        ) : (
          <ProgressRing
            value={protein.known}
            target={protein.target}
            label={t('protein')}
            unit={t('unitG')}
            incomplete={protein.incomplete}
          />
        )}
        <View
          style={{ gap: theme.spacing.md, flex: 1, minWidth: theme.dimensions.summaryMinWidth }}
        >
          {figures.rows.map((row) => (
            <FigureLine key={row.key} row={row} />
          ))}
        </View>
      </View>
      <TargetsLink figures={figures} />
    </Card>
  );
}

function FigureLine({ row }: { row: FigureRow }) {
  const unit = unitOf(row.key);
  const remaining = remainingText(row);
  return (
    <View testID={`figure-${row.key}`}>
      <AppText variant="caption" tone="muted">
        {t(labelOf(row.key))}
      </AppText>
      <AppText variant="title">
        {row.target === null
          ? formatMeasure(row.known, unit)
          : tf('foodTargetOf', {
              known: formatMeasureNumber(row.known, unit),
              target: formatMeasure(row.target, unit),
            })}
      </AppText>
      {remaining && (
        <AppText variant="caption" tone="muted">
          {remaining}
        </AppText>
      )}
      {row.incomplete && row.known !== null && (
        <AppText variant="caption" tone="muted">
          {t('incomplete')}
        </AppText>
      )}
      {row.coverage && (
        <AppText variant="caption" tone="muted">
          {tf('coverageKnown', { known: row.coverage.known, total: row.coverage.total })}
        </AppText>
      )}
    </View>
  );
}
