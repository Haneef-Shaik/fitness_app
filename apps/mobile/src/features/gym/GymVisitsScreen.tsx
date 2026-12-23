import { useCallback, useRef, useState, useSyncExternalStore } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { gymCommand } from '@/data/gym-api';
import {
  canResendVisit,
  discardOperation,
  gymOperations,
  resendVisit,
  type GymOperation,
} from '@/data/gym-outbox';
import {
  loadMemberLabels,
  loadStaffVisits,
  type MemberLabel,
  type StaffVisit,
} from '@/data/gym-visits-api';
import { useMember } from '@/data/MemberProvider';
import { formatDateTime, formatNumber, t, type CopyKey } from '@/lib/i18n';
import { ErrorState } from '@/states/ErrorState';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, Chip, Header, Screen, StatePanel } from '@/ui';
import { useGym } from './GymProvider';
import { loadRoster } from './roster/roster-store';
import { VisitDetail } from './visits/VisitDetail';
import { standingKey, standingOfVerification } from './visits/visit-standing';

const PAGE = 50;
type Filter = 'all' | 'needs_review';
const REFUSAL: Readonly<Record<string, CopyKey>> = {
  role_revoked: 'visitRefusedRoleRevoked',
  link_revoked: 'visitRefusedLinkRevoked',
  roster_stale: 'visitRefusedRosterStale',
  future_time: 'visitRefusedFutureTime',
  invalid_input: 'visitRefusedInvalid',
};

/**
 * O-12: the visits of a gym, with the evidence. Staff marks, member check-ins and device files sit in one list, each called what
 * it is (Staff verified, Self check-in, Unverified, Needs attention). The first section is what is waiting on this phone and what
 * the server refused for good, in the app's own words; the list below it is the server's.
 */
