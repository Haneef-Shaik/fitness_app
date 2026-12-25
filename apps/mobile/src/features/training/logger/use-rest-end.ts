import { useEffect, useRef, useState } from 'react';
import type { WorkoutSession } from '@fitlog/domain';
import { afterRest, restState } from './logger-model';

/**
 * What happens when a rest runs out by itself: the logger goes on to the exercise the rest panel named, as End rest does,
 * unless the member has picked another one meanwhile. It moves during render, so no frame offers a set more of the exercise
 * that is done. The footer turns into Log set for another exercise under a finger that may be on its way to End rest, so
 * `onFooterChange` runs.
 */
export function useRestEnd(
  workout: WorkoutSession | undefined,
  clock: number,
  index: number,
  setIndex: (index: number) => void,
  onFooterChange: () => void,
) {
  const resting = workout !== undefined && restState(workout, clock) !== null;
  const [seen, setSeen] = useState(resting);
  if (seen !== resting) {
    setSeen(resting);
    // End rest clears the deadline, and has moved on already.
    const next = !resting && workout?.restDeadline ? afterRest(workout, index) : null;
    if (next !== null) setIndex(next);
  }
  const before = useRef({ resting, index });
  useEffect(() => {
    if (before.current.resting && !resting && before.current.index !== index) onFooterChange();
    before.current = { resting, index };
  });
}
