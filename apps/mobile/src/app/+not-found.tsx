import { useRouter } from 'expo-router';
import { NotFoundState } from '@/states/NotFoundState';
import { Screen } from '@/ui';

export default function NotFound() {
  const router = useRouter();
  return (
    <Screen>
      <NotFoundState onGoHome={() => router.replace('/')} />
    </Screen>
  );
}
