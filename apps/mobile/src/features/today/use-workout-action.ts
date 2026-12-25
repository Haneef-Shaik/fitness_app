import { useState } from 'react';
import { useRouter } from 'expo-router';
import type { TodaySummary } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { t } from '@/lib/i18n';

/** Starts or resumes what the workout card offers, or opens the choice of one; shared with the quick actions (B-03). */
export function useWorkoutAction(summary: TodaySummary['workout'] | null) {
  const { data, store } = useMember();
  const router = useRouter();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  /** Starts or resumes; resolves true once the workout opened, false when it could not start (the error is set). */
  async function run(): Promise<boolean> {
    setError('');
    // Nothing is due: which workout to do is the member's choice, made on the start screen.
    if (!summary || summary.action === 'choose') {
      router.push('/workout-start');
      return true;
    }
    setBusy(true);
    try {
      let id: string;
      if (summary.action === 'resume') id = summary.sessionId;
      else {
        const programme = data.programmes.find((p) => p.id === summary.programmeId);
        const day = programme?.days.find((d) => d.id === summary.dayId);
        const occurrence = data.occurrences.find((o) => o.id === summary.occurrenceId);
        id = await store.startWorkout(day?.name ?? t('scratchWorkout'), day, programme, occurrence);
      }
      router.push({ pathname: '/workout/[id]', params: { id } });
      return true;
    } catch {
      // The store's or server's own words are never shown (they are not translated).
      setError(t('todayStartFailed'));
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { run, error, busy, clearError: () => setError('') };
}
