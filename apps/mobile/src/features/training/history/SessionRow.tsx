import { View } from 'react-native';
import type { WorkoutSession } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { ListRow } from '@/ui';
import { withName } from '../parts/DayWorkoutCard';
import { sessionTitle, shortDay, summaryLine, volumeText } from '../parts/format';
import { SyncChip, type Sync } from '../parts/TrainFrame';

/** One finished workout on a list: what it trained, the date and its own name, the summary and, until the server has it, a "Saved on this device" chip. */
export function SessionRow({
  session,
  today,
  sync,
  onPress,
}: {
  session: WorkoutSession;
  today: string;
  sync: Sync;
  onPress: () => void;
}) {
  const { theme } = useTheme();
  const { profile } = useMember();
  const { title, name } = sessionTitle(session);
  const volume = volumeText(session, profile.weightUnit);
  const facts = [
    summaryLine(session),
    ...(volume ? [tf('trainRowLifted', { value: volume })] : []),
  ].join(' · ');
  return (
    <View style={{ gap: theme.spacing.xs }}>
      <ListRow
        title={title}
        supporting={`${withName(shortDay(session.localDate, today), name)}\n${facts}`}
        onPress={onPress}
      />
      {sync !== 'synced' && (
        <View style={{ alignItems: 'flex-start', paddingHorizontal: theme.spacing.lg }}>
          <SyncChip sync={sync} />
        </View>
      )}
    </View>
  );
}
