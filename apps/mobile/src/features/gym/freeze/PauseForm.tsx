import { useState } from 'react';
import { View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { addDays, localDateAt } from '@fitlog/domain';
import type { GymAccount } from '@/data/gym-api';
import { useDraft } from '@/data/useDraft';
import { formatDate, formatNumber, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Choice, Field } from '@/ui';
import { useGym } from '../GymProvider';
import { DayField } from '../member/DayField';
import { daysBetween, moveStart, pauseProblem, pauseRoom } from './pause-form';
import type { Pauses } from './use-pauses';

/** Asks for a pause: the first day off, the first day back and why. The dates change only once the gym approves it. */
export function PauseForm(props: {
  readonly account: GymAccount;
  readonly membershipId: string;
  readonly pauses: Pauses;
}) {
  const { account, membershipId, pauses } = props;
  const { gym, can } = useGym();
  const { theme } = useTheme();
  const today = localDateAt(new Date(), gym.timezone);
  const memberId = account.member.id;
  const draft = useDraft(`gym:${gym.id}:freeze:${memberId}`, {
    id: Crypto.randomUUID(),
    operation: Crypto.randomUUID(),
    membershipId,
    startsOn: today,
    endsOn: addDays(today, 1),
    reason: '',
  });
  const [sent, setSent] = useState(false);
  const terms = account.memberships.filter((m) => !m.cancelled_on);
  const term =
    terms.find((m) => m.id === draft.value.membershipId) ??
    terms.find((m) => m.starts_on <= today && today < m.ends_on) ??
    terms[0];
  if (!term || account.member.archived) return null;

  const manager = can('membership.approve');
  const { startsOn, endsOn, reason } = draft.value;
  const room = pauseRoom(term, account.freezes);
  const problem = pauseProblem({ startsOn, endsOn, term, left: room.left, today, manager });
  const set = (patch: Partial<typeof draft.value>) => {
    setSent(false);
    draft.resume();
    draft.setValue((d) => ({ ...d, ...patch }));
  };

  async function request() {
    const { id, operation } = draft.value;
    const payload = {
      freezeId: id,
      membershipId: term!.id,
      startsOn,
      endsOn,
      reason: reason.trim(),
    };
    // After a first try that was saved unanswered, another send is another request, so it gets ids of its own.
    const newIds = () =>
      draft.setValue((d) => ({ ...d, id: Crypto.randomUUID(), operation: Crypto.randomUUID() }));
    if (!(await pauses.send('request', payload, operation, newIds))) return;
    await draft.clear();
    draft.setValue((d) => ({
      ...d,
      id: Crypto.randomUUID(),
      operation: Crypto.randomUUID(),
      reason: '',
    }));
    setSent(true);
  }

  return (
    <View style={{ gap: theme.spacing.md }}>
      <AppText variant="titleLarge" accessibilityRole="header">
        {t('deskAskPauseTitle')}
      </AppText>
      {terms.length > 1 && (
        <View style={{ gap: theme.spacing.sm }}>
          <AppText variant="label">{t('deskPauseWhich')}</AppText>
          {terms.map((m) => (
            <Choice
              key={m.id}
              label={tf('deskDates', {
                start: formatDate(m.starts_on),
                end: formatDate(addDays(m.ends_on, -1)),
              })}
              selected={m.id === term.id}
              onPress={() => set({ membershipId: m.id })}
            />
          ))}
        </View>
      )}
      <AppText tone="muted">
        {tf('deskPauseRoom', { left: formatNumber(room.left), total: formatNumber(room.total) })}
      </AppText>
      <DayField
        label={t('freezeStart')}
        value={startsOn}
        onChange={(day) => set(moveStart(draft.value, day))}
        today={today}
        min={manager || term.starts_on > today ? term.starts_on : today}
        max={addDays(term.ends_on, -1)}
      />
      <DayField
        label={t('returnOn')}
        value={endsOn}
        onChange={(day) => set({ endsOn: day })}
        today={today}
        min={addDays(startsOn, 1)}
        max={addDays(startsOn, Math.max(1, room.left))}
      />
      {problem === null ? (
        <AppText>
          {tf('deskPauseLength', { count: formatNumber(daysBetween(startsOn, endsOn)) })}
        </AppText>
      ) : (
        <Banner kind="warning" message={t(problem)} />
      )}
      <Field
        label={t('freezeReason')}
        multiline
        value={reason}
        onChangeText={(text) => set({ reason: text })}
      />
      {sent && <Banner kind="success" message={t('freezeRequested')} />}
      <AppButton
        label={t('requestFreeze')}
        loading={pauses.busy}
        disabled={problem !== null || reason.trim() === ''}
        onPress={() => void request()}
      />
      <AppText variant="caption" tone="muted">
        {t('freezeOnline')}
      </AppText>
    </View>
  );
}