export function GymVisitsScreen() {
  const { gym, can } = useGym();
  const { store, profile } = useMember();
  const router = useRouter();
  const { theme } = useTheme();
  const [filter, setFilter] = useState<Filter>('all');
  const [limit, setLimit] = useState(PAGE);
  const [attempt, setAttempt] = useState(0);
  const [visits, setVisits] = useState<readonly StaffVisit[] | null>(null);
  const [labels, setLabels] = useState<ReadonlyMap<string, MemberLabel>>(new Map());
  const [failure, setFailure] = useState<{ error: unknown; referenceId: string } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  // The clock the kept list is judged against; it is read once, never during a render.
  const [now] = useState(() => Date.now());
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [reviewFailed, setReviewFailed] = useState(false);
  const reviewOperation = useRef<{
    visit: string;
    decision: 'accept' | 'reject';
    id: string;
  } | null>(null);
  useSyncExternalStore(store.subscribe, store.getSnapshot);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void (async () => {
        try {
          const page = await loadStaffVisits(gym.id, { status: filter, limit });
          const names = await loadMemberLabels(
            gym.id,
            page.visits.map((v) => v.memberId),
          ).catch(() => new Map<string, MemberLabel>());
          if (!active) return;
          setVisits(page.visits);
          setLabels(names);
          setFailure(null);
        } catch (error) {
          if (active) setFailure({ error, referenceId: Crypto.randomUUID() });
        }
      })();
      return () => {
        active = false;
      };
      // `attempt` is the retry: a press runs the load again.
      // eslint-disable-next-line react-hooks/exhaustive-deps -- `attempt` is the retry trigger, not a value the effect reads
    }, [gym.id, filter, limit, attempt]),
  );

  async function review(visit: StaffVisit, decision: 'accept' | 'reject') {
    if (reviewing !== null) return;
    setReviewing(visit.id);
    setReviewFailed(false);
    // One operation id per visit and decision while it is being decided, so a retry of the same press replays on the server and the other
    // decision is a new command (the same id with other contents is refused as reused).
    if (
      reviewOperation.current?.visit !== visit.id ||
      reviewOperation.current.decision !== decision
    )
      reviewOperation.current = { visit: visit.id, decision, id: Crypto.randomUUID() };
    try {
      await gymCommand(
        gym.id,
        'visit.review',
        { visitId: visit.id, decision },
        reviewOperation.current.id,
      );
      reviewOperation.current = null;
      setOpen(null);
      setAttempt((n) => n + 1);
    } catch {
      setReviewFailed(true);
    } finally {
      setReviewing(null);
    }
  }

  const here = gymOperations(store).filter(
    (o) => o.kind === 'visit.record' && o.gymId.toLowerCase() === gym.id.toLowerCase(),
  );
  const waiting = here.filter((o) => o.status === 'pending');
  const refused = here.filter((o) => o.status === 'rejected' || o.status === 'conflict');
  const roster = loadRoster(store, { userId: profile.id, gymId: gym.id }, now).roster;
  const nameOf = (o: GymOperation) =>
    roster?.rows.find((r) => r.id === o.payload.memberId)?.name ?? t('visitMemberFallback');

  return (
    <Screen>
      <Header title={t('visits')} />
      <View style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
        <Chip
          label={t('visitsFilterAll')}
          selected={filter === 'all'}
          onPress={() => {
            setVisits(null);
            setFilter('all');
          }}
        />
        <Chip
          label={t('visitsFilterReview')}
          selected={filter === 'needs_review'}
          onPress={() => {
            setVisits(null);
            setFilter('needs_review');
          }}
        />
      </View>
      {(waiting.length > 0 || refused.length > 0) && (
        <View style={{ gap: theme.spacing.sm }}>
          {waiting.length > 0 && <AppText variant="title">{t('visitsOnPhoneTitle')}</AppText>}
          {waiting.map((o) => (
            <Card key={o.id}>
              <AppText>
                {nameOf(o)} · {formatDateTime(String(o.payload.occurredAt), gym.timezone)}
              </AppText>
              <AppText tone="muted">{t('visitQueuedNote')}</AppText>
            </Card>
          ))}
          {refused.length > 0 && <AppText variant="title">{t('visitsAttentionTitle')}</AppText>}
          {refused.map((o) => (
            <Card key={o.id}>
              <AppText>
                {nameOf(o)} · {formatDateTime(String(o.payload.occurredAt), gym.timezone)}
              </AppText>
              <AppText>{t(REFUSAL[o.reason ?? ''] ?? 'visitRefusedOther')}</AppText>
              {canResendVisit(o, profile.id) && (
                <AppButton
                  label={t('visitSendAgain')}
                  onPress={() => {
                    void resendVisit(store, o.id).catch(() => undefined);
                  }}
                />
              )}
              <AppButton
                label={t('visitRemoveRefused')}
                variant="outline"
                onPress={() => {
                  void discardOperation(store, o.id).catch(() => undefined);
                }}
              />
            </Card>
          ))}
        </View>
      )}
      {failure ? (
        <ErrorState
          referenceId={failure.referenceId}
          error={failure.error}
          onRetry={() => {
            setFailure(null);
            setAttempt((n) => n + 1);
          }}
        />
      ) : visits === null ? (
        <StatePanel kind="loading" title={t('loadingData')} />
      ) : visits.length === 0 ? (
        <StatePanel kind="empty" title={t('noVisitsYet')} />
      ) : (
        visits.map((visit) => {
          const label = labels.get(visit.memberId);
          const shown = open === visit.id;
          return (
            <Card key={visit.id}>
              <AppText variant="title">
                {label
                  ? `${label.name} · #${formatNumber(label.number)}`
                  : t('visitMemberFallback')}
              </AppText>
              <AppText>
                {formatDateTime(visit.occurredAt, gym.timezone)} ·{' '}
                {t(standingKey(standingOfVerification(visit.verification)))}
              </AppText>
              <AppButton
                label={t(shown ? 'visitDetailClose' : 'visitDetailOpen')}
                variant="outline"
                onPress={() => {
                  setReviewFailed(false);
                  setOpen(shown ? null : visit.id);
                }}
              />
              {shown && (
                <>
                  <VisitDetail
                    visit={visit}
                    timezone={gym.timezone}
                    canReview={can('visit.review')}
                    reviewing={reviewing === visit.id}
                    onReview={(decision) => void review(visit, decision)}
                  />
                  {reviewFailed && <AppText tone="error">{t('visitReviewFailed')}</AppText>}
                </>
              )}
            </Card>
          );
        })
      )}
      {visits !== null && visits.length >= limit && (
        <AppButton
          label={t('next')}
          variant="secondary"
          onPress={() => setLimit((n) => n + PAGE)}
        />
      )}
      {can('visit.mark') && (
        <AppButton
          label={t('markVisit')}
          onPress={() =>
            router.push({ pathname: '/gym/[gymId]/mark-visit', params: { gymId: gym.id } })
          }
        />
      )}
      {can('visit.import') && (
        <AppButton
          label={t('visitImportOpen')}
          variant="secondary"
          onPress={() =>
            router.push({ pathname: '/gym/[gymId]/device-visits', params: { gymId: gym.id } })
          }
        />
      )}
    </Screen>
  );
}
