import { View } from 'react-native';
import type { WorkoutSession } from '@fitlog/domain';
import { formatDate } from '@/lib/i18n';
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
  const volume = volumeText(session);
  return (
    <View style={{ gap: theme.spacing.xs }}>
      <ListRow
        title={session.name}
        supporting={`${formatDate(session.localDate)} · ${summaryLine(session)}`}
        {...(volume ? { trailingText: volume } : {})}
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
