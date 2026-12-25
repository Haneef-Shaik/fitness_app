import { useEffect, useState } from 'react';
import { searchPackagedFoods, type PackagedFood } from '@/data/food-catalogue';
import { MAX_QUERY } from '../food-search';

/** A pause in typing, so a word is one request and not one for each letter. */
const PAUSE_MS = 350;
/** One letter matches most of the catalogue. Two is a whole word in Hindi (घी). */
const MIN_QUERY = 2;

interface Answer {
  readonly query: string;
  readonly attempt: number;
  /** Null when the lookup failed. */
  readonly items: readonly PackagedFood[] | null;
}

export interface PackagedSearch {
  readonly status: 'idle' | 'loading' | 'ready' | 'failed';
  readonly items: readonly PackagedFood[];
  readonly retry: () => void;
}

/** The packaged products for a search, asked of the server while `enabled`; an answer to an earlier search is dropped. */
export function usePackagedSearch(typed: string, enabled: boolean): PackagedSearch {
  const [attempt, setAttempt] = useState(0);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const text = typed.trim().toLowerCase().slice(0, MAX_QUERY);
  const query = enabled && text.length >= MIN_QUERY ? text : null;

  useEffect(() => {
    if (query === null) return;
    let current = true;
    const give = (items: Answer['items']) => {
      if (current) setAnswer({ query, attempt, items });
    };
    const timer = setTimeout(() => {
      // The screen says a lookup failed and offers a retry; the server's own words are never shown.
      searchPackagedFoods(query).then(give, () => give(null));
    }, PAUSE_MS);
    return () => {
      current = false;
      clearTimeout(timer);
      // The same search asked again later waits for its own answer.
      setAnswer(null);
    };
  }, [query, attempt]);

  const retry = () => setAttempt((n) => n + 1);
  if (query === null) return { status: 'idle', items: [], retry };
  if (answer?.query !== query || answer.attempt !== attempt)
    return { status: 'loading', items: [], retry };
  return answer.items
    ? { status: 'ready', items: answer.items, retry }
    : { status: 'failed', items: [], retry };
}
