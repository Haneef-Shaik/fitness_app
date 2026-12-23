import { useMemo, useRef, useState } from 'react';
import {
  buildFoodImport,
  buildWorkoutImport,
  defaultChoices,
  detectImportSource,
  importBatches,
  importNames,
  parseFoodImport,
  parseWorkoutImport,
  selectImport,
  statedUnits,
  timezone as timeZone,
  type ExerciseChoice,
  type ExerciseChoices,
  type HistoryImport,
  type ImportDistanceUnit,
  type ImportPreview,
  type ImportSource,
  type ImportTable,
  type ImportWeightUnit,
} from '@fitlog/domain';
import { importHistory } from '@/data/api';
import { useMember } from '@/data/MemberProvider';
import { nativePicker } from '@/features/gym/import/native-picker';
import { pickFile } from '@/features/gym/import/pick-import-file';
import { latestVersions } from '@/features/training/library/library-model';
import { t, type CopyKey } from '@/lib/i18n';
import { addResults, fileProblemKey, sendProblemKey } from './import-model';
import { readHistoryBytes } from './read-history-file';

export interface LoadedFile {
  name: string;
  source: ImportSource;
  table: ImportTable;
  stated: ReturnType<typeof statedUnits>;
}
export interface Checked {
  payload: HistoryImport;
  preview: ImportPreview;
  chosen: readonly string[];
}

/** Which format and units a readable table has; the file problem's key when it is not one of ours. */
function recognise(name: string, table: ImportTable): LoadedFile | CopyKey {
  try {
    const stated = statedUnits(table);
    const header = table.find((r) => r.cells.some((c) => c.trim() !== ''));
    const source = detectImportSource(header!.cells)!;
    return { name, source, table, stated };
  } catch (error) {
    return fileProblemKey(error instanceof Error ? error.message : 'unreadable');
  }
}

/**
 * AP-5: one history import, from the picked file to the saved result. Nothing is sent until the member asks for the
 * check, and nothing is saved until they confirm what the check showed. Changing a choice drops the check.
 */
export function useHistoryImport() {
  const { store, profile, data } = useMember();
  const exercises = useMemo(() => latestVersions(data.exercises), [data.exercises]);
  const [file, setFile] = useState<LoadedFile | null>(null);
  const [weight, setWeight] = useState<ImportWeightUnit>(profile.weightUnit);
  const [distance, setDistance] = useState<ImportDistanceUnit>('km');
  const [zone, setZone] = useState(profile.timezone);
  const [overrides, setOverrides] = useState<ExerciseChoices>({});
  const [checked, setChecked] = useState<Checked | null>(null);
  const [done, setDone] = useState<ImportPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<CopyKey | null>(null);
  /** Counts the changes of choice, so an answer to an earlier choice is known for what it is. */
  const asked = useRef(0);
  const zoneValid = timeZone.safeParse(zone.trim()).success;

  const read = useMemo(() => {
    if (!file) return null;
    if (file.source === 'food_csv') return { food: parseFoodImport(file.table), workouts: null };
    const units = {
      weight: file.stated.weight ?? weight,
      distance: file.stated.needsDistance ? distance : (file.stated.distance ?? distance),
    };
    return { food: null, workouts: parseWorkoutImport(file.table, units) };
  }, [file, weight, distance]);
  const names = useMemo(() => importNames(read?.workouts?.workouts ?? []), [read]);
  const choices: ExerciseChoices = useMemo(
    () => ({ ...defaultChoices(names, exercises), ...overrides }),
    [names, exercises, overrides],
  );
  const draft = useMemo(() => {
    if (!file || !read) return null;
    if (read.food) {
      const built = buildFoodImport(read.food.meals);
      return { payload: built.payload, errors: [...read.food.errors, ...built.errors], skipped: 0 };
    }
    const { workouts, errors, skipped } = read.workouts!;
    if (!zoneValid) return { payload: null, errors, skipped };
    const built = buildWorkoutImport(file.source as HistoryImport['source'], workouts, exercises, {
      choices,
      zone: zone.trim(),
      fallbackName: t('impWorkoutName'),
    });
    return { payload: built.payload, errors: [...errors, ...built.errors], skipped };
  }, [file, read, choices, zone, zoneValid, exercises]);

  /** A choice that changes what would be sent: the last check no longer describes it. */
  const changed = () => {
    asked.current += 1;
    setChecked(null);
    setProblem(null);
  };
  const reset = () => {
    changed();
    setFile(null);
    setDone(null);
    setOverrides({});
  };

  async function choose() {
    setBusy(true);
    setProblem(null);
    const out = await pickFile(nativePicker, readHistoryBytes);
    setBusy(false);
    if (out.kind === 'cancelled') return;
    reset();
    if (!out.result.ok) return setProblem(fileProblemKey(out.result.problem));
    const found = recognise(out.name, out.result.table);
    if (typeof found === 'string') return setProblem(found);
    setFile(found);
  }

  async function check() {
    if (!draft) return;
    const { payload } = draft;
    if (!payload) return setProblem('setZoneInvalid');
    if (payload.workouts.length + payload.meals.length === 0) return setProblem('impNothing');
    setBusy(true);
    setProblem(null);
    const request = asked.current;
    try {
      // What is still waiting on this phone goes first, so the check sees it.
      await store.sync();
      const preview = await importHistory(payload, false);
      if (request !== asked.current) return;
      const chosen = preview.items.filter((i) => i.state === 'new').map((i) => i.key);
      setChecked({ payload, preview, chosen });
    } catch (error) {
      if (request === asked.current) setProblem(sendProblemKey(error, false));
    } finally {
      setBusy(false);
    }
  }

  async function commit() {
    if (!checked) return;
    const selected = selectImport(checked.payload, checked.preview, new Set(checked.chosen));
    const batches = importBatches(selected);
    setBusy(true);
    setProblem(null);
    const results: ImportPreview[] = [];
    try {
      await store.onlineWrite(async () => {
        for (const batch of batches) results.push(await importHistory(batch, true));
      });
    } catch (error) {
      // Once the server has answered every request, a failed refresh of this phone's copy does not undo the save.
      if (results.length < batches.length) {
        setChecked(null);
        setProblem(results.length ? 'impFail' : sendProblemKey(error, true));
        return;
      }
    } finally {
      setBusy(false);
    }
    setDone(addResults(results));
  }

  const toggle = (key: string) =>
    setChecked((held) =>
      held
        ? {
            ...held,
            chosen: held.chosen.includes(key)
              ? held.chosen.filter((k) => k !== key)
              : [...held.chosen, key],
          }
        : held,
    );

  return {
    file,
    draft,
    names,
    choices,
    exercises,
    checked,
    done,
    busy,
    problem,
    weightUnit: profile.weightUnit,
    units: { weight, distance },
    zone,
    setZone: (next: string) => {
      setZone(next);
      changed();
    },
    setWeight: (next: ImportWeightUnit) => {
      setWeight(next);
      changed();
    },
    setDistance: (next: ImportDistanceUnit) => {
      setDistance(next);
      changed();
    },
    choice: (name: string, next: ExerciseChoice) => {
      setOverrides((held) => ({ ...held, [name]: next }));
      changed();
    },
    choose,
    check,
    commit,
    toggle,
    edit: changed,
    reset,
  };
}
export type HistoryImportFlow = ReturnType<typeof useHistoryImport>;
