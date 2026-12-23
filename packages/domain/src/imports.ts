import { timezone as zoneSchema } from './models.ts';

// AP-5 (PRD 21.4 and 24.1): reading FitNotes, Strong and Hevy workout exports and a food CSV. Columns are matched by the
// header names of published export samples (fixtures/imports/sources.json), never by position. Nothing here guesses: a
// unit the file does not state is the member's choice, and a row that cannot be read is named with its row number.

/** PRD 24.1: at most this many data rows in one file. */
export const IMPORT_ROW_MAX = 2000;

export type ImportSource = 'fitnotes' | 'strong' | 'hevy' | 'food_csv';
export type ImportTable = readonly { readonly row: number; readonly cells: readonly string[] }[];
export type ImportWeightUnit = 'kg' | 'lb';
export type ImportDistanceUnit = 'm' | 'km' | 'mi';
export interface ImportUnits {
  weight: ImportWeightUnit;
  distance: ImportDistanceUnit;
}
export type ImportRowCode =
  | 'badDate'
  | 'noExercise'
  | 'noValues'
  | 'badNumber'
  | 'outOfRange'
  | 'badUnit'
  | 'noName'
  | 'noMeal'
  | 'badQuantity'
  | 'badTimezone'
  | 'noNutrition'
  | 'duplicateRow'
  | 'timeDoesNotExist'
  | 'futureDate'
  | 'doesNotFit';
export interface ImportRowError {
  row: number;
  code: ImportRowCode;
}
export interface ImportedSet {
  row: number;
  reps: number | null;
  loadKg: number | null;
  durationSeconds: number | null;
  distanceMetres: number | null;
  rpe: number | null;
  type: 'warmup' | 'working' | 'drop' | 'failure';
  notes: string;
}
export interface ImportedExercise {
  name: string;
  /** FitNotes' category; empty elsewhere. */
  category: string;
  sets: ImportedSet[];
}
export interface ImportedWorkout {
  /** Stable for the same workout in a re-exported file, whatever zone or unit is chosen. */
  key: string;
  /** Empty when the format has no workout name (FitNotes). */
  name: string;
  date: string;
  /** Wall time, HH:MM:SS; the file states no time zone. */
  time: string;
  durationSeconds: number | null;
  notes: string;
  exercises: ImportedExercise[];
}
export interface ImportedMeal {
  key: string;
  row: number;
  label: string;
  category: string;
  quantity: number;
  unit: string;
  date: string;
  time: string;
  /** The row's own instant when it states an offset; otherwise null and `timezone` places the wall time. */
  instant: string | null;
  timezone: string;
  nutrients: {
    kcal: number | null;
    protein: number | null;
    carbs: number | null;
    fat: number | null;
    fibre: number | null;
  };
}

/** A file that cannot be imported at all. The message is the code. */
export class ImportFileError extends Error {}

const KG_PER_POUND = 0.45359237;
const METRES: Record<ImportDistanceUnit, number> = { m: 1, km: 1000, mi: 1609.344 };
const WEIGHT_UNITS: Record<string, ImportWeightUnit> = {
  kg: 'kg',
  kgs: 'kg',
  lb: 'lb',
  lbs: 'lb',
};
const DISTANCE_UNITS: Record<string, ImportDistanceUnit | 'ft'> = {
  m: 'm',
  meters: 'm',
  metres: 'm',
  km: 'km',
  mi: 'mi',
  miles: 'mi',
  ft: 'ft',
};
const METRES_PER_FOOT = 0.3048;

const header = (cell: string) =>
  cell
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase();

interface Reader {
  has(name: string): boolean;
  get(cells: readonly string[], ...names: string[]): string;
  names: readonly string[];
}
function reader(cells: readonly string[]): Reader {
  const names = cells.map(header);
  return {
    names,
    has: (name) => names.includes(name),
    get: (row, ...wanted) => {
      const at = wanted.map((name) => names.indexOf(name)).find((i) => i >= 0);
      return at === undefined ? '' : (row[at] ?? '').trim();
    },
  };
}

