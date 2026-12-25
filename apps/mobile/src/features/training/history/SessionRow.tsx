import { View } from 'react-native';
import type { WorkoutSession } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { formatDate, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { ListRow } from '@/ui';
import { summaryLine, volumeText } from '../parts/format';
import { SyncChip, type Sync } from '../parts/TrainFrame';

/** One finished workout on a list: name, date, the summary and, until the server has it, a "Saved on this device" chip. */
export function SessionRow({
  session,
  sync,
  onPress,
}: {
  session: WorkoutSession;
  sync: Sync;
  onPress: () => void;
}) {
  const { theme } = useTheme();
  const { profile } = useMember();
  const volume = volumeText(session, profile.weightUnit);
  const facts = [
    summaryLine(session),
    ...(volume ? [tf('trainRowLifted', { value: volume })] : []),
  ].join(' · ');
  return (
    <View style={{ gap: theme.spacing.xs }}>
      <ListRow
        title={session.name}
        supporting={`${formatDate(session.localDate)}\n${facts}`}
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
