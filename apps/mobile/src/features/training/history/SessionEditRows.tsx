import { Pressable, TextInput, View } from 'react-native';
import type { Exercise, PerformedSet } from '@fitlog/domain';
import { t, tf, unitLabel } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Icon } from '@/ui';
import { selectionColor } from '@/ui/selection';
import { useTextStyle } from '@/ui/text-style';
import { setValueText } from '../logger/logger-model';
import { isLifting, type DraftRow } from './session-edit-model';

/** A compact number box of F-04: the value, its unit beside it, and a name for the screen reader that says which set. */
function NumberBox({
  label,
  unit,
  value,
  onChangeText,
  inputMode,
  bad,
  testID,
}: {
  label: string;
  unit: string;
  value: string;
  onChangeText: (value: string) => void;
  inputMode: 'numeric' | 'decimal';
  bad: boolean;
  testID?: string;
}) {
  const { theme } = useTheme();
  const { colors, radius, spacing, dimensions } = theme;
  const type = useTextStyle('body');
  return (
    <View
      style={{
        flex: 1,
        minWidth: 88,
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        minHeight: dimensions.buttonHeight,
        paddingHorizontal: spacing.sm,
        borderRadius: radius.lg,
        borderWidth: dimensions.border,
        borderColor: bad ? colors.error : colors.outline,
        backgroundColor: colors.surfaceHigh,
      }}
    >
      <TextInput
        testID={testID}
        value={value}
        onChangeText={onChangeText}
        inputMode={inputMode}
        allowFontScaling={false}
        accessibilityLabel={label}
        selectTextOnFocus
        selectionColor={selectionColor(colors)}
        style={[type, { flex: 1, color: colors.onSurface, minWidth: 0, padding: 0 }]}
      />
      <AppText variant="caption" tone="muted">
        {unit}
      </AppText>
    </View>
  );
}

export interface SetEditRowProps {
  n: number;
  set: PerformedSet;
  exercise: Exercise;
  row: DraftRow;
  bad: boolean;
  unit: 'kg' | 'lb';
  onChange: (patch: Partial<DraftRow>) => void;
  onDetails: () => void;
}

/** One set of F-04: its number, load and reps to type in, and the bin; a removed set is struck through with Put back. */
export function SetEditRow({
  n,
  set,
  exercise,
  row,
  bad,
  unit,
  onChange,
  onDetails,
}: SetEditRowProps) {
  const { theme } = useTheme();
  const { colors, spacing, dimensions } = theme;
  const badge = (
    <View
      style={{
        width: dimensions.touchTarget * 0.75,
        height: dimensions.touchTarget * 0.75,
        borderRadius: dimensions.touchTarget,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: row.removed ? colors.surfaceHigh : colors.secondaryContainer,
      }}
    >
      <AppText variant="label" tone={row.removed ? 'muted' : 'default'}>
        {String(n)}
      </AppText>
    </View>
  );
  // A row wraps instead of squeezing its boxes when the text is large.
  const frame = {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
  } as const;
  if (row.removed)
    return (
      <View style={frame} testID={`set-row-${set.id}`}>
        {badge}
        <View style={{ flex: 1 }}>
          <AppText tone="muted" style={{ textDecorationLine: 'line-through' }}>
            {setValueText(set, exercise, unit)}
          </AppText>
          <AppText variant="caption" tone="muted">
            {t('sessionEditRemovedNote')}
          </AppText>
        </View>
        <Pressable
          onPress={() => onChange({ removed: false })}
          accessibilityRole="button"
          accessibilityLabel={tf('sessionEditRestore', { n: String(n) })}
          style={{
            minHeight: dimensions.touchTarget,
            justifyContent: 'center',
            paddingHorizontal: spacing.sm,
          }}
        >
          <AppText tone="accent">{t('sessionEditPutBack')}</AppText>
        </Pressable>
      </View>
    );
  const remove = (
    <Pressable
      onPress={() => onChange({ removed: true })}
      accessibilityRole="button"
      accessibilityLabel={tf('sessionEditRemove', { n: String(n) })}
      style={{
        minHeight: dimensions.touchTarget,
        minWidth: dimensions.touchTarget,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Icon name="delete" role="onSurfaceVariant" />
    </Pressable>
  );
  if (!isLifting(exercise))
    return (
      <View style={frame} testID={`set-row-${set.id}`}>
        {badge}
        <Pressable
          onPress={onDetails}
          accessibilityRole="button"
          accessibilityLabel={`${setValueText(set, exercise, unit)}, ${t('sessionEditDetails')}`}
          style={{ flex: 1, minHeight: dimensions.touchTarget, justifyContent: 'center' }}
        >
          <AppText>{setValueText(set, exercise, unit)}</AppText>
          <AppText variant="caption" tone="accent">
            {t('sessionEditDetails')}
          </AppText>
        </Pressable>
        {remove}
      </View>
    );
  return (
    <View style={frame} testID={`set-row-${set.id}`}>
      {badge}
      <NumberBox
        testID={`load-${set.id}`}
        label={tf('sessionEditLoadLabel', { unit: unitLabel(unit), n: String(n) })}
        unit={unitLabel(unit)}
        value={row.load}
        onChangeText={(load) => onChange({ load })}
        inputMode="decimal"
        bad={bad}
      />
      <NumberBox
        testID={`reps-${set.id}`}
        label={tf('sessionEditRepsLabel', { n: String(n) })}
        unit={t('reps').toLowerCase()}
        value={row.reps}
        onChangeText={(reps) => onChange({ reps })}
        inputMode="numeric"
        bad={bad}
      />
      {remove}
    </View>
  );
}
