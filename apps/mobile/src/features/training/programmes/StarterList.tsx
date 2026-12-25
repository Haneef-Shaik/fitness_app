import { View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { useMember } from '@/data/MemberProvider';
import { formatCount, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Card, ListRow } from '@/ui';
import { ActionFailure, useAction } from '../parts/use-action';
import { availableStarters, starterProgramme, type Starter } from './starters';

/**
 * The starter programmes a member can add (PRD 6.1). One already added, by name and not archived, is marked and opened,
 * so a second tap makes no second copy. Nothing is shown while the library lacks their exercises.
 */
export function StarterList({
  onChosen,
  suggested,
}: {
  /** Called once the programme is saved; the button stays busy until it settles. */
  onChosen: (programmeId: string) => void | Promise<void>;
  /** The one that fits the member (suggest-starter.ts), shown first with its own button, and the days a week it was fitted to. */
  suggested?: { slug: string; trainingDays: number };
}) {
  const { data, profile, store } = useMember();
  const { theme } = useTheme();
  const { run, busy, failure } = useAction();
  const offered = availableStarters(data.exercises);
  if (offered.length === 0) return null;

  const mine = (starter: Starter) =>
    data.programmes.find((p) => !p.archived && p.name === starter.name);
  const choose = (starter: Starter) => {
    const added = mine(starter);
    if (added) return void onChosen(added.id);
    // Made once, so a Try again after a failed save writes the same copy. `run` ignores a second press while one saves.
    const copy = starterProgramme(starter, data.exercises, {
      uuid: () => Crypto.randomUUID(),
      now: new Date().toISOString(),
      unit: profile.weightUnit,
      // A member with no programme in use gets this one as their current one.
      current: !data.programmes.some((p) => !p.archived),
    });
    void run(async () => {
      await store.saveProgramme(copy);
      void store.sync();
      await onChosen(copy.id);
    });
  };

  const meta = (starter: Starter) =>
    tf('trainStarterMeta', {
      level: t(
        starter.level === 'introductory' ? 'trainStarterBeginner' : 'trainStarterIntermediate',
      ),
      count: formatCount('dayCount', starter.days.length),
    });
  const first = suggested && offered.find((starter) => starter.slug === suggested.slug);
  const others = offered.filter((starter) => starter !== first);

  return (
    <View style={{ gap: theme.spacing.sm }}>
      {suggested && first && (
        <Card style={{ marginBottom: theme.spacing.md }}>
          <AppText variant="label" tone="accent">
            {t('authPlanSuggested')}
          </AppText>
          <AppText variant="titleLarge" accessibilityRole="header">
            {first.name}
          </AppText>
          <AppText tone="muted">{meta(first)}</AppText>
          <AppText>
            {tf('authPlanWhy', { days: formatCount('dayCount', suggested.trainingDays) })}
          </AppText>
          <AppButton label={t('authPlanUse')} loading={busy} onPress={() => choose(first)} />
        </Card>
      )}
      {others.length > 0 && (
        <AppText variant="titleMedium" accessibilityRole="header">
          {t(first ? 'authPlanOthers' : 'trainStartersTitle')}
        </AppText>
      )}
      <AppText variant="caption" tone="muted">
        {t('trainStartersNote')}
      </AppText>
      {others.map((starter) => (
        <ListRow
          key={starter.slug}
          title={starter.name}
          supporting={meta(starter)}
          trailingText={t(mine(starter) ? 'trainStarterAdded' : 'trainStarterAdd')}
          onPress={() => choose(starter)}
        />
      ))}
      <ActionFailure failure={failure} />
    </View>
  );
}
