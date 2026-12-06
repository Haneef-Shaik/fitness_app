import { Stack } from 'expo-router';
import { GymProvider } from '@/features/gym/GymProvider';
import { RosterSweeper } from '@/features/gym/roster/RosterSweeper';

export default function GymLayout() {
  return (
    <GymProvider>
      <RosterSweeper />
      <Stack screenOptions={{ headerShown: false }} />
    </GymProvider>
  );
}