export function detectImportSource(cells: readonly string[]): ImportSource | null {
  const has = (...names: string[]) => names.every((n) => cells.map(header).includes(n));
  if (has('consumed_at', 'timezone', 'meal_name', 'food_name')) return 'food_csv';
  if (has('title', 'start_time', 'exercise_title', 'set_type')) return 'hevy';
  if (has('date', 'workout name', 'exercise name', 'set order')) return 'strong';
  if (has('date', 'exercise', 'category', 'reps')) return 'fitnotes';
  return null;
}

/** The header row and the data rows under it; refuses a file over the row limit. */
function split(table: ImportTable) {
  const [first, ...rows] = table.filter((r) => r.cells.some((c) => c.trim() !== ''));
  if (!first) throw new ImportFileError('empty');
  const source = detectImportSource(first.cells);
  if (!source) throw new ImportFileError('unknownFormat');
  if (rows.length === 0) throw new ImportFileError('empty');
  if (rows.length > IMPORT_ROW_MAX) throw new ImportFileError('tooManyRows');
  return { source, columns: reader(first.cells), rows };
}

/** One unit for the whole file, or null when the file names none or more than one. */
function only<T>(values: readonly (T | undefined)[]): T | null {
  const found = [...new Set(values.filter((v): v is T => v !== undefined))];
  return found.length === 1 ? found[0]! : null;
}

export function statedUnits(table: ImportTable): {
  weight: ImportWeightUnit | null;
  distance: ImportDistanceUnit | null;
  /** The file has distances but states no unit for them. */
  needsDistance: boolean;
} {
  const { columns, rows } = split(table);
  const headed = (suffixes: Record<string, string>) =>
    Object.entries(suffixes).find(([name]) => columns.has(name))?.[1];
  const column = (name: string) =>
    rows.map((r) => columns.get(r.cells, name).toLowerCase().replace(/\.$/, ''));
  const weight =
    (headed({
      weight_kg: 'kg',
      weight_lbs: 'lb',
      'weight (kg)': 'kg',
      'weight (kgs)': 'kg',
      'weight (lbs)': 'lb',
    }) as ImportWeightUnit | undefined) ?? only(column('weight unit').map((u) => WEIGHT_UNITS[u]));
  const headedDistance = headed({
    distance_km: 'km',
    distance_miles: 'mi',
    'distance (meters)': 'm',
  }) as ImportDistanceUnit | undefined;
  const distance =
    headedDistance ??
    only(
      column('distance unit')
        .map((u) => DISTANCE_UNITS[u])
        .filter((u): u is ImportDistanceUnit => u !== 'ft'),
    );
  // A distance beside a blank unit is a question, unless a column header names the unit for all of them.
  const unstated = rows.some(
    (r) => Number(columns.get(r.cells, 'distance')) > 0 && !columns.get(r.cells, 'distance unit'),
  );
  return { weight, distance, needsDistance: !headedDistance && unstated };
}

/** A number as written, or null when blank; NaN when it is not a number. */
function number(text: string): number | null {
  if (text === '') return null;
  return /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : NaN;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const two = (n: number) => String(n).padStart(2, '0');

function wall(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  meridiem?: string,
): { date: string; time: string } | null {
  const h = meridiem ? (hour % 12) + (meridiem.toLowerCase() === 'pm' ? 12 : 0) : hour;
  const date = new Date(Date.UTC(year, month - 1, day));
  const real = date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  if (!real || year < 1970 || year > 2100 || h > 23 || minute > 59 || second > 59) return null;
  return {
    date: `${year}-${two(month)}-${two(day)}`,
    time: `${two(h)}:${two(minute)}:${two(second)}`,
  };
}

/** `2026-11-02[ 18:04[:11][ PM]]`, `5 Dec 2026, 11:37` or `Oct 1, 2026, 8:28 PM`; `fallback` is the time of a bare date. */
export function parseWallTime(text: string, fallback = '12:00:00') {
  // Some exports put a narrow no-break space before AM or PM.
  const value = text.replace(/\s+/g, ' ').trim();
  const iso =
    /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?(?: ?([AaPp][Mm]))?)?$/.exec(
      value,
    );
  if (iso) {
    // A bare date is a time only where the format has none of its own.
    if (!iso[4] && !fallback) return null;
    const [hour, minute, second] = iso[4]
      ? [Number(iso[4]), Number(iso[5]), Number(iso[6] ?? 0)]
      : fallback.split(':').map(Number);
    return wall(Number(iso[1]), Number(iso[2]), Number(iso[3]), hour!, minute!, second!, iso[7]);
  }
  const named =
    /^(?:(\d{1,2}) ([A-Za-z]{3,})|([A-Za-z]{3,}) (\d{1,2})),? (\d{4}),? (\d{1,2}):(\d{2})(?: ?([AaPp][Mm]))?$/.exec(
      value,
    );
  if (!named) return null;
  const month = MONTHS.indexOf((named[2] ?? named[3]!).slice(0, 3).toLowerCase()) + 1;
  if (month === 0) return null;
  return wall(
    Number(named[5]),
    month,
    Number(named[1] ?? named[4]),
    Number(named[6]),
    Number(named[7]),
    0,
    named[8],
  );
}

