import type {
  Exercise,
  HistoryImport,
  ImportExerciseType,
  ImportPreview,
  ImportRowCode,
  ImportSource,
} from '@fitlog/domain';
import { failureKind } from '@/features/settings/account-api';
import type { ReadProblem } from '@/features/gym/import/table';
import {
  formatDateTime,
  formatMeasure,
  formatNumber,
  formatWeight,
  type CopyKey,
} from '@/lib/i18n';

/** AP-5: the words the import screens put on what was read, checked and saved. No state here. */

const words = (name: string) =>
  name
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/**
 * The exercises offered for a name: what a search finds, or before one is typed, those sharing the most words with the
 * name. An offer only; the member picks.
 */
export function suggestExercises(
  name: string,
  exercises: readonly Exercise[],
  search: string,
): Exercise[] {
  const live = exercises.filter((e) => !e.archived);
  const typed = search.trim().toLowerCase();
  if (typed) return live.filter((e) => e.name.toLowerCase().includes(typed));
  const wanted = new Set(words(name));
  const score = (e: Exercise) => words(e.name).filter((w) => wanted.has(w)).length;
  return live.filter((e) => score(e) > 0).sort((a, b) => score(b) - score(a));
}

export const SOURCE_LABEL: Record<ImportSource, CopyKey> = {
  fitnotes: 'impFormatFitnotes',
  strong: 'impFormatStrong',
  hevy: 'impFormatHevy',
  food_csv: 'impFormatFood',
};

export const TYPE_LABEL: Record<ImportExerciseType, CopyKey> = {
  resistance: 'impTypeResistance',
  bodyweight: 'impTypeBodyweight',
  timed: 'impTypeTimed',
  distance: 'impTypeDistance',
};

export const ROW_REASON: Record<ImportRowCode, CopyKey> = {
  badDate: 'impErrDate',
  noExercise: 'impErrExercise',
  noValues: 'impErrValues',
  badNumber: 'impErrNumber',
  outOfRange: 'impErrRange',
  badUnit: 'impErrUnit',
  noName: 'impErrName',
  noMeal: 'impErrMeal',
  badQuantity: 'impErrQuantity',
  badTimezone: 'impErrTimezone',
  noNutrition: 'impErrNutrition',
  duplicateRow: 'impErrDuplicate',
  timeDoesNotExist: 'impErrGap',
  futureDate: 'impErrFuture',
  doesNotFit: 'impErrFit',
};

/** What several requests of one save did, together. */
export function addResults(results: readonly ImportPreview[]): ImportPreview {
  return results.reduce(
    (all, next) => ({
      items: [...all.items, ...next.items],
      created: all.created + next.created,
      replaced: all.replaced + next.replaced,
      skipped: all.skipped + next.skipped,
      exercisesCreated: all.exercisesCreated + next.exercisesCreated,
    }),
    { items: [], created: 0, replaced: 0, skipped: 0, exercisesCreated: 0 },
  );
}

const FILE_PROBLEM: Partial<Record<ReadProblem | 'unknownFormat', CopyKey>> = {
  unsupportedType: 'impFileType',
  empty: 'impFileEmpty',
  tooLarge: 'impFileLarge',
  tooManyRows: 'impFileRows',
  unknownFormat: 'impFileFormat',
  badQuote: 'impFileQuote',
  cellTooLong: 'impFileCell',
};
export const fileProblemKey = (problem: string): CopyKey =>
  FILE_PROBLEM[problem as ReadProblem] ?? 'impFileUnreadable';

/** The server's refusals, in words that say what was and was not saved. */
export function sendProblemKey(error: unknown, saving: boolean): CopyKey {
  if ((error as { code?: unknown } | null)?.code === '40001') return 'impFailChanged';
  const kind = failureKind(error);
  if (kind === 'offline') return saving ? 'impFailUnsure' : 'impFailOffline';
  if (kind === 'invalid') return 'impFailInvalid';
  return 'impFail';
}

type Values = {
  reps: number | null;
  loadKg: number | null;
  durationSeconds: number | null;
  distanceMetres: number | null;
};
function setText(set: Values, unit: 'kg' | 'lb'): string {
  return [
    set.loadKg ? formatWeight(set.loadKg, unit) : null,
    set.reps === null ? null : `× ${formatNumber(set.reps)}`,
    set.distanceMetres === null ? null : formatMeasure(set.distanceMetres, 'm'),
    set.durationSeconds === null ? null : formatMeasure(set.durationSeconds, 's'),
  ]
    .filter(Boolean)
    .join(' ');
}

const mealText = (quantity: number, unit: string, kcal: number | null) =>
  [`${formatNumber(quantity)} ${unit}`, kcal === null ? null : formatMeasure(kcal, 'kcal')]
    .filter(Boolean)
    .join(' · ');

export interface PreviewEntry {
  key: string;
  state: ImportPreview['items'][number]['state'];
  title: string;
  detail: string;
  /** For a changed record, what is saved now. */
  saved: string | null;
}

/** Each item sent, in the file's own order, joined with what the server said of it. */
export function previewEntries(
  payload: HistoryImport,
  preview: ImportPreview,
  unit: 'kg' | 'lb',
): PreviewEntry[] {
  const said = new Map(preview.items.map((i) => [i.key, i]));
  const entry = (key: string, title: string, detail: string): PreviewEntry[] => {
    const item = said.get(key);
    if (!item) return [];
    const saved = item.current?.sets
      ? item.current.sets.map((s) => `${s.name}: ${setText(s, unit)}`).join(', ')
      : item.current?.meal
        ? mealText(item.current.meal.quantity, item.current.meal.unit, item.current.meal.kcal)
        : null;
    return [{ key, state: item.state, title, detail, saved }];
  };
  return [
    ...payload.workouts.flatMap((w) =>
      entry(
        w.key,
        `${w.name} · ${formatDateTime(w.startedAt, w.timezone)}`,
        w.exercises
          .map((e) => `${e.ref}: ${e.sets.map((s) => setText(s, unit)).join(', ')}`)
          .join('\n'),
      ),
    ),
    ...payload.meals.flatMap((m) =>
      entry(
        m.key,
        `${m.label} · ${formatDateTime(m.consumedAt, m.timezone)}`,
        `${m.category} · ${mealText(m.quantity, m.unit, m.nutrients.kcal)}`,
      ),
    ),
  ];
}
