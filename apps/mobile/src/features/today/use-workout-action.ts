import { useState } from 'react';
import { useRouter } from 'expo-router';
import type { TodaySummary } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { t } from '@/lib/i18n';

/** Starts or resumes what the workout card offers; shared with the quick actions (B-03). */
export function useWorkoutAction(summary: TodaySummary['workout'] | null) {
  const { data, store } = useMember();
  const router = useRouter();
  const [error, setError] = useState('');
  async function run() {
    setError('');
    try {
      let id: string;
      if (summary?.action === 'resume') id = summary.sessionId;
      else if (summary?.action === 'start') {
        const programme = data.programmes.find((p) => p.id === summary.programmeId);
        const day = programme?.days.find((d) => d.id === summary.dayId);
        const occurrence = data.occurrences.find((o) => o.id === summary.occurrenceId);
        id = await store.startWorkout(day?.name ?? t('scratchWorkout'), day, programme, occurrence);
      } else id = await store.startWorkout(t('scratchWorkout'));
      router.push({ pathname: '/workout/[id]', params: { id } });
    } catch {
      // The store's or server's own words are never shown (they are not translated).
      setError(t('todayStartFailed'));
    }
  }
  return { run, error };
}
