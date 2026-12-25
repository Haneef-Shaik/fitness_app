import { useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { formatDate, monthName, t, tf, weekdayName } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText } from './AppText';
import { Icon } from './Icon';
import { Sheet } from './Sheet';
import {
  YEARS_PER_PAGE,
  dayAllowed,
  isoDate,
  monthAllowed,
  monthCells,
  monthOf,
  shiftMonth,
  yearAllowed,
  yearOf,
  yearPage,
} from './date-grid';
import type { IconName } from './icon-glyphs';

interface Range {
  /** The first and last date that can be chosen, YYYY-MM-DD, both included. */
  min: string;
  max: string;
}
type Stage = 'year' | 'month' | 'day';
/** A Monday, so the seven days from it head the grid in the product week's order. */
const MONDAY = { year: 2024, month: 1, day: 1 };

/**
 * A date chosen on a calendar: the field opens a sheet that asks for the year, then the month, then the day, so a date decades
 * away is three taps and not a scroll through months. The value is a stable local date (YYYY-MM-DD) and is shown in words, so
 * the day and the month can never be read the wrong way round. A day outside the range cannot be pressed.
 */
export function DateField({
  label,
  value,
  onChange,
  placeholder,
  openYear,
  error,
  min,
  max,
}: Range & {
  label: string;
  /** YYYY-MM-DD, or '' while nothing is chosen. */
  value: string;
  onChange: (date: string) => void;
  placeholder: string;
  /** The year whose page is shown first while nothing is chosen. */
  openYear: number;
  error?: string;
}) {
  const { theme } = useTheme();
  const { colors, spacing, radius, dimensions } = theme;
  const [open, setOpen] = useState(false);
  const shown = value ? formatDate(value, 'long') : placeholder;
  return (
    <View style={{ gap: spacing.sm }}>
      <AppText variant="label">{label}</AppText>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${shown}`}
        onPress={() => setOpen(true)}
        style={({ pressed }) => ({
          alignSelf: 'stretch',
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.md,
          minHeight: dimensions.buttonHeight,
          padding: spacing.lg,
          borderRadius: radius.lg,
          borderWidth: dimensions.border,
          borderColor: error ? colors.error : colors.outline,
          backgroundColor: pressed ? colors.surfaceHighest : colors.surfaceHigh,
        })}
      >
        <Icon name="calendar_month" role="onSurfaceVariant" />
        <AppText tone={value ? 'default' : 'muted'} style={{ flex: 1 }}>
          {shown}
        </AppText>
        <Icon name="expand_more" role="onSurfaceVariant" />
      </Pressable>
      {!!error && (
        <AppText tone="error" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      )}
      <Sheet
        visible={open}
        title={label}
        closeLabel={t('close')}
        onDismiss={() => setOpen(false)}
        testID="date-sheet"
      >
        {open && (
          <Calendar
            value={value}
            openYear={openYear}
            min={min}
            max={max}
            onPick={(date) => {
              setOpen(false);
              onChange(date);
            }}
          />
        )}
      </Sheet>
    </View>
  );
}

function Calendar({
  value,
  openYear,
  min,
  max,
  onPick,
}: Range & { value: string; openYear: number; onPick: (date: string) => void }) {
  const [stage, setStage] = useState<Stage>(value ? 'day' : 'year');
  const [at, setAt] = useState({
    year: value ? yearOf(value) : openYear,
    month: value ? monthOf(value) : 1,
  });
  const range = { min, max };
  if (stage === 'year')
    return (
      <Years
        {...range}
        year={at.year}
        selected={value ? yearOf(value) : null}
        onPick={(year) => {
          setAt({ ...at, year });
          setStage('month');
        }}
      />
    );
  if (stage === 'month')
    return (
      <>
        <Heading onYear={() => setStage('year')} year={at.year} />
        <Months
          {...range}
          year={at.year}
          selected={value && yearOf(value) === at.year ? monthOf(value) : null}
          onPick={(month) => {
            setAt({ ...at, month });
            setStage('day');
          }}
        />
      </>
    );
  return (
    <>
      <Heading
        onYear={() => setStage('year')}
        onMonth={() => setStage('month')}
        year={at.year}
        month={at.month}
        step={{ ...range, onStep: setAt }}
      />
      <Days {...range} year={at.year} month={at.month} selected={value} onPick={onPick} />
    </>
  );
}

function Years({
  year,
  selected,
  min,
  max,
  onPick,
}: Range & { year: number; selected: number | null; onPick: (year: number) => void }) {
  const [page, setPage] = useState(year);
  const years = yearPage(page);
  const first = years[0] as number;
  const last = first + YEARS_PER_PAGE - 1;
  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Step
          icon="arrow_back"
          label={t('dateEarlierYears')}
          disabled={!yearAllowed(first - 1, min, max)}
          onPress={() => setPage(first - 1)}
        />
        <AppText
          variant="label"
          accessibilityLiveRegion="polite"
          style={{ flex: 1, textAlign: 'center' }}
        >
          {tf('dateYearsShown', {
            first: Math.max(first, yearOf(min)),
            last: Math.min(last, yearOf(max)),
          })}
        </AppText>
        <Step
          icon="arrow_forward"
          label={t('dateLaterYears')}
          disabled={!yearAllowed(last + 1, min, max)}
          onPress={() => setPage(last + 1)}
        />
      </View>
      <Grid columns={4}>
        {years.map((item) =>
          yearAllowed(item, min, max) ? (
            <Cell
              key={item}
              text={String(item)}
              selected={item === selected}
              onPress={() => onPick(item)}
            />
          ) : null,
        )}
      </Grid>
    </>
  );
}

function Months({
  year,
  selected,
  min,
  max,
  onPick,
}: Range & { year: number; selected: number | null; onPick: (month: number) => void }) {
  return (
    <Grid columns={3}>
      {Array.from({ length: 12 }, (_, index) => index + 1).map((month) => (
        <Cell
          key={month}
          text={monthName(month, 'short')}
          label={monthName(month, 'long')}
          selected={month === selected}
          disabled={!monthAllowed(year, month, min, max)}
          onPress={() => onPick(month)}
        />
      ))}
    </Grid>
  );
}

function Days({
  year,
  month,
  selected,
  min,
  max,
  onPick,
}: Range & { year: number; month: number; selected: string; onPick: (date: string) => void }) {
  return (
    <Grid columns={7}>
      {Array.from({ length: 7 }, (_, index) => {
        const date = isoDate(MONDAY.year, MONDAY.month, MONDAY.day + index);
        return (
          <AppText
            key={`head-${index}`}
            variant="caption"
            tone="muted"
            accessibilityLabel={weekdayName(date, 'long')}
            style={{ textAlign: 'center' }}
          >
            {weekdayName(date, 'narrow')}
          </AppText>
        );
      })}
      {monthCells(year, month).map((day, index) => {
        if (day === null) return <View key={`blank-${index}`} />;
        const date = isoDate(year, month, day);
        return (
          <Cell
            key={date}
            text={String(day)}
            label={formatDate(date, 'long')}
            selected={date === selected}
            disabled={!dayAllowed(year, month, day, min, max)}
            onPress={() => onPick(date)}
          />
        );
      })}
    </Grid>
  );
}

/** Where the calendar is: the year and month as buttons that go back to choosing them, and the steps to the next month. */
function Heading({
  year,
  month,
  onYear,
  onMonth,
  step,
}: {
  year: number;
  month?: number;
  onYear: () => void;
  onMonth?: () => void;
  step?: Range & { onStep: (next: { year: number; month: number }) => void };
}) {
  const { theme } = useTheme();
  const before = month ? shiftMonth(year, month, -1) : null;
  const after = month ? shiftMonth(year, month, 1) : null;
  const allowed = (at: { year: number; month: number } | null) =>
    !!at && !!step && monthAllowed(at.year, at.month, step.min, step.max);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      {step && before && (
        <Step
          icon="arrow_back"
          label={t('datePreviousMonth')}
          disabled={!allowed(before)}
          onPress={() => step.onStep(before)}
        />
      )}
      <View
        style={{
          flex: 1,
          flexDirection: 'row',
          flexWrap: 'wrap',
          justifyContent: 'center',
          gap: theme.spacing.sm,
        }}
      >
        {month !== undefined && onMonth && (
          <Jump
            text={monthName(month, 'long')}
            label={`${t('dateChooseMonth')}: ${monthName(month, 'long')}`}
            onPress={onMonth}
          />
        )}
        <Jump text={String(year)} label={`${t('dateChooseYear')}: ${year}`} onPress={onYear} />
      </View>
      {step && after && (
        <Step
          icon="arrow_forward"
          label={t('dateNextMonth')}
          disabled={!allowed(after)}
          onPress={() => step.onStep(after)}
        />
      )}
    </View>
  );
}

function Jump({ text, label, onPress }: { text: string; label: string; onPress: () => void }) {
  const { theme } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.spacing.xs,
        minHeight: theme.dimensions.touchTarget,
        paddingHorizontal: theme.spacing.md,
        borderRadius: theme.radius.full,
        backgroundColor: theme.colors.surfaceHighest,
      }}
    >
      <AppText variant="label">{text}</AppText>
      <Icon name="expand_more" role="onSurface" size={theme.dimensions.iconSmall} />
    </Pressable>
  );
}

function Step({
  icon,
  label,
  disabled,
  onPress,
}: {
  icon: IconName;
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  const { theme } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{
        width: theme.dimensions.touchTarget,
        height: theme.dimensions.touchTarget,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Icon name={icon} role={disabled ? 'outline' : 'onSurface'} />
    </Pressable>
  );
}

function Grid({ columns, children }: { columns: number; children: ReactNode[] | ReactNode }) {
  const cells = (Array.isArray(children) ? children.flat() : [children]) as ReactNode[];
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
      {cells.map((cell, index) => (
        <View key={index} style={{ width: `${100 / columns}%` }}>
          {cell}
        </View>
      ))}
    </View>
  );
}

/** One year, month or day. The chosen one is filled and ringed, so colour is not its only sign. */
function Cell({
  text,
  label = text,
  selected,
  disabled = false,
  onPress,
}: {
  text: string;
  label?: string;
  selected: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const { theme } = useTheme();
  const ink = disabled ? 'outline' : selected ? 'onPrimaryContainer' : 'onSurface';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected, disabled }}
      aria-selected={selected}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: theme.dimensions.touchTarget,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: theme.radius.full,
        borderWidth: theme.dimensions.focusRing,
        borderColor: selected ? theme.colors.primary : 'transparent',
        backgroundColor: selected
          ? theme.colors.primaryContainer
          : pressed
            ? theme.colors.surfaceHighest
            : undefined,
      })}
    >
      <AppText variant="label" style={{ color: theme.colors[ink] }}>
        {text}
      </AppText>
    </Pressable>
  );
}
