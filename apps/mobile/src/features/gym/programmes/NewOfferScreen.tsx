import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import type { templateListSchema } from '@fitlog/domain';
import type { z } from 'zod';
import { listTemplates } from '@/data/gym-offers-api';
import { t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, ListRow, StatePanel } from '@/ui';
import { useGym } from '../GymProvider';
import { LoadGate, useLoad } from '../screens/use-load';
import { MemberChooser } from './MemberChooser';
import { OfferReview } from './OfferReview';
import { ProgrammeScreen } from './ProgrammeScreen';

type Template = z.infer<typeof templateListSchema>[number];

/** O-24a, a new offer (frame 74:646): a template, a member, the version, what they will see, then send. */
export function NewOfferScreen() {
  return (
    <ProgrammeScreen title={t('gpOfferScreenTitle')}>
      <NewOffer />
    </ProgrammeScreen>
  );
}

function NewOffer() {
  const { gym } = useGym();
  const { state, reload } = useLoad(() => listTemplates(gym.id), [gym.id]);
  return (
    <LoadGate state={state} onRetry={reload}>
      {(templates) => <Steps templates={templates.filter((x) => !x.archived)} />}
    </LoadGate>
  );
}

function Steps({ templates }: { readonly templates: readonly Template[] }) {
  const { templateId } = useLocalSearchParams<{ templateId?: string }>();
  const { theme } = useTheme();
  const [chosen, setChosen] = useState<string | null>(templateId ?? null);
  const [member, setMember] = useState<{ readonly id: string; readonly name: string } | null>(null);
  const template = templates.find((x) => x.id === chosen);

  if (templates.length === 0) {
    return <StatePanel kind="empty" title={t('gpHubEmptyTitle')} body={t('gpHubEmptyBody')} />;
  }
  if (!template) {
    return (
      <View style={{ gap: theme.spacing.md }}>
        <AppText variant="titleMedium" accessibilityRole="header">
          {t('gpChooseTemplate')}
        </AppText>
        {templates.map((x) => (
          <ListRow
            key={x.id}
            title={tf('gpCardTitle', { name: x.name, version: x.version })}
            onPress={() => setChosen(x.id)}
          />
        ))}
      </View>
    );
  }
  return (
    <View style={{ gap: theme.spacing.md }}>
      <AppText variant="titleLarge">{tf('gpOfferHeading', { name: template.name })}</AppText>
      {member ? (
        <OfferReview
          key={`${template.id}:${member.id}`}
          template={template}
          member={member}
          onChangeMember={() => setMember(null)}
        />
      ) : (
        <MemberChooser onChoose={setMember} />
      )}
    </View>
  );
}