/** `4806`, `1h 5m`, `52m`, `31s`; null when it is not a length of time within a day. */
function length(text: string): number | null {
  if (text === '') return null;
  const seconds = /^\d+$/.test(text)
    ? Number(text)
    : /^(\d+ ?h)? ?(\d+ ?m(in)?)? ?(\d+ ?s)?$/.test(text)
      ? Number(/(\d+) ?h/.exec(text)?.[1] ?? 0) * 3600 +
        Number(/(\d+) ?m/.exec(text)?.[1] ?? 0) * 60 +
        Number(/(\d+) ?s/.exec(text)?.[1] ?? 0)
      : 0;
  return seconds > 0 && seconds <= 86400 ? seconds : null;
}
/** FitNotes writes a set's time as `H:MM:SS`; the others write whole seconds. */
function setSeconds(text: string): number | null {
  const clock = /^(\d+):(\d{2}):(\d{2})$/.exec(text);
  if (clock) return Number(clock[1]) * 3600 + Number(clock[2]) * 60 + Number(clock[3]);
  return number(text);
}

const SET_TYPES: Record<string, ImportedSet['type']> = {
  normal: 'working',
  warmup: 'warmup',
  dropset: 'drop',
  failure: 'failure',
  w: 'warmup',
  d: 'drop',
  f: 'failure',
};
/** Rows in a Strong export that are not sets. */
const NOT_SETS = new Set(['rest timer', 'note']);
const NOTE_MAX = 2000;

interface Placed {
  workout: Omit<ImportedWorkout, 'exercises'>;
  name: string;
  category: string;
  set: ImportedSet;
}
type Read = Placed | { code: ImportRowCode } | 'skip';

