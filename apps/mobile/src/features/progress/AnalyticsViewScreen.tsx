import { useLocalSearchParams, useRouter } from 'expo-router';
import { localDateAt, trainingRecords, trainingSummary } from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { t } from '@/lib/i18n';
import { CachedContent } from '@/states/CachedContent';
import { cachedState } from './cached-state';
import { NotFoundState } from '@/states/NotFoundState';
import { Header, Screen, StatePanel } from '@/ui';
import { viewFromParam } from './analytics-model';
import { VIEW_COPY } from './AnalyticsScreen';
import {
  AdherenceView,
  BalanceView,
  FormulaView,
  ProgressionView,
  RecordsView,
  VolumeView,
} from './AnalyticsViews';
import { RangePicker, rangeFromParam, useRange } from './RangePicker';

/** G-02…G-07: one analytics view over the range chosen on the overview (or changed here). */
export function AnalyticsViewScreen() {
  const params = useLocalSearchParams<{
    view?: string;
    range?: string;
    from?: string;
    to?: string;
    lift?: string;
  }>();
  const member = useMember();
  const { data, profile } = member;
  const router = useRouter();
  const view = viewFromParam(params.view);
  const today = localDateAt(new Date(), profile.timezone);
  const range = useRange(today, rangeFromParam(params.range, '30'), {
    from: params.from ?? '',
    to: params.to ?? '',
  });
  if (!view)
    return (
      <Screen>
        <Header title={t('analyticsTitle')} back />
        <NotFoundState onGoHome={() => router.replace('/today')} />
      </Screen>
    );
  const dates = range.dates;
  const ranged = view !== 'records' && view !== 'formula';
  const empty =
    view === 'records'
      ? trainingRecords(data.sessions).length === 0
      : view !== 'formula' &&
        view !== 'adherence' &&
        (!dates || trainingSummary(data.sessions, dates).sessions === 0);
  return (
    <Screen>
      <Header title={t(VIEW_COPY[view].title)} back />
      {ranged && <RangePicker range={range} />}
      <CachedContent {...cachedState(member)}>
        {empty ? (
          <StatePanel kind="empty" title={t('analyticsEmpty')} body={t('analyticsEmptyBody')} />
        ) : view === 'formula' ? (
          <FormulaView />
        ) : view === 'records' ? (
          <RecordsView unit={profile.weightUnit} sessions={data.sessions} />
        ) : !dates ? null : view === 'volume' ? (
          <VolumeView
            today={today}
            unit={profile.weightUnit}
            sessions={data.sessions}
            range={dates}
          />
        ) : view === 'progression' ? (
          <ProgressionView
            today={today}
            unit={profile.weightUnit}
            sessions={data.sessions}
            range={dates}
            {...(params.lift ? { initialLift: params.lift } : {})}
          />
        ) : view === 'balance' ? (
          <BalanceView unit={profile.weightUnit} sessions={data.sessions} range={dates} />
        ) : (
          <AdherenceView occurrences={data.occurrences} range={dates} today={today} />
        )}
      </CachedContent>
    </Screen>
  );
}
