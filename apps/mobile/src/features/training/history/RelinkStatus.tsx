import { View } from 'react-native';
import type { Operation } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { formatDate, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, Banner, Card } from '@/ui';
import { Ink } from '../parts/Ink';
import { dayNameOf, reasonOf, REJECTED_COPY, relinkTarget } from './relink-model';

/**
 * AP-2.relink: where a move of this workout stands (PRD 20.2, 20.3). Pending: it is kept and will be sent (and, offline, says so).
 * Conflict: the server answered 409 because the day was taken or something changed; nothing was overwritten, and the member chooses
 * another day or keeps the workout where it was. Rejected: the move is not allowed, in words of its own reason.
 */
export function RelinkStatus({
  operation,
  onChooseAgain,
  onKeep,
}: {
  operation: Operation;
  onChooseAgain: () => void;
  onKeep: () => void;
}) {
  const { data, offline } = useMember();
  const { theme } = useTheme();
  const reason = reasonOf(operation);
  const target = relinkTarget(data, operation);
  if (operation.status === 'conflict' || operation.status === 'rejected') {
    const conflict = operation.status === 'conflict';
    const changed = reason === 'changed' || (conflict && reason !== 'occupied');
    return (
      <Card tone="high" testID="relink-review">
        <Banner
          kind={conflict ? 'warning' : 'error'}
          title={
            conflict
              ? t(changed ? 'relinkChangedTitle' : 'relinkConflictTitle')
              : t('relinkRejectedTitle')
          }
          message={t(conflict && changed ? 'relinkChangedBody' : REJECTED_COPY[reason])}
        />
        <View style={{ gap: theme.spacing.sm }}>
          <AppButton label={t('relinkChooseAgain')} onPress={onChooseAgain} testID="relink-again" />
          <AppButton
            label={t('relinkKeepWhere')}
            variant="secondary"
            onPress={onKeep}
            testID="relink-keep"
          />
        </View>
      </Card>
    );
  }
  return (
    <Card tone="tonal" testID="relink-pending">
      <Ink on="tonal" variant="titleMedium" accessibilityRole="header">
        {t('relinkPendingTitle')}
      </Ink>
      {target && (
        <Ink on="tonal">
          {tf('relinkPendingBody', {
            day: dayNameOf(data, target),
            date: formatDate(target.date, 'weekdayDayMonth'),
          })}
        </Ink>
      )}
      {offline && <Ink on="tonal">{t('relinkPendingOffline')}</Ink>}
    </Card>
  );
}
