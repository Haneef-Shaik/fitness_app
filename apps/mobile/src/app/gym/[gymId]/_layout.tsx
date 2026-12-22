import { Stack } from 'expo-router';
import { GymLoader, GymScreenGate } from '@/features/gym/GymProvider';
import { RosterSweeper } from '@/features/gym/roster/RosterSweeper';

export default function GymLayout() {
  return (
    <GymLoader>
      <RosterSweeper />
      <Stack
        screenOptions={{ headerShown: false }}
        screenLayout={({ route, children }) => (
          <GymScreenGate screen={route.name}>{children}</GymScreenGate>
        )}
      />
    </GymLoader>
  );
}
