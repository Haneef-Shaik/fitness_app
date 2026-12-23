import { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { bodyEntrySchema, bodyLatest, instantForDiaryDate, localDateAt } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { useDraft } from '@/data/useDraft';
import { deleteBody, saveBody } from '@/data/api';
import {
  formatNumber,
  labelWithUnit,
  lengthFromCm,
  t,
  tf,
  weightFromKg,
  type CopyKey,
} from '@/lib/i18n';
import { AppButton, AppText, Banner, Dialog, Field, Header, Screen } from '@/ui';
import { BODY_FIELDS, LENGTH_FIELDS, validateBodyDraft, type BodyField } from './body-model';
import { fieldName, metricText } from './body-text';
import { healthAppName } from '@/features/health/names';
import { useBodyFields } from './use-body-fields';
import { writeFailureCopy } from './write-errors';

const isDate = (value: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
  new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);
const shown = (value: number | null | undefined) =>
  value === null || value === undefined
    ? ''
    : formatNumber(value, { maximumFractionDigits: 2 }).replace(/,/g, '');

/**
 * I-02 log body progress, and editing one entry (`?id=`). Saving is an explicit online command (MB-6 body.save) with the
 * operation id kept in the draft, so a retry after a lost reply is replayed, not applied twice. Offline, the entry stays
 * a draft on this phone (I-02a) and never changes a trend or a goal.
 */
export function BodyEntryScreen() {
  const { store, profile, data, offline } = useMember();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const existing = id ? data.body.find((e) => e.id === id && e.deletedAt === null) : undefined;
  const { value: tracked } = useBodyFields(profile.id);
  const units = { weightUnit: profile.weightUnit, lengthUnit: profile.lengthUnit };
  const draft = useDraft(existing ? `body-entry-${existing.id}` : 'body-entry', {
    id: existing?.id ?? Crypto.randomUUID(),
    operationId: Crypto.randomUUID(),
    at: existing?.measuredAt ?? new Date().toISOString(),
    date: existing?.localDate ?? localDateAt(new Date(), profile.timezone),
    weight: shown(
      existing?.weightKg === null || !existing
        ? null
        : weightFromKg(existing.weightKg, units.weightUnit),
    ),
    bodyFat: shown(existing?.bodyFat),
    waist: shown(
      existing?.measurements.waist === undefined
        ? null
        : lengthFromCm(existing.measurements.waist, units.lengthUnit),
    ),
    chest: shown(
      existing?.measurements.chest === undefined
        ? null
        : lengthFromCm(existing.measurements.chest, units.lengthUnit),
    ),
    arm: shown(
      existing?.measurements.arm === undefined
        ? null
        : lengthFromCm(existing.measurements.arm, units.lengthUnit),
    ),
    thigh: shown(
      existing?.measurements.thigh === undefined
        ? null
        : lengthFromCm(existing.measurements.thigh, units.lengthUnit),
    ),
    notes: existing?.notes ?? '',
  });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<CopyKey | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const last = bodyLatest(
    data.body.filter((e) => e.id !== existing?.id),
    'weight',
  );
  const fields = BODY_FIELDS.filter((f) => tracked.includes(f) || draft.value[f].trim() !== '');

  async function save(anyway: boolean) {
    setProblem(null);
    const d = draft.value;
    if (!isDate(d.date)) return setProblem('bodyErrDate');
    const check = validateBodyDraft(d, units, last?.value ?? null);
    if (!check.ok) return setProblem(check.error);
    if (check.warning && !anyway)
      return setWarning(metricText('weight', last?.value ?? null, units));
    setWarning(null);
    setBusy(true);
    try {
      const measuredAt =
        existing && existing.localDate === d.date
          ? existing.measuredAt
          : instantForDiaryDate(d.date, profile.timezone, d.at);
      const entry = bodyEntrySchema.parse({
        id: d.id,
        ownerId: profile.id,
        measuredAt,
        localDate: localDateAt(measuredAt, profile.timezone),
        timezone: profile.timezone,
        weightKg: check.weightKg,
        bodyFat: check.bodyFat,
        measurements: check.measurements,
        notes: check.notes,
        deletedAt: null,
        revision: existing?.revision ?? 1,
      });
      await store.onlineWrite(() =>
        saveBody(entry, { baseRevision: existing?.revision ?? 0, operationId: d.operationId }),
      );
      await draft.clear();
      router.back();
    } catch (e) {
      setProblem(writeFailureCopy(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!existing) return;
    setConfirmDelete(false);
    setBusy(true);
    try {
      await store.onlineWrite(() => deleteBody(existing, { operationId: Crypto.randomUUID() }));
      await draft.clear();
      router.back();
    } catch (e) {
      setProblem(writeFailureCopy(e));
    } finally {
      setBusy(false);
    }
  }

  const label = (field: BodyField) =>
    field === 'weight'
      ? labelWithUnit(fieldName(field), units.weightUnit)
      : field === 'bodyFat'
        ? t('bodyFatLabel')
        : (LENGTH_FIELDS as readonly string[]).includes(field)
          ? labelWithUnit(fieldName(field), units.lengthUnit)
          : fieldName(field);
  return (
    <Screen>
      <Header title={t(existing ? 'bodyEditTitle' : 'addBody')} back />
      {offline && (
        <Banner kind="offline" title={t('bodyDraftTitle')} message={t('bodyDraftBody')} />
      )}
      {/* AP-10: an imported weight says which health app it came from. */}
      {existing?.source && (
        <AppText variant="caption" tone="muted">
          {tf('healthFrom', { app: healthAppName(existing.source) })}
        </AppText>
      )}
      {fields.map((field) => (
        <Field
          key={field}
          label={label(field)}
          value={draft.value[field]}
          inputMode="decimal"
          onChangeText={(v) => draft.setValue((old) => ({ ...old, [field]: v }))}
        />
      ))}
      <Field
        label={t('dateLabel')}
        value={draft.value.date}
        placeholder={t('dateFormat')}
        onChangeText={(date) => draft.setValue((old) => ({ ...old, date }))}
      />
      <Field
        label={t('notes')}
        value={draft.value.notes}
        multiline
        onChangeText={(notes) => draft.setValue((old) => ({ ...old, notes }))}
      />
      {problem && <AppText tone="error">{t(problem)}</AppText>}
      {warning !== null && (
        <Banner
          kind="warning"
          message={tf('bodyWarnBig', { value: warning })}
          actionLabel={t('bodySaveAnyway')}
          onAction={() => {
            void save(true);
          }}
        />
      )}
      <AppButton
        label={t(offline ? 'bodySaveOffline' : 'save')}
        loading={busy}
        disabled={offline}
        onPress={() => {
          void save(false);
        }}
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
          void remove();
        }}
        onCancel={() => setConfirmDelete(false)}
      />
    </Screen>
  );
}
