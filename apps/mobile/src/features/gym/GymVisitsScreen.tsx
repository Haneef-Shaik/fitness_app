import { useState } from 'react';
import { View } from 'react-native';
import type { StaffVisit } from '@/data/gym-visits-api';
import { formatDate, formatNumber, formatTime, t } from '@/lib/i18n';
import { ErrorState } from '@/states/ErrorState';
import { useTheme } from '@/theme';
import {
  AppButton,
  AppText,
  Banner,
  Choice,
  Header,
  ListRow,
  Screen,
  Sheet,
  StatePanel,
} from '@/ui';
import { useGym } from './GymProvider';
import { useGymOpen } from './use-gym-open';
import { PhoneVisits } from './visits/PhoneVisits';
import { useVisits } from './visits/use-visits';
import { visitDays } from './visits/visit-days';
import { VisitDetail } from './visits/VisitDetail';
import { standingKey, standingOfVerification } from './visits/visit-standing';

/**
 * O-12: the visits of a gym, day by day, with the evidence behind each one. Staff marks, member check-ins and device files sit in
 * one list, each called what it is (Staff verified, Self check-in, Unverified, Needs attention). Marking a visit comes first,
 * because that is what the desk opens this for; what is waiting on this phone comes before what the server holds.
 */
export function GymVisitsScreen() {
  const { gym, can } = useGym();
  const { theme } = useTheme();
  const open = useGymOpen();
  const list = useVisits(gym.id);
  const [shown, setShown] = useState<StaffVisit | null>(null);
  const { visits } = list;
  const nameOf = (visit: StaffVisit) => {
    const label = list.labels.get(visit.memberId);
    return label ? `${label.name} · #${formatNumber(label.number)}` : t('visitMemberFallback');
  };
  const close = () => {
    list.forgetFailure();
    setShown(null);
  };

  return (
    <Screen>
      <Header title={t('visits')} />
      {can('visit.mark') && (
        <AppButton label={t('markVisit')} onPress={() => open.screen('mark-visit')} />
      )}
      <PhoneVisits />
      <View style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
        <Choice
          label={t('visitsFilterAll')}
          selected={list.filter === 'all'}
          onPress={() => list.choose('all')}
        />
        <Choice
          label={t('visitsFilterReview')}
          selected={list.filter === 'needs_review'}
          onPress={() => list.choose('needs_review')}
        />
      </View>
      {list.failure ? (
        <ErrorState
          referenceId={list.failure.referenceId}
          error={list.failure.error}
          onRetry={list.retry}
        />
      ) : visits === null ? (
        <StatePanel kind="loading" title={t('loadingData')} />
      ) : visits.length === 0 ? (
        <StatePanel
          kind="empty"
          title={t(list.filter === 'all' ? 'noVisitsYet' : 'deskVisitsNoneToCheck')}
        />
      ) : (
        visitDays(visits).map(({ day, visits: onDay }) => (
          <View key={day} style={{ gap: theme.spacing.sm }}>
            <AppText variant="title">{formatDate(day)}</AppText>
            {onDay.map((visit) => (
              <ListRow
                key={visit.id}
                title={nameOf(visit)}
                supporting={`${formatTime(visit.occurredAt, gym.timezone)} · ${t(standingKey(standingOfVerification(visit.verification)))}`}
                onPress={() => setShown(visit)}
              />
            ))}
          </View>
        ))
      )}
      {list.hasMore && (
        <AppButton label={t('ownLoadMore')} variant="secondary" onPress={list.loadMore} />
      )}
      {can('visit.import') && (
        <ListRow title={t('visitImportOpen')} onPress={() => open.screen('device-visits')} />
      )}
      <Sheet
        visible={shown !== null}
        title={shown ? nameOf(shown) : ''}
        closeLabel={t('close')}
        onDismiss={close}
      >
        {shown && (
          <>
            <VisitDetail
              visit={shown}
              timezone={gym.timezone}
              canReview={can('visit.review')}
              reviewing={list.reviewing}
              onReview={(decision) =>
                void list.review(shown, decision).then((done) => {
                  if (done) close();
                })
              }
            />
            {list.reviewFailed && <Banner kind="error" message={t('visitReviewFailed')} />}
            <AppButton
              label={t('deskOpenMember')}
              variant="outline"
              onPress={() => {
                close();
                open.member(shown.memberId);
              }}
            />
          </>
        )}
      </Sheet>
    </Screen>
  );
}
