import { useState } from 'react';
import { View } from 'react-native';
import { listMembers } from '@/data/gym-api';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Field, ListRow } from '@/ui';
import { useGym } from '../GymProvider';
import { LoadGate, useLoad } from '../screens/use-load';

/** The register, by name, phone or number. Whether the member can be offered is asked of the server once they are chosen. */
export function MemberChooser({
  onChoose,
}: {
  readonly onChoose: (member: { readonly id: string; readonly name: string }) => void;
}) {
  const { gym } = useGym();
  const { theme } = useTheme();
  const [search, setSearch] = useState('');
  const { state, reload } = useLoad(() => listMembers(gym.id, search, 0), [gym.id, search]);
  return (
    <View style={{ gap: theme.spacing.md }}>
      <AppText variant="titleMedium" accessibilityRole="header">
        {t('gpChooseMember')}
      </AppText>
      <Field label={t('gpSearchMembers')} value={search} onChangeText={setSearch} />
      <LoadGate state={state} onRetry={reload}>
        {({ members }) => (
          <>
            {members.length === 0 && <AppText tone="muted">{t('gpNoMembers')}</AppText>}
            {members.map((m) => (
              <ListRow
                key={m.id}
                title={m.name}
                onPress={() => onChoose({ id: m.id, name: m.name })}
              />
            ))}
          </>
        )}
      </LoadGate>
    </View>
  );
}
