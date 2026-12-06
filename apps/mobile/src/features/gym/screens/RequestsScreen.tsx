import { useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { gymCommand, loadGymAccount, type GymRequest } from '@/data/gym-api';
import { previewRequest, type RequestPreview } from '@/data/gym-register-api';
import { formatDate, formatMoney, t, tf } from '@/lib/i18n';
import type { CopyKey } from '@/lib/i18n';
import { AppButton, AppText, Banner, Card, Field, Header, Screen, StatePanel } from '@/ui';
import { useGym } from '../GymProvider';
import { commandErrorKey } from './command-error';
import { LoadGate, useLoad } from './use-load';

const STATUS: Readonly<Record<string, CopyKey>> = {
  pending: 'ownRequestPending',
  approved: 'ownRequestApproved',
  rejected: 'ownRequestRejected',
  cancelled: 'ownRequestCancelled',
};
const CONFLICTS: Readonly<Record<string, CopyKey>> = {
  PLAN_UNKNOWN: 'ownConflict_PLAN_UNKNOWN',
  PLAN_ARCHIVED: 'ownConflict_PLAN_ARCHIVED',
  MEMBER_ARCHIVED: 'ownConflict_MEMBER_ARCHIVED',
  MEMBERSHIP_OVERLAP: 'ownConflict_MEMBERSHIP_OVERLAP',
  RENEWAL_TARGET_UNKNOWN: 'ownConflict_RENEWAL_TARGET_UNKNOWN',
  RENEWAL_MUST_START_AT_PREVIOUS_END: 'ownConflict_RENEWAL_MUST_START_AT_PREVIOUS_END',
  MEMBERSHIP_UNKNOWN: 'ownConflict_MEMBERSHIP_UNKNOWN',
  MEMBERSHIP_ALREADY_CANCELLED: 'ownConflict_MEMBERSHIP_ALREADY_CANCELLED',
};

function RequestCard({
  request,
  gymId,
  onChanged,
}: {
  request: GymRequest;
  gymId: string;
  onChanged: () => void;
}) {
  const [preview, setPreview] = useState<RequestPreview | null>(null);
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState<CopyKey | null>(null);
  const [busy, setBusy] = useState(false);

  async function act(kind: 'request.approve' | 'request.reject') {
    if (!preview || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await gymCommand(
        gymId,
        kind,
        kind === 'request.approve'
          ? {
              requestId: request.id,
              expectedRevision: preview.requestRevision,
              previewHash: preview.previewHash,
            }
          : {
              requestId: request.id,
              expectedRevision: preview.requestRevision,
              reason: reason.trim(),
            },
        Crypto.randomUUID(),
      );
      onChanged();
    } catch (error) {
      setProblem(commandErrorKey(error));
    } finally {
      setBusy(false);
    }
  }

  async function review() {
    setProblem(null);
    try {
      setPreview(await previewRequest(gymId, request.id));
    } catch (error) {
      setProblem(commandErrorKey(error));
    }
  }

  return (
    <Card>
      <AppText variant="title">{request.reason}</AppText>
      <AppText tone="muted">
        {tf('ownRequestStatus', { status: t(STATUS[request.status] ?? 'ownRequestPending') })}
      </AppText>
      {request.status === 'pending' && !preview && (
        <AppButton
          label={t('ownRequestReview')}
          variant="secondary"
          onPress={() => {
            void review();
          }}
        />
      )}
      {preview && request.status === 'pending' && (
        <>
          {preview.plan && (
            <AppText>{tf('ownRequestPrice', { fee: formatMoney(preview.plan.feePaise) })}</AppText>
          )}
          {preview.feeChanged === true && (
            <Banner kind="warning" message={t('ownRequestPriceChanged')} />
          )}
          {preview.validThrough && (
            <AppText>{tf('ownRequestEnds', { date: formatDate(preview.validThrough) })}</AppText>
          )}
          {preview.effectiveOn && (
            <AppText>
              {tf('ownRequestEffective', { date: formatDate(preview.effectiveOn) })}
            </AppText>
          )}
          <AppText>
            {tf('ownRequestReceived', { amount: formatMoney(preview.receivedCreditPaise) })}
          </AppText>
          {preview.conflicts.length > 0 && (
            <Banner
              kind="error"
              message={tf('ownRequestConflict', {
                codes: preview.conflicts.map((c) => t(CONFLICTS[c] ?? 'ownErrRejected')).join(', '),
              })}
            />
          )}
          {declining && (
            <Field
              label={t('ownRequestDeclineReason')}
              value={reason}
              onChangeText={setReason}
              multiline
            />
          )}
          {problem && <Banner kind="error" message={t(problem)} />}
          {!declining && (
            <AppButton
              label={t('ownRequestApprove')}
              loading={busy}
              disabled={preview.conflicts.length > 0}
              onPress={() => {
                void act('request.approve');
              }}
            />
          )}
          <AppButton
            label={t('ownRequestDecline')}
            variant="outline"
            loading={busy}
            disabled={declining && reason.trim() === ''}
            onPress={() => {
              if (declining) void act('request.reject');
              else setDeclining(true);
            }}
          />
        </>
      )}
      {!preview && problem && <Banner kind="error" message={t(problem)} />}
    </Card>
  );
}

/** A member's front-desk requests. Owner and manager decide them, each with today's price, dates and conflicts (`membership.approve`). */
export function RequestsScreen() {
  const { memberId = '' } = useLocalSearchParams<{ memberId: string }>();
  const { gym } = useGym();
  const { state, reload } = useLoad(() => loadGymAccount(gym.id, memberId), [gym.id, memberId]);
  return (
    <Screen>
      <Header title={t('ownRequestsTitle')} back />
      <LoadGate state={state} onRetry={reload}>
        {(account) =>
          (account.requests ?? []).length === 0 ? (
            <StatePanel kind="empty" title={t('ownRequestsEmpty')} />
          ) : (
            <>
              <AppText variant="title">{`${account.member.name} · #${account.member.number}`}</AppText>
              {(account.requests ?? []).map((request) => (
                <RequestCard key={request.id} request={request} gymId={gym.id} onChanged={reload} />
              ))}
            </>
          )
        }
      </LoadGate>
    </Screen>
  );
}
