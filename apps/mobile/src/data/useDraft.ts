import { useEffect, useState } from 'react';
import { refilled, withoutUntouched } from './draft-fields';
import { useMember } from './MemberProvider';

export interface DraftOptions<T> {
  /**
   * Fields the form fills in from a server record it must not keep on the phone (PRD 20.1.1). While such a field still equals
   * what it was filled with, it is left out of the draft; what the person types instead is unsaved input and is kept. Pass a
   * constant: a new list on every render would restart the autosave.
   */
  readonly fromServer?: readonly (keyof T & string)[];
}

/** Unsaved forms are drafts only; they never enter diary/analytics totals. */
export function useDraft<T extends object>(
  key: string,
  defaults: T,
  parse?: (raw: unknown) => T,
  options: DraftOptions<T> = {},
) {
  const { store, drafts } = useMember();
  const [editing, setEditing] = useState(true);
  const [value, setValue] = useState<T>(() => {
    const raw = drafts[key];
    if (!raw || typeof raw !== 'object') return defaults;
    if (parse) {
      try {
        return parse(raw);
      } catch {
        return defaults;
      }
    }
    return Object.fromEntries(
      Object.entries(defaults).map(([field, fallback]) => [
        field,
        typeof (raw as Record<string, unknown>)[field] === 'string'
          ? (raw as Record<string, string>)[field]
          : fallback,
      ]),
    ) as T;
  });
  const [storageError, setStorageError] = useState(false);
  const [initial, setInitial] = useState(defaults);
  const { fromServer } = options;
  useEffect(() => {
    if (!editing) return;
    const timer = setTimeout(() => {
      const kept = fromServer ? withoutUntouched(value, initial, fromServer) : value;
      void store.saveDraft(key, kept).catch(() => setStorageError(true));
    }, 300);
    return () => clearTimeout(timer);
  }, [value, key, store, editing, initial, fromServer]);
  const clear = async () => {
    setEditing(false);
    await store.saveDraft(key, null);
  };
  /** The record was read again: fields nobody touched take the new values, and what was typed stays. */
  const refill = (fresh: Partial<T>) => {
    setValue((held) => refilled(held, initial, fresh));
    setInitial((was) => ({ ...was, ...fresh }));
  };
  return { value, setValue, refill, clear, resume: () => setEditing(true), storageError };
}
