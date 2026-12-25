import { useRouter } from 'expo-router';
import { useGym } from './GymProvider';

type GymScreen =
  | 'calls'
  | 'device-visits'
  | 'dues'
  | 'import'
  | 'mark-visit'
  | 'members'
  | 'payment'
  | 'plans'
  | 'reconcile'
  | 'reports'
  | 'visits';

/** Opens another screen of this gym, or one of its members. */
export function useGymOpen() {
  const { gym } = useGym();
  const router = useRouter();
  const gymId = gym.id;
  return {
    screen: (name: GymScreen) =>
      router.push({ pathname: `/gym/[gymId]/${name}`, params: { gymId } }),
    member: (memberId: string) =>
      router.push({ pathname: '/gym/[gymId]/member', params: { gymId, memberId } }),
    newMember: () =>
      router.push({ pathname: '/gym/[gymId]/member-edit', params: { gymId, memberId: 'new' } }),
  };
}
