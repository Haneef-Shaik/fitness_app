import { useRef, useState } from 'react';
import { failureKind } from './account-api';
import { NO_STATUS, failedStatus, type ActionStatus } from './parts';
import { t } from '@/lib/i18n';

type Changes<T> = Partial<T>;

function changesBetween<T extends object>(from: T, to: T): Changes<T> {
  return Object.fromEntries(
    Object.entries(to).filter(([key, value]) => value !== (from as Record<string, unknown>)[key]),
  ) as Changes<T>;
}

/**
 * Settings that are saved as they are changed. A change shows at once; saves go one at a time, each with everything changed
 * since the last, so two quick taps never overwrite each other. When a save fails the settings go back to the last ones the
 * account confirmed, with a message, so the screen never shows a choice that is not kept.
 */
export function useInstantSave<T extends object>(
  loaded: T,
  send: (changes: Changes<T>, wanted: T) => Promise<T>,
  /** What to say once everything is saved, when there is more to say than that. */
  savedText: () => string = () => t('setSaved'),
) {
  // Null while nothing is on its way, so a refreshed load shows through.
  const [pending, setPending] = useState<T | null>(null);
  const [status, setStatus] = useState<ActionStatus>(NO_STATUS);
  const wanted = useRef<T | null>(null);

  async function run(start: T) {
    let confirmed = start;
    try {
      while (wanted.current) {
        const target = wanted.current;
        confirmed = await send(changesBetween(confirmed, target), target);
        if (wanted.current === target) wanted.current = null;
      }
      setStatus({ text: savedText(), tone: 'default' });
    } catch (failure) {
      wanted.current = null;
      setStatus(
        failedStatus(t(failureKind(failure) === 'offline' ? 'setUndoneOffline' : 'setUndone')),
      );
    } finally {
      setPending(null);
    }
  }

  function change(update: (current: T) => Changes<T>) {
    const saving = wanted.current !== null;
    const current = wanted.current ?? loaded;
    const next = { ...current, ...update(current) };
    if (Object.keys(changesBetween(current, next)).length === 0) return;
    wanted.current = next;
    setPending(next);
    setStatus(NO_STATUS);
    if (!saving) void run(loaded);
  }

  return { value: pending ?? loaded, status, change };
}