function values(
  row: { row: number; cells: readonly string[] },
  columns: Reader,
  source: ImportSource,
  units: ImportUnits,
  stated: ReturnType<typeof statedUnits>,
): ImportedSet | { code: ImportRowCode } | 'skip' {
  const get = (...names: string[]) => columns.get(row.cells, ...names);
  const marker = get(source === 'hevy' ? 'set_type' : 'set order').toLowerCase();
  if (source === 'strong' && NOT_SETS.has(marker)) return 'skip';
  const unitCell = get('weight unit').toLowerCase();
  const weightUnit = unitCell ? WEIGHT_UNITS[unitCell] : (stated.weight ?? units.weight);
  const distanceCell = get('distance unit').toLowerCase().replace(/\.$/, '');
  // Where the member was asked, their answer covers the rows that state none.
  const unstatedDistance = stated.needsDistance
    ? units.distance
    : (stated.distance ?? units.distance);
  const distanceUnit = distanceCell ? DISTANCE_UNITS[distanceCell] : unstatedDistance;
  const weight = number(
    get('weight_kg', 'weight_lbs', 'weight', 'weight (kg)', 'weight (kgs)', 'weight (lbs)'),
  );
  const reps = number(get('reps'));
  const distance = number(get('distance', 'distance_km', 'distance_miles', 'distance (meters)'));
  const seconds = setSeconds(get('seconds', 'duration_seconds', 'time'));
  const rpe = number(get('rpe'));
  if ([weight, reps, distance, seconds, rpe].some((n) => Number.isNaN(n)))
    return { code: 'badNumber' };
  if (
    (weight !== null && weight !== 0 && !weightUnit) ||
    (distance !== null && distance !== 0 && !distanceUnit)
  )
    return { code: 'badUnit' };
  const loadKg = weight === null ? null : weight * (weightUnit === 'lb' ? KG_PER_POUND : 1);
  // Exports write an unused column as 0, which is not a repetition, a distance or a time.
  const some = (n: number | null) => (n === null || n === 0 ? null : n);
  const metres =
    some(distance) === null
      ? null
      : distance! * (distanceUnit === 'ft' ? METRES_PER_FOOT : METRES[distanceUnit!]);
  const set = {
    row: row.row,
    reps: some(reps),
    loadKg: loadKg === null ? null : Math.round(loadKg * 1e6) / 1e6,
    durationSeconds: some(seconds === null ? null : Math.round(seconds)),
    distanceMetres: metres === null ? null : Math.round(metres * 1e3) / 1e3,
    // RPE is kept only where it is one this app records: 0 to 10 in halves.
    rpe: rpe !== null && rpe > 0 && rpe <= 10 && rpe * 2 === Math.trunc(rpe * 2) ? rpe : null,
    type: SET_TYPES[marker] ?? 'working',
    notes: get('notes', 'comment', 'exercise_notes').slice(0, NOTE_MAX),
  };
  if (set.reps === null && set.durationSeconds === null && set.distanceMetres === null)
    return { code: 'noValues' };
  if (
    (set.reps !== null && (!Number.isInteger(set.reps) || set.reps < 1 || set.reps > 1000)) ||
    (set.loadKg !== null && (set.loadKg < 0 || set.loadKg > 2000)) ||
    (set.durationSeconds !== null && (set.durationSeconds < 1 || set.durationSeconds > 86400)) ||
    (set.distanceMetres !== null && (set.distanceMetres <= 0 || set.distanceMetres > 1_000_000))
  )
    return { code: 'outOfRange' };
  return set;
}

function place(
  row: { row: number; cells: readonly string[] },
  columns: Reader,
  source: ImportSource,
  units: ImportUnits,
  stated: ReturnType<typeof statedUnits>,
): Read {
  const get = (...names: string[]) => columns.get(row.cells, ...names);
  const set = values(row, columns, source, units, stated);
  if (set === 'skip') return 'skip';
  const at = parseWallTime(get('date', 'start_time'));
  if (!at) return { code: 'badDate' };
  const name = get('exercise', 'exercise name', 'exercise_title');
  if (!name || name.length > 100) return { code: 'noExercise' };
  if ('code' in set) return set;
  const title = get('workout name', 'title').slice(0, 100);
  const end = source === 'hevy' ? parseWallTime(get('end_time')) : null;
  const seconds = end
    ? (Date.parse(`${end.date}T${end.time}Z`) - Date.parse(`${at.date}T${at.time}Z`)) / 1000
    : null;
  return {
    workout: {
      key: source === 'fitnotes' ? at.date : `${at.date}T${at.time}|${title}`,
      name: title,
      date: at.date,
      time: at.time,
      durationSeconds: end
        ? seconds! > 0 && seconds! <= 86400
          ? seconds
          : null
        : length(get('duration', 'duration (sec)', 'workout duration')),
      notes: get('workout notes', 'description').slice(0, NOTE_MAX),
    },
    name,
    category: source === 'fitnotes' ? get('category').slice(0, 100) : '',
    set,
  };
}

