import { useState } from 'react';
import { View } from 'react-native';
import { localDateAt, type RelinkReason, type WorkoutSession } from '@fitlog/domain';
import { RelinkRefusedError } from '@/data/member-store-relink';
import { useMember } from '@/data/MemberProvider';
import { formatDate, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Card, Choice, Sheet, StatePanel } from '@/ui';
import { Ink } from '../parts/Ink';
import { ActionFailure, useAction } from '../parts/use-action';
import { dayChangeLines, dayNameOf, REJECTED_COPY, relinkChoices, weekLines } from './relink-model';

/**
 * AP-2.relink: move a finished workout to another planned day (PRD 6.3). Only days the workout may count toward are offered; choosing
 * one previews what it does to the days and to each week's adherence before anything is saved. Offline, the move is kept on the phone
 * and sent later (PRD 20), and the sheet says so. A day that was taken meanwhile comes back as a conflict on the workout's page.
 */
export function RelinkSheet({
  workout,
  visible,
  onDismiss,
}: {
  workout: WorkoutSession;
  visible: boolean;
  onDismiss: () => void;
}) {
  const { data, offline, profile, store } = useMember();
  const { theme } = useTheme();
  const { run, busy, failure } = useAction();
  const [picked, setPicked] = useState<string | null>(null);
  const [refused, setRefused] = useState<RelinkReason | null>(null);
  const today = localDateAt(new Date(), profile.timezone);
  const { choices, heldCount } = relinkChoices(data, workout, today);
  const choice = choices.find((c) => c.occurrence.id === picked) ?? null;
  const current = data.occurrences.find((o) => o.sessionId === workout.id) ?? null;
  const close = () => {
    setPicked(null);
    setRefused(null);
    onDismiss();
  };
  const confirm = () => {
    if (!choice) return;
    void run(async () => {
      try {
        await store.relinkWorkout(workout.id, choice.occurrence.id);
      } catch (error) {
        if (error instanceof RelinkRefusedError) {
          setRefused(error.reason);
          return;
        }
        throw error;
      }
      close();
      void store.sync();
    });
  };
  return (
    <Sheet visible={visible} title={t('relinkTitle')} closeLabel={t('close')} onDismiss={close}>
      <View style={{ gap: theme.spacing.lg }} testID="relink-sheet">
        <AppText tone="muted">{t('relinkIntro')}</AppText>
        <AppText variant="label">
          {current
            ? tf('relinkNowOn', {
                day: dayNameOf(data, current),
                date: formatDate(current.date, 'weekdayDayMonth'),
              })
            : t('relinkNowNone')}
        </AppText>
        {offline ? (
          <Banner
            kind="offline"
            title={t('relinkOfflineTitle')}
            message={t('relinkOfflineBody')}
            testID="relink-offline"
          />
        ) : (
          <AppText tone="muted" variant="caption">
            {t('relinkOnlineNote')}
          </AppText>
        )}
        {choices.length === 0 ? (
          <StatePanel kind="empty" title={t('relinkEmptyTitle')} body={t('relinkEmptyBody')} />
        ) : (
          <View style={{ gap: theme.spacing.sm }} accessibilityRole="radiogroup">
            <AppText variant="titleMedium" accessibilityRole="header">
              {t('relinkChoices')}
            </AppText>
            {choices.map((c) => {
              const status = t(
                c.occurrence.date < today || c.occurrence.status === 'missed'
                  ? 'relinkStatusMissed'
                  : 'relinkStatusPending',
              );
              return (
                <Choice
                  key={c.occurrence.id}
                  label={tf('relinkOptionLabel', {
                    day: c.dayName,
                    date: formatDate(c.occurrence.date, 'weekdayDayMonth'),
                    status,
                  })}
                  selected={c.occurrence.id === picked}
                  onPress={() => {
                    setPicked(c.occurrence.id);
                    setRefused(null);
                  }}
                />
              );
            })}
            {heldCount > 0 && (
              <AppText tone="muted" variant="caption">
                {t('relinkHeldNote')}
              </AppText>
            )}
          </View>
        )}
        {choice && (
          <Card tone="accent" testID="relink-preview">
            <Ink on="accent" variant="titleMedium" accessibilityRole="header">
              {t('relinkPreviewTitle')}
            </Ink>
            {dayChangeLines(data, workout, choice, today).map((line) => (
              <Ink key={line} on="accent">
                {line}
              </Ink>
            ))}
            {weekLines(choice.preview).map((line) => (
              <Ink key={line} on="accent" variant="label">
                {line}
              </Ink>
            ))}
          </Card>
        )}
        {refused && (
          <Banner kind="warning" message={t(REJECTED_COPY[refused])} testID="relink-refused" />
        )}
        <ActionFailure failure={failure} />
        <AppButton
          label={t('relinkConfirm')}
          disabled={!choice || busy}
          onPress={confirm}
          testID="relink-confirm"
        />
      </View>
    </Sheet>
  );
}
