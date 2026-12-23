import { Stack } from 'expo-router';
import { GymLoader, GymScreenGate } from '@/features/gym/GymProvider';

export default function GymLayout() {
  return (
    <GymLoader>
      <Stack
        screenOptions={{ headerShown: false }}
        screenLayout={({ route, children }) => (
          <GymScreenGate screen={route.name}>{children}</GymScreenGate>
        )}
      />
    </GymLoader>
  );
}