export function parseWorkoutImport(table: ImportTable, units: ImportUnits) {
  const { source, columns, rows } = split(table);
  if (source === 'food_csv') throw new ImportFileError('unknownFormat');
  const stated = statedUnits(table);
  const read = rows.map((row) => ({
    row: row.row,
    out: place(row, columns, source, units, stated),
  }));
  const errors: ImportRowError[] = read.flatMap(({ row, out }) =>
    out !== 'skip' && 'code' in out ? [{ row, code: out.code }] : [],
  );
  const placed = read.flatMap(({ out }) => (out !== 'skip' && 'set' in out ? [out] : []));
  const workouts = [...groupBy(placed, (p) => p.workout.key).values()].map((group) => ({
    ...group[0]!.workout,
    exercises: [...groupBy(group, (p) => p.name).entries()].map(([name, own]) => ({
      name,
      category: own[0]!.category,
      sets: own.map((p) => p.set),
    })),
  }));
  return {
    source,
    workouts: workouts as ImportedWorkout[],
    errors,
    /** Rows that are not sets (rest timers, notes). */
    skipped: read.filter(({ out }) => out === 'skip').length,
  };
}

function groupBy<T>(list: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of list) groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  return groups;
}

const OFFSET = /(Z|[+-]\d{2}:?\d{2})$/;
const NUTRIENT_COLUMNS = {
  kcal: ['kcal', 'calories'],
  protein: ['protein_g', 'protein'],
  carbs: ['carbs_g', 'carbs'],
  fat: ['fat_g', 'fat'],
  fibre: ['fibre_g', 'fibre', 'fiber_g'],
} as const;
const NUTRIENT_MAX = 100_000;

function meal(
  row: { row: number; cells: readonly string[] },
  columns: Reader,
): Omit<ImportedMeal, 'key'> | { code: ImportRowCode } {
  const get = (...names: string[]) => columns.get(row.cells, ...names);
  const consumed = get('consumed_at');
  const offset = OFFSET.exec(consumed)?.[0];
  const at = parseWallTime(
    offset ? consumed.slice(0, -offset.length).replace(/\.\d+$/, '') : consumed,
    '',
  );
  if (!at) return { code: 'badDate' };
  const instant = offset ? new Date(consumed.replace(' ', 'T')) : null;
  if (instant && Number.isNaN(instant.getTime())) return { code: 'badDate' };
  const timezone = get('timezone');
  if (!zoneSchema.safeParse(timezone).success) return { code: 'badTimezone' };
  const label = get('food_name');
  if (!label || label.length > 100) return { code: 'noName' };
  const category = get('meal_name');
  if (!category || category.length > 100) return { code: 'noMeal' };
  const quantity = number(get('quantity'));
  const unit = get('unit');
  if (
    quantity === null ||
    !(quantity > 0 && quantity <= NUTRIENT_MAX) ||
    !unit ||
    unit.length > 100
  )
    return { code: 'badQuantity' };
  const nutrients = Object.fromEntries(
    Object.entries(NUTRIENT_COLUMNS).map(([key, names]) => [key, number(get(...names))]),
  ) as ImportedMeal['nutrients'];
  const given = Object.values(nutrients).filter((n): n is number => n !== null);
  if (given.some((n) => !(n >= 0 && n <= NUTRIENT_MAX))) return { code: 'badNumber' };
  if (given.length === 0) return { code: 'noNutrition' };
  return {
    row: row.row,
    label,
    category,
    quantity,
    unit,
    date: at.date,
    time: at.time,
    instant: instant ? instant.toISOString() : null,
    timezone,
    nutrients,
  };
}

export function parseFoodImport(table: ImportTable) {
  const { source, columns, rows } = split(table);
  if (source !== 'food_csv') throw new ImportFileError('unknownFormat');
  const errors: ImportRowError[] = [];
  const meals: ImportedMeal[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const out = meal(row, columns);
    if ('code' in out) {
      errors.push({ row: row.row, code: out.code });
      continue;
    }
    // The same food, amount, meal and moment twice in one file is one record.
    const key = [
      out.instant ?? `${out.date}T${out.time}`,
      out.category,
      out.label,
      out.quantity,
      out.unit,
    ]
      .join('|')
      .toLowerCase();
    if (seen.has(key)) errors.push({ row: row.row, code: 'duplicateRow' });
    else meals.push({ ...out, key });
    seen.add(key);
  }
  return { source, meals, errors };
}
