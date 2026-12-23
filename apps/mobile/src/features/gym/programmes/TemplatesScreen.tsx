import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import type { templateListSchema } from '@fitlog/domain';
import type { z } from 'zod';
import { listTemplates } from '@/data/gym-offers-api';
import { t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Card, StatePanel } from '@/ui';
import { useGym } from '../GymProvider';
import { LoadGate, useLoad } from '../screens/use-load';
import { ArchiveSheet } from './ArchiveSheet';
import { ProgrammeScreen } from './ProgrammeScreen';
import { useOfferCommand } from './use-offer-command';
import { useReloadOnFocus } from './use-reload-on-focus';

type Template = z.infer<typeof templateListSchema>[number];

/** O-23, programme templates (frame 73:690): each template with its latest version, and create, edit, offer, reorder and archive. */
export function TemplatesScreen() {
  return (
    <ProgrammeScreen title={t('gpHubTitle')}>
      <Templates />
    </ProgrammeScreen>
  );
}

function Templates() {
  const { gym } = useGym();
  const { state, reload } = useLoad(() => listTemplates(gym.id), [gym.id]);
  useReloadOnFocus(reload);
  return (
    <LoadGate state={state} onRetry={reload}>
      {(templates) => <TemplateList templates={templates} reload={reload} />}
    </LoadGate>
  );
}

function TemplateList({
  templates,
  reload,
}: {
  readonly templates: readonly Template[];
  readonly reload: () => void;
}) {
  const { gym } = useGym();
  const router = useRouter();
  const { theme } = useTheme();
  const command = useOfferCommand(gym.id);
  const [archiving, setArchiving] = useState<Template | null>(null);
  const ordered = [...templates].sort((a, b) => a.position - b.position);
  const active = ordered.filter((x) => !x.archived);
  const archived = ordered.filter((x) => x.archived);
  const params = { gymId: gym.id };

  async function run(request: Parameters<typeof command.send>[0]) {
    const result = await command.send(request);
    if (result.ok || result.key !== 'ownErrOffline') reload();
  }

  return (
    <View style={{ gap: theme.spacing.md }}>
      {command.problem && <Banner kind="error" message={t(command.problem)} />}
      {templates.length === 0 && (
        <StatePanel kind="empty" title={t('gpHubEmptyTitle')} body={t('gpHubEmptyBody')} />
      )}
      {active.map((template, index) => (
        <Card key={template.id} radius="hero">
          <AppText variant="titleLarge" accessibilityRole="header">
            {tf('gpCardTitle', { name: template.name, version: template.version })}
          </AppText>
          <AppText tone="muted">
            {tf('gpCounts', { days: template.dayCount, exercises: template.exerciseCount })}
          </AppText>
          <AppButton
            label={tf('gpEditNamed', { name: template.name })}
            variant="secondary"
            onPress={() =>
              router.push({
                pathname: '/gym/[gymId]/programme-template',
                params: { ...params, templateId: template.id },
              })
            }
          />
          <AppButton
            label={tf('gpOfferNamed', { name: template.name })}
            variant="secondary"
            onPress={() =>
              router.push({
                pathname: '/gym/[gymId]/programme-offer',
                params: { ...params, templateId: template.id },
              })
            }
          />
          {active.length > 1 && (
            <>
              <AppButton
                label={tf('gpMoveUpNamed', { name: template.name })}
                variant="secondary"
                disabled={index === 0 || command.busy}
                onPress={() => {
                  void run({
                    kind: 'template.move',
                    // The server counts archived templates in a position, so aim at the shown neighbour's, not one place along.
                    payload: { templateId: template.id, position: active[index - 1]!.position },
                  });
                }}
              />
              <AppButton
                label={tf('gpMoveDownNamed', { name: template.name })}
                variant="secondary"
                disabled={index === active.length - 1 || command.busy}
                onPress={() => {
                  void run({
                    kind: 'template.move',
                    payload: { templateId: template.id, position: active[index + 1]!.position },
                  });
                }}
              />
            </>
          )}
          <AppButton
            label={tf('gpArchiveNamed', { name: template.name })}
            variant="secondary"
            onPress={() => setArchiving(template)}
          />
        </Card>
      ))}
      {archived.map((template) => (
        <Card key={template.id}>
          <AppText variant="titleMedium">
            {tf('gpCardTitle', { name: template.name, version: template.version })}
          </AppText>
          <AppText tone="muted">{t('gpArchived')}</AppText>
          <AppButton
            label={tf('gpRestoreNamed', { name: template.name })}
            variant="secondary"
            disabled={command.busy}
            onPress={() => {
              void run({ kind: 'template.restore', payload: { templateId: template.id } });
            }}
          />
        </Card>
      ))}
      <Card>
        <AppText variant="titleMedium">{t('gpHistoryTitle')}</AppText>
        <AppText tone="muted">{t('gpHistoryBody')}</AppText>
      </Card>
      <AppButton
        label={t('gpCreate')}
        large
        onPress={() => router.push({ pathname: '/gym/[gymId]/programme-template', params })}
      />
      <AppButton
        label={t('gpSeeOffers')}
        variant="secondary"
        onPress={() => router.push({ pathname: '/gym/[gymId]/programme-offers', params })}
      />
      {archiving && (
        <ArchiveSheet
          name={archiving.name}
          busy={command.busy}
          onDismiss={() => setArchiving(null)}
          onConfirm={() => {
            const id = archiving.id;
            setArchiving(null);
            void run({ kind: 'template.archive', payload: { templateId: id } });
          }}
        />
      )}
    </View>
  );
}
