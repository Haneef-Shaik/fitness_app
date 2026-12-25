import { addDays } from '@fitlog/domain';
import { formatDate, formatNumber, t, tf, type CopyKey } from '@/lib/i18n';
import { AppButton, AppText, Banner, Card, Header, Screen } from '@/ui';
import { pauseDates } from './pause-words';
import type { PauseReview, Pauses } from './use-pauses';

const lastDay = (endsOn: string) => formatDate(addDays(endsOn, -1));

/** The days off, how many were used and how many are left: the same card before and after a decision. */
function PauseDays({ review }: { readonly review: PauseReview }) {
  const { data, freeze, kind, payload } = review;
  const back = kind === 'approve' ? freeze.ends_on : String(payload.returnOn);
  return (
    <Card tone="tonal">
      <AppText variant="title">
        {kind === 'approve'
          ? pauseDates(freeze.starts_on, back)
          : `${t('deskPauseReturnDay')}: ${formatDate(back)}`}
      </AppText>
      <AppText>{tf('deskPauseLength', { count: formatNumber(data.consumedDays) })}</AppText>
      <AppText>
        {formatNumber(data.remainingDays)} {t('remainingAllowance')}
      </AppText>
      {kind === 'unfreeze' && (
        <AppText>{tf('deskPauseGiven', { count: formatNumber(data.restoredDays) })}</AppText>
      )}
    </Card>
  );
}

function Gap({ days }: { readonly days: number }) {
  return days > 0 ? (
    <Banner
      kind="warning"
      message={`${t('inactiveGap')}: ${formatNumber(days)} · ${t('keepRenewalDates')}`}
    />
  ) : null;
}

/** Every date the decision would move, old beside new, before anyone agrees to it. */
export function PauseReviewScreen(props: {
  readonly review: PauseReview;
  readonly pauses: Pauses;
}) {
  const { review, pauses } = props;
  const { data, kind, payload } = review;
  const term = data.changes[0]!;
  const moves = Boolean(payload.shiftRenewals);
  const confirmKey: CopyKey =
    kind === 'unfreeze'
      ? 'confirmReturn'
      : data.needsShift
        ? 'approveFreezeShift'
        : 'approveFreeze';
  return (
    <Screen>
      <Header
        title={t(kind === 'approve' ? 'reviewFreeze' : 'earlyReturn')}
        back
        onBack={pauses.closeReview}
      />
      <PauseDays review={review} />
      <Card>
        <AppText variant="title">{t('currentValidity')}</AppText>
        <AppText>
          {t('validThrough')} {lastDay(term.oldEndsOn)} → {lastDay(term.endsOn)}
        </AppText>
      </Card>
      {data.proposedRenewals.map((renewal) => (
        <Card key={renewal.id}>
          <AppText variant="title">{t(moves ? 'renewalShift' : 'keepRenewalDates')}</AppText>
          <AppText>
            {moves
              ? `${formatDate(renewal.oldStartsOn)} → ${formatDate(renewal.startsOn)}`
              : formatDate(renewal.oldStartsOn)}{' '}
            · {t('validThrough')} {lastDay(moves ? renewal.endsOn : renewal.oldEndsOn)}
          </AppText>
        </Card>
      ))}
      <Gap days={data.gapDays} />
      <AppText tone="muted">{t('declineFreezeHint')}</AppText>
      {pauses.problem && <Banner kind="error" message={t(pauses.problem)} />}
      <AppButton
        label={t(confirmKey)}
        loading={pauses.busy}
        onPress={() => void pauses.confirm()}
      />
      <AppButton
        label={t('declineChange')}
        variant="secondary"
        disabled={pauses.busy}
        onPress={pauses.closeReview}
      />
    </Screen>
  );
}

/** What was saved, with the dates as they are now. */
export function PauseOutcomeScreen(props: {
  readonly outcome: PauseReview;
  readonly onDone: () => void;
}) {
  const { outcome, onDone } = props;
  const [term, ...renewals] = outcome.data.changes;
  const title: CopyKey =
    outcome.kind === 'unfreeze'
      ? 'earlyReturnUpdated'
      : renewals.length > 0
        ? 'freezeRenewalUpdated'
        : 'freezeSaved';
  return (
    <Screen>
      <Header title={t(title)} back onBack={onDone} />
      <PauseDays review={outcome} />
      <Card>
        <AppText variant="title">{t('currentValidity')}</AppText>
        <AppText>
          {t('validThrough')} {lastDay(term!.endsOn)}
        </AppText>
      </Card>
      {renewals.map((renewal) => (
        <Card key={renewal.id}>
          <AppText variant="title">{t('soldRenewalShifted')}</AppText>
          <AppText>
            {t('startsOn')} {formatDate(renewal.startsOn)} · {t('validThrough')}{' '}
            {lastDay(renewal.endsOn)}
          </AppText>
        </Card>
      ))}
      <Gap days={outcome.data.gapDays} />
      <AppText tone="muted">{t('freezeCommittedHint')}</AppText>
      <AppButton label={t('backToMember')} onPress={onDone} />
    </Screen>
  );
}
