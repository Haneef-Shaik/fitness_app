import { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { View } from 'react-native';
import { bodyLatest } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { formatDate, formatDay, labelWithUnit, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import {
  AppButton,
  AppText,
  Banner,
  Card,
  DateField,
  Dialog,
  Field,
  Header,
  ListRow,
  Screen,
  ShapeBadge,
} from '@/ui';
import { healthAppName } from '@/features/health/names';
import { BODY_FIELDS, metricFromParam, metricValue, type BodyField } from './body-model';
import { fieldName, metricFigure, metricText, type Units } from './body-text';
import { OLDEST_DATE } from './RangePicker';
import { useBodyEntry } from './use-body-entry';
import { useBodyFields } from './use-body-fields';

const fieldLabel = (field: BodyField, units: Units) =>
  field === 'weight'
    ? labelWithUnit(fieldName(field), units.weightUnit)
    : field === 'bodyFat'
      ? t('bodyFatLabel')
      : labelWithUnit(fieldName(field), units.lengthUnit);

type Entry = ReturnType<typeof useBodyEntry>;

/** One number. What it was last time is a hint in the empty field, never a value that could be saved by mistake. */
function NumberField({
  field,
  entry,
  editingId,
}: {
  field: BodyField;
  entry: Entry;
  editingId: string | undefined;
}) {
  const { data } = useMember();
  const { theme } = useTheme();
  const metric = metricFromParam(field)!;
  // Last time as of the day being entered: a later weigh-in is not "last time" for an older one.
  const last = bodyLatest(
    data.body.filter((e) => e.id !== editingId && e.localDate <= entry.date),
    metric,
  );
  const hint = last
    ? {
        placeholder: `${Math.round(metricFigure(metric, last.value, entry.units).value * 100) / 100}`,
      }
    : {};
  return (
    <View style={{ gap: theme.spacing.sm }}>
      <Field
        label={fieldLabel(field, entry.units)}
        value={entry.values[field]}
        inputMode="decimal"
        {...hint}
        onChangeText={(text) => entry.enter(field, text)}
      />
      {last && (
        <AppText variant="bodyMedium" tone="muted">
          {tf('bodyLastTime', {
            value: metricText(metric, last.value, entry.units),
            date: formatDay(last.localDate, entry.today),
          })}
        </AppText>
      )}
    </View>
  );
}

/** What was saved, and the ways on. */
function SavedEntry({ id, date, units }: { id: string; date: string; units: Units }) {
  const { data } = useMember();
  const router = useRouter();
  const entry = data.body.find((e) => e.id === id);
  const lines = BODY_FIELDS.flatMap((field) => {
    const metric = metricFromParam(field)!;
    const value = entry ? metricValue(entry, metric) : null;
    return value === null ? [] : [`${fieldName(field)}: ${metricText(metric, value, units)}`];
  });
  return (
    <>
      <Card tone="accent" radius="hero" testID="body-saved">
        <ShapeBadge icon="check" tone="tonal" />
        <AppText variant="title" accessibilityLiveRegion="polite">
          {tf('bodySavedTitle', { date: formatDate(date, 'dayMonth') })}
        </AppText>
        {lines.map((line) => (
          <AppText key={line}>{line}</AppText>
        ))}
      </Card>
      <AppButton
        label={t('done')}
        variant="secondary"
        onPress={() => (router.canGoBack() ? router.back() : router.replace('/progress'))}
      />
      <AppButton
        label={t('bodySeeTrend')}
        variant="outline"
        onPress={() =>
          router.replace({
            pathname: '/body/[metric]',
            params: {
              metric:
                (entry &&
                  BODY_FIELDS.find((f) => metricValue(entry, metricFromParam(f)!) !== null)) ??
                'weight',
            },
          })
        }
      />
    </>
  );
}

/**
 * I-02 log body progress, and editing one entry (`?id=`). A weigh-in is one number, so the field the member came for
 * (`?field=`, else the weight) stands alone and the rest waits behind Add more, open when any of it holds something.
 */
export function BodyEntryScreen() {
  const { profile, data, offline } = useMember();
  const router = useRouter();
  const { id, field: param } = useLocalSearchParams<{ id?: string; field?: string }>();
  // The entry being edited, or the one just opened: a saved new entry stays on this screen as saved, not as an edit.
  const existing = id ? data.body.find((e) => e.id === id && e.deletedAt === null) : undefined;
  const { value: tracked } = useBodyFields(profile.id);
  const entry = useBodyEntry(existing, () =>
    router.canGoBack() ? router.back() : router.replace('/progress'),
  );
  const [more, setMore] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const main = BODY_FIELDS.find((f) => f === param) ?? 'weight';
  const others = BODY_FIELDS.filter(
    (f) => f !== main && (tracked.includes(f) || f === 'weight' || entry.values[f].trim() !== ''),
  );
  // Once open it stays open, so clearing a value never hides the field being typed in.
  if (!more && [...others, 'notes' as const].some((f) => entry.values[f].trim() !== ''))
    setMore(true);
  const title = existing
    ? t('bodyEditTitle')
    : tf('bodyLogMetric', { metric: fieldName(main, true) });

  if (entry.savedDate)
    return (
      <Screen>
        <Header title={title} back />
        <SavedEntry id={entry.values.id} date={entry.savedDate} units={entry.units} />
      </Screen>
    );
  return (
    <Screen>
      <Header title={title} back />
      {offline && (
        <Banner kind="offline" title={t('bodyDraftTitle')} message={t('bodyDraftBody')} />
      )}
      {/* AP-10: an imported weight says which health app it came from. */}
      {existing?.source && (
        <AppText variant="caption" tone="muted">
          {tf('healthFrom', { app: healthAppName(existing.source) })}
        </AppText>
      )}
      <NumberField field={main} entry={entry} editingId={existing?.id} />
      <DateField
        label={t('dateLabel')}
        value={entry.date}
        onChange={entry.setDate}
        placeholder={t('datePick')}
        openYear={Number(entry.today.slice(0, 4))}
        min={OLDEST_DATE}
        max={entry.date > entry.today ? entry.date : entry.today}
      />
      {more ? (
        <>
          {others.map((field) => (
            <NumberField key={field} field={field} entry={entry} editingId={existing?.id} />
          ))}
          <Field
            label={t('notes')}
            value={entry.values.notes}
            multiline
            onChangeText={(notes) => entry.enter('notes', notes)}
          />
        </>
      ) : (
        <ListRow
          title={t('bodyAddMore')}
          supporting={t('bodyAddMoreSub')}
          onPress={() => setMore(true)}
        />
      )}
      {entry.problem && <AppText tone="error">{t(entry.problem)}</AppText>}
      {entry.warning !== null && (
        <Banner
          kind="warning"
          message={tf('bodyWarnBig', { value: entry.warning })}
          actionLabel={t('bodySaveAnyway')}
          onAction={() => void entry.save(true)}
        />
      )}
      <AppButton
        label={t(offline ? 'bodySaveOffline' : 'save')}
        loading={entry.busy}
        disabled={offline}
        onPress={() => void entry.save(false)}
      />
      {existing && (
        <AppButton
          label={t('bodyDelete')}
          variant="outline"
          icon="delete"
          disabled={offline}
          onPress={() => setConfirmDelete(true)}
        />
      )}
      <Dialog
        visible={confirmDelete}
        title={t('bodyDeleteTitle')}
        message={t('bodyDeleteBody')}
        confirmLabel={t('bodyDeleteConfirm')}
        cancelLabel={t('cancel')}
        onConfirm={() => {
          setConfirmDelete(false);
          void entry.remove();
        }}
        onCancel={() => setConfirmDelete(false)}
      />
    </Screen>
  );
}
