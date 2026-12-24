import { useMemo, useRef, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Crypto from 'expo-crypto';
import type { Exercise } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { t, tf } from '@/lib/i18n';
import { AppButton, ListRow, StatePanel } from '@/ui';
import { TrainFrame } from '../parts/TrainFrame';
import { ActionFailure, useAction } from '../parts/use-action';
import { SubstitutionPanel } from '../substitution/SubstitutionPanel';
import { LibraryFilters } from './LibraryFilters';
import {
  addInstance,
  filterExercises,
  latestVersions,
  noFilter,
  swapInstance,
  type LibraryFilter,
} from './library-model';

/**
 * D-01 exercise library. The same list serves three jobs by its route parameters: browsing (opens D-02), adding to the
 * workout being logged, swapping one of its exercises (E-05), or choosing one for a programme day (PRD 6.1, 7.1).
 */
export function ExerciseLibraryScreen() {
  const { sessionId, swapInstanceId, selectionKey } = useLocalSearchParams<{
    sessionId?: string;
    swapInstanceId?: string;
    selectionKey?: string;
  }>();
  const { data, store, profile } = useMember();
  const router = useRouter();
  const { run, failure } = useAction();
  const [filter, setFilter] = useState<LibraryFilter>(noFilter);
  const [browsing, setBrowsing] = useState(false);
  const all = useMemo(() => latestVersions(data.exercises), [data.exercises]);
  const shown = filterExercises(all, filter);
  const options = useMemo(
    () => ({
      equipment: [...new Set(all.filter((e) => !e.archived).map((e) => e.equipment))].sort(),
      muscles: [...new Set(all.filter((e) => !e.archived).flatMap((e) => e.primaryMuscles))].sort(),
    }),
    [all],
  );
  const picking = Boolean(sessionId || selectionKey);
  const workout = data.sessions.find((s) => s.id === sessionId);
  const target = workout?.instances.find((i) => i.id === swapInstanceId);
  // Kept once seen: choosing replaces an unused exercise in place, and the screen must not change under the closing swap.
  const [replaced, setReplaced] = useState(target);
  if (target && target.id !== replaced?.id) setReplaced(target);
  const title = swapInstanceId
    ? t('trainLibSwap')
    : sessionId
      ? t('addExercise')
      : selectionKey
        ? t('trainLibChoose')
        : t('trainLibTitle');
  // One choice closes the screen; a second press during the closing animation must not add another exercise.
  const chosen = useRef(false);
  const choose = (exercise: Exercise) => {
    if (!picking) return router.push({ pathname: '/exercise-detail', params: { id: exercise.id } });
    if (chosen.current) return;
    void run(async () => {
      if (sessionId) {
        const id = Crypto.randomUUID();
        await store.updateWorkout(sessionId, (s) =>
          swapInstanceId
            ? swapInstance(s, swapInstanceId, exercise, id)
            : addInstance(s, exercise, id),
        );
        void store.sync();
      } else await store.saveDraft(selectionKey!, exercise);
      chosen.current = true;
      router.back();
    });
  };
  return (
    <TrainFrame
      title={title}
      action={all.length > 0 ? t('trainLibNew') : undefined}
      onAction={() => router.push('/exercise-new')}
    >
      {replaced && (
        <>
          <SubstitutionPanel
            key={replaced.id}
            current={replaced.exercise}
            library={all}
            sessions={data.sessions}
            performed={
              workout?.sets.filter((s) => s.instanceId === replaced.id && !s.deletedAt).length ?? 0
            }
            unit={profile.weightUnit}
            onChoose={choose}
          />
          {!browsing && (
            <AppButton
              label={t('subBrowse')}
              variant="outline"
              icon="search"
              onPress={() => setBrowsing(true)}
            />
          )}
        </>
      )}
      {replaced && !browsing ? null : all.length === 0 ? (
        <StatePanel kind="empty" title={t('trainLibEmptyTitle')} body={t('trainLibEmptyBody')} />
      ) : (
        <>
          <LibraryFilters
            filter={filter}
            onChange={setFilter}
            equipment={options.equipment}
            muscles={options.muscles}
            archivedOffered={!picking}
            count={shown.length}
          />
          {shown.length === 0 ? (
            <StatePanel
              kind="filteredEmpty"
              title={t('noExercises')}
              action={{ label: t('trainFilterClear'), onPress: () => setFilter(noFilter) }}
            />
          ) : (
            shown.map((e) => (
              <ListRow
                key={e.id}
                title={e.name}
                supporting={tf('trainLibLine', {
                  equipment: e.equipment,
                  muscles: e.primaryMuscles.join(', '),
                })}
                {...(e.archived ? { trailingText: t('trainProgArchived') } : {})}
                onPress={() => choose(e)}
              />
            ))
          )}
        </>
      )}
      <ActionFailure failure={failure} />
      {all.length === 0 && (
        <AppButton
          label={t('customExercise')}
          variant="secondary"
          icon="add"
          onPress={() => router.push('/exercise-new')}
        />
      )}
    </TrainFrame>
  );
}
