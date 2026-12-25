import { useState } from 'react';
import { View } from 'react-native';
import { CHALLENGE_RULES, CHALLENGE_TITLES, localDateAt } from '@fitlog/domain';
import { challengeCommand, type Challenge } from '@/data/gym-challenges-api';
import { t, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, ButtonGroup, Card, Chip, Field } from '@/ui';
import { DayField } from '../member/DayField';
import { SavedBefore } from '../screens/SavedBefore';
import { addDays, daysBetween, isDate, TITLE_KEYS } from './challenge-view';
import { ErrorLine } from './ErrorLine';
import { useCommand } from './use-command';

interface Draft {
  readonly title: Challenge['title'];
  readonly custom: boolean;
  readonly first: string;
  readonly last: string;
  readonly target: string;
}

/** What to send, or why it cannot be sent. The last day a person chooses becomes the server's end-exclusive date. */
export function challengePayload(
  draft: Draft,
  challengeId: string,
  today: string,
): { readonly payload: Record<string, unknown> } | { readonly refusal: CopyKey } {
  let days: number;
  if (draft.custom) {
    if (!isDate(draft.first) || !isDate(draft.last)) return { refusal: 'chlErrDates' };
    days = daysBetween(draft.first, draft.last) + 1;
    if (days < 1 || days > CHALLENGE_RULES.maxDays || draft.last < today) {
      return { refusal: 'chlErrDates' };
    }
  } else {
    const month = today.slice(0, 7);
    days = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate();
  }
  const target = /^\d{1,3}$/.test(draft.target.trim()) ? Number(draft.target) : 0;
  if (target < 1 || target > days) return { refusal: 'chlErrTarget' };
  return {
    payload: {
      challengeId,
      title: draft.title,
      ...(draft.custom ? { startsOn: draft.first, endsOn: addDays(draft.last, 1) } : {}),
      target,
    },
  };
}

const DEFAULT_DAYS = 30;

/** Keeps the last day where the gym's rules allow it when the first day moves. */
function lastWithin(first: string, last: string): string {
  const latest = addDays(first, CHALLENGE_RULES.maxDays - 1);
  if (last < first) return first;
  return last > latest ? latest : last;
}

/** A new challenge: a title from the fixed list (never typed text), this month or chosen days, and a target. */
export function NewChallengeForm({
  gymId,
  timezone,
  challengeId,
  onCreated,
  onSavedBefore,
}: {
  readonly gymId: string;
  readonly timezone: string;
  /** Kept by the screen, so that a form opened anew after a lost answer asks for the same challenge and not a second one. */
  readonly challengeId: string;
  readonly onCreated: () => void;
  /** An earlier try turns out to have been saved: the list is behind. */
  readonly onSavedBefore: () => void;
}) {
  const { theme } = useTheme();
  const [savedBefore, setSavedBefore] = useState(false);
  // The one refusal of a new challenge that means the list is behind is that this challenge is there already.
  const command = useCommand(() => {
    setSavedBefore(true);
    onSavedBefore();
  });
  const [refusal, setRefusal] = useState<CopyKey | null>(null);
  const today = localDateAt(new Date(), timezone);
  const [draft, setDraft] = useState<Draft>(() => ({
    title: 'monthly',
    custom: false,
    first: today,
    last: addDays(today, DEFAULT_DAYS - 1),
    target: String(CHALLENGE_RULES.defaultTarget),
  }));
  const change = (next: Partial<Draft>) => {
    setRefusal(null);
    command.clear();
    setDraft((now) => ({ ...now, ...next }));
  };

  async function create() {
    const built = challengePayload(draft, challengeId, localDateAt(new Date(), timezone));
    if ('refusal' in built) {
      setRefusal(built.refusal);
      return;
    }
    const done = await command.run(JSON.stringify(built.payload), (id) =>
      challengeCommand({ id, gymId, kind: 'challenge.create', payload: built.payload }),
    );
    if (done) onCreated();
  }

  if (savedBefore) return <SavedBefore label={t('chlSavedSee')} onOpen={onCreated} />;
  return (
    <Card>
      <AppText variant="label">{t('chlNameLabel')}</AppText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.xs }}>
        {CHALLENGE_TITLES.map((title) => (
          <Chip
            key={title}
            label={t(TITLE_KEYS[title])}
            selected={draft.title === title}
            onPress={() => change({ title })}
          />
        ))}
      </View>
      <ButtonGroup
        label={t('chlDatesLabel')}
        selection="single"
        items={[
          {
            key: 'month',
            label: t('chlDatesMonth'),
            selected: !draft.custom,
            onPress: () => change({ custom: false }),
          },
          {
            key: 'custom',
            label: t('chlDatesCustom'),
            selected: draft.custom,
            onPress: () => change({ custom: true }),
          },
        ]}
      />
      {draft.custom && (
        <>
          <DayField
            label={t('chlFirstDay')}
            value={draft.first}
            onChange={(first) => change({ first, last: lastWithin(first, draft.last) })}
            today={today}
            min={addDays(today, 1 - CHALLENGE_RULES.maxDays)}
          />
          <DayField
            label={t('chlLastDay')}
            value={draft.last}
            onChange={(last) => change({ last })}
            today={today}
            min={draft.first > today ? draft.first : today}
            max={addDays(draft.first, CHALLENGE_RULES.maxDays - 1)}
          />
        </>
      )}
      <Field
        label={t('chlTargetLabel')}
        value={draft.target}
        onChangeText={(target) => change({ target })}
        keyboardType="number-pad"
        maxLength={3}
      />
      <ErrorLine copyKey={refusal ?? command.error} />
      <AppButton label={t('chlCreate')} loading={command.busy} onPress={() => void create()} />
    </Card>
  );
}
