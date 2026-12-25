import { useState } from 'react';
import * as Crypto from 'expo-crypto';
import {
  bodyEntrySchema,
  bodyLatest,
  instantForDiaryDate,
  localDateAt,
  type BodyEntry,
} from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { useDraft } from '@/data/useDraft';
import { deleteBody, saveBody } from '@/data/api';
import { formatNumber, lengthFromCm, weightFromKg, type CopyKey } from '@/lib/i18n';
import {
  LENGTH_FIELDS,
  hasBodyInput,
  isLocalDate,
  validateBodyDraft,
  type BodyField,
} from './body-model';
import { metricText, type Units } from './body-text';
import { writeFailureCopy } from './write-errors';

const shown = (value: number | null | undefined) =>
  value === null || value === undefined
    ? ''
    : formatNumber(value, { maximumFractionDigits: 2 }).replace(/,/g, '');

/** The entry's values as the form shows them, in the member's units; all empty for a new entry. */
function entryFields(existing: BodyEntry | undefined, units: Units) {
  const length = (field: (typeof LENGTH_FIELDS)[number]) => {
    const cm = existing?.measurements[field];
    return shown(cm === undefined ? null : lengthFromCm(cm, units.lengthUnit));
  };
  const kg = existing?.weightKg ?? null;
  return {
    weight: shown(kg === null ? null : weightFromKg(kg, units.weightUnit)),
    bodyFat: shown(existing?.bodyFat),
    waist: length('waist'),
    chest: length('chest'),
    arm: length('arm'),
    thigh: length('thigh'),
    notes: existing?.notes ?? '',
  };
}

/**
 * The state of the log-body form (I-02). Saving is an explicit online command (MB-6 body.save) with the operation id kept
 * in the draft, so a retry after a lost reply is replayed, not applied twice. Offline, the entry stays a draft on this
 * phone (I-02a) and never changes a trend or a goal.
 */
export function useBodyEntry(existing: BodyEntry | undefined, onDone: () => void) {
  const { store, profile, data } = useMember();
  const units: Units = { weightUnit: profile.weightUnit, lengthUnit: profile.lengthUnit };
  const today = localDateAt(new Date(), profile.timezone);
  const draft = useDraft(existing ? `body-entry-${existing.id}` : 'body-entry', {
    id: existing?.id ?? Crypto.randomUUID(),
    operationId: Crypto.randomUUID(),
    at: existing?.measuredAt ?? new Date().toISOString(),
    date: existing?.localDate ?? today,
    dateEdited: '',
    ...entryFields(existing, units),
  });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<CopyKey | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [savedDate, setSavedDate] = useState<string | null>(null);
  const last = bodyLatest(
    data.body.filter((e) => e.id !== existing?.id),
    'weight',
  );
  // A draft left empty on another day is not from that day: until something is entered, the date is today.
  const untouched = !existing && !draft.value.dateEdited && !hasBodyInput(draft.value);
  const date = untouched ? today : draft.value.date;

  function enter(field: BodyField | 'notes', text: string) {
    draft.setValue((old) => ({
      ...old,
      ...(untouched ? { date: today, at: new Date().toISOString() } : {}),
      [field]: text,
    }));
  }

  async function write(action: () => Promise<void>) {
    setBusy(true);
    try {
      await store.onlineWrite(action);
      await draft.clear();
      return true;
    } catch (e) {
      setProblem(writeFailureCopy(e));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function save(anyway: boolean) {
    setProblem(null);
    if (!isLocalDate(date)) return setProblem('bodyErrDate');
    const d = draft.value;
    const check = validateBodyDraft(d, units, last?.value ?? null);
    if (!check.ok) return setProblem(check.error);
    if (check.warning && !anyway)
      return setWarning(metricText('weight', last?.value ?? null, units));
    setWarning(null);
    const measuredAt =
      existing && existing.localDate === date
        ? existing.measuredAt
        : instantForDiaryDate(date, profile.timezone, d.at);
    const localDate = localDateAt(measuredAt, profile.timezone);
    const saved = await write(async () => {
      const entry = bodyEntrySchema.parse({
        id: d.id,
        ownerId: profile.id,
        measuredAt,
        localDate,
        timezone: profile.timezone,
        weightKg: check.weightKg,
        bodyFat: check.bodyFat,
        measurements: check.measurements,
        notes: check.notes,
        deletedAt: null,
        revision: existing?.revision ?? 1,
      });
      await saveBody(entry, {
        baseRevision: existing?.revision ?? 0,
        operationId: d.operationId,
      });
    });
    if (!saved) return;
    // An edit goes back to the list that shows it; a new entry says so here.
    if (existing) onDone();
    else setSavedDate(localDate);
  }

  async function remove() {
    if (!existing) return;
    const removed = await write(() =>
      deleteBody(existing, { operationId: Crypto.randomUUID() }).then(() => undefined),
    );
    if (removed) onDone();
  }

  return {
    values: draft.value,
    units,
    today,
    date,
    setDate: (next: string) => draft.setValue((old) => ({ ...old, date: next, dateEdited: 'yes' })),
    enter,
    busy,
    problem,
    warning,
    savedDate,
    save,
    remove,
  };
}
