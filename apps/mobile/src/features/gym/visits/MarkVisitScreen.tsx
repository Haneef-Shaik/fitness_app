import { useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { useMember } from '@/data/MemberProvider';
import { commandErrorKey } from '../screens/command-error';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Banner, Field, Header, ListRow, Screen } from '@/ui';
import { useGym } from '../GymProvider';
import { RosterCard } from '../roster/RosterCard';
import { RosterStaleError } from '../roster/roster-store';
import { useRoster } from '../roster/use-roster';
import { markVisit } from './mark-visit';

const SHOWN = 50;

/**
 * Marks a visit from the member list kept on this phone (PRD 15.1, 20.1.1). Online or off the list must be at most 24 hours old:
 * past that its names stay readable and nothing can be marked from it. A mark is saved on the phone first, with the time of the
 * mark, and goes to the gym when there is a connection; the server checks the staff role again then.
 */
export function MarkVisitScreen() {
  const { gym, role } = useGym();
  const { store, profile } = useMember();
  const { theme } = useTheme();
  const staffRole = role === 'member' ? 'front_desk' : role;
  const roster = useRoster(gym.id, staffRole);
  const [search, setSearch] = useState('');
  const [saved, setSaved] = useState<string | null>(null);
  const [problem, setProblem] = useState<
    ReturnType<typeof commandErrorKey> | 'ownRosterStopped' | null
  >(null);
  const sending = useRef(false);
  const fresh = roster.freshness === 'fresh';
  const members = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (roster.roster?.rows ?? [])
      .filter((member) => !member.archived)
      .filter(
        (member) =>
          needle === '' ||
          member.name.toLowerCase().includes(needle) ||
          String(member.number) === needle,
      )
      .slice(0, SHOWN);
  }, [roster.roster, search]);

  async function mark(memberId: string, name: string) {
    if (!fresh || sending.current) return;
    sending.current = true;
    setProblem(null);
    try {
      await markVisit(store, {
        gymId: gym.id,
        memberId,
        authority: { source: 'roster', userId: profile.id },
      });
      setSaved(name);
    } catch (error) {
      setProblem(error instanceof RosterStaleError ? 'ownRosterStopped' : commandErrorKey(error));
    } finally {
      sending.current = false;
    }
  }

  return (
    <Screen>
      <Header title={t('visitMarkTitle')} back />
      {!roster.present && <AppText tone="muted">{t('visitMarkNoRoster')}</AppText>}
      {roster.freshness === 'stale' && <Banner kind="warning" message={t('visitMarkStale')} />}
      {saved !== null && <Banner kind="success" title={saved} message={t('visitMarkSaved')} />}
      {problem !== null && <Banner kind="error" message={t(problem)} />}
      {roster.present && (
        <View style={{ gap: theme.spacing.sm }}>
          <Field
            label={t('visitMarkSearch')}
            value={search}
            onChangeText={setSearch}
            autoCapitalize="none"
            autoCorrect={false}
          />
          {members.length === 0 && <AppText tone="muted">{t('visitMarkNone')}</AppText>}
          {members.map((member) => (
            <ListRow
              key={member.id}
              title={`${member.name} · #${member.number}`}
              {...(fresh
                ? {
                    supporting: t('visitMarkAction'),
                    onPress: () => void mark(member.id, member.name),
                  }
                : {})}
            />
          ))}
        </View>
      )}
      <RosterCard roster={roster} />
    </Screen>
  );
}
