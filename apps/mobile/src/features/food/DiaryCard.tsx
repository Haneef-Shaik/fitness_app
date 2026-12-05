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
  return tf(
    line.kind === 'left' ? 'foodLeft' : line.kind === 'over' ? 'foodOver' : 'foodOverAtLeast',
    { value },
  );
}

/**
 * H-01's summary card: the protein ring and each nutrient's known figure against its target. An unlogged day is "Not
 * logged" with dashes; a value no item states is a dash, never zero (AC18); an incomplete value is a known subtotal and
 * says so, with how many items state it; over target is allowed and stated.
 */
export function DiaryCard({ figures }: { figures: DayFigures }) {
  const { theme } = useTheme();
  const protein = figures.rows.find((row) => row.key === 'protein')!;
  return (
    <Card testID="diary-card">
      {!figures.logged && <Chip label={t('foodNotLoggedDay')} tone="neutral" />}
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
      {row.incomplete && (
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
