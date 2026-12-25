import type { Operation } from '@fitlog/domain';
import { useSyncExternalStore } from 'react';

// The short "Added to Dinner" confirmation. The screen that adds something is gone by the time the diary shows it, so the
// notice is passed on in memory: never saved, never in a link, and gone after a few seconds.

export type DiaryNotice = {
  readonly ownerId: string;
  /** The diary day it is about. */
  readonly date: string;
} & (
  | { readonly kind: 'added'; readonly id: string; readonly category: string }
  | { readonly kind: 'removed'; readonly name: string }
  | { readonly kind: 'moved'; readonly category: string }
  | { readonly kind: 'copied' }
  /** An undo that did not go through: the item is still in the diary. `send` is sent again as it is. */
  | {
      readonly kind: 'undoFailed';
      readonly text: string;
      readonly name: string;
      readonly send: Operation;
    }
);

/** Long enough to read and reach Undo. The item can still be deleted from its meal afterwards. */
export const NOTICE_MS = 8000;

let current: { readonly notice: DiaryNotice; readonly until: number } | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

export function showDiaryNotice(notice: DiaryNotice): void {
  // A failure stays until it is dealt with.
  current = { notice, until: notice.kind === 'undoFailed' ? Infinity : Date.now() + NOTICE_MS };
  changed();
}

/** Takes a notice away, whichever is there, or only the one given: one that has replaced it since stays. */
export function clearDiaryNotice(notice?: DiaryNotice): void {
  if (!current || (notice && current.notice !== notice)) return;
  current = null;
  changed();
}

/** Keeps a notice past its time while something about it is unfinished, whatever redraws the screen meanwhile. */
export function holdDiaryNotice(notice: DiaryNotice): void {
  if (current?.notice === notice) current = { notice, until: Infinity };
}

export const isCurrentDiaryNotice = (notice: DiaryNotice) => current?.notice === notice;

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const read = () => (current && current.until > Date.now() ? current.notice : null);

/** The notice to show this member now, or null. */
export function useDiaryNotice(ownerId: string): DiaryNotice | null {
  const notice = useSyncExternalStore(subscribe, read, read);
  return notice?.ownerId === ownerId ? notice : null;
}
