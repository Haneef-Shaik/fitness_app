import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMember } from '@/data/MemberProvider';
import { LoggerView, type LoggerNav } from './logger/LoggerView';

/** The live logger route (`/workout/[id]`): E-03, E-04, E-08 and E-11 over the member workspace (SC-1). */
export function WorkoutScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const member = useMember();
  const router = useRouter();
  const nav: LoggerNav = {
    back: () => (router.canGoBack() ? router.back() : router.replace('/today')),
    toSync: () => router.push('/sync'),
    toEditSet: (setId) => router.push({ pathname: '/set-edit', params: { sessionId: id, setId } }),
    toAddExercise: () => router.push({ pathname: '/exercises', params: { sessionId: id } }),
    toSwap: (instanceId) =>
      router.push({
        pathname: '/exercises',
        params: { sessionId: id, swapInstanceId: instanceId },
      }),
    toPlates: () => router.push('/plates'),
    toToday: () => router.replace('/today'),
    toHistory: () => router.replace('/history'),
  };
  return <LoggerView member={member} sessionId={id} nav={nav} />;
}
