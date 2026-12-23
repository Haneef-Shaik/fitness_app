import { View } from 'react-native';
import { addDays, type Occurrence } from '@fitlog/domain';
import { formatDate, t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Chip, Sheet } from '@/ui';

/** How far ahead the sheet offers: two weeks covers a missed day, a trip or a swapped weekend. */
const OFFERED_DAYS = 14;

export interface MoveSheetProps {
  /** The planned workout being moved, or null while the sheet is closed. */
  occurrence: Occurrence | null;
  today: string;
  onDismiss: () => void;
  onPick: (occurrence: Occurrence, date: string) => void;
}

/** AP-5: pick a day for one planned workout. A day is tapped, never typed; its own date is not offered. */
export function MoveSheet({ occurrence, today, onDismiss, onPick }: MoveSheetProps) {
  const { theme } = useTheme();
  const days = Array.from({ length: OFFERED_DAYS }, (_, i) => addDays(today, i)).filter(
    (date) => date !== occurrence?.date,
  );
  return (
    <Sheet
      visible={occurrence !== null}
      title={t('trainSchedMoveTitle')}
      closeLabel={t('cancel')}
      onDismiss={onDismiss}
    >
      <AppText tone="muted">{t('trainSchedMoveBody')}</AppText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
        {occurrence &&
          days.map((date) => (
            <Chip
              key={date}
              label={formatDate(date, 'weekdayDayMonth')}
              onPress={() => onPick(occurrence, date)}
            />
          ))}
      </View>
    </Sheet>
  );
}
