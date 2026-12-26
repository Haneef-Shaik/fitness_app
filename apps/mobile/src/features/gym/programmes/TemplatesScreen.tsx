import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import type { templateListSchema } from '@fitlog/domain';
import type { z } from 'zod';
import { listTemplates } from '@/data/gym-offers-api';
import { t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Card, ListRow, Sheet, StatePanel } from '@/ui';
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
  const [openId, setOpenId] = useState<string | null>(null);
  const [archiving, setArchiving] = useState<Template | null>(null);
  const ordered = [...templates].sort((a, b) => a.position - b.position);
  const active = ordered.filter((x) => !x.archived);
  const archived = ordered.filter((x) => x.archived);
  const opened = active.find((x) => x.id === openId) ?? null;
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
      {active.map((template) => (
        <ListRow
          key={template.id}
          title={tf('gpCardTitle', { name: template.name, version: template.version })}
          supporting={tf('gpCounts', {
            days: template.dayCount,
            exercises: template.exerciseCount,
          })}
          onPress={() => setOpenId(template.id)}
        />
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
      {templates.length > 0 && (
        <Card>
          <AppText variant="titleMedium">{t('gpHistoryTitle')}</AppText>
          <AppText tone="muted">{t('gpHistoryBody')}</AppText>
        </Card>
      )}
      <AppButton
        label={t('gpCreate')}
        onPress={() => router.push({ pathname: '/gym/[gymId]/programme-template', params })}
      />
      <AppButton
        label={t('gpSeeOffers')}
        variant="secondary"
        onPress={() => router.push({ pathname: '/gym/[gymId]/programme-offers', params })}
      />
      {opened && (
        <TemplateActions
          template={opened}
          index={active.indexOf(opened)}
          active={active}
          busy={command.busy}
          onDismiss={() => setOpenId(null)}
          onEdit={() => {
            setOpenId(null);
            router.push({
              pathname: '/gym/[gymId]/programme-template',
              params: { ...params, templateId: opened.id },
            });
          }}
          onOffer={() => {
            setOpenId(null);
            router.push({
              pathname: '/gym/[gymId]/programme-offer',
              params: { ...params, templateId: opened.id },
            });
          }}
          onMove={(position) => {
            setOpenId(null);
            void run({ kind: 'template.move', payload: { templateId: opened.id, position } });
          }}
          onArchive={() => {
            setOpenId(null);
            setArchiving(opened);
          }}
        />
      )}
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

/** What one template offers, under its name. The sheet closes before anything it starts. */
function TemplateActions({
  template,
  index,
  active,
  busy,
  onDismiss,
  onEdit,
  onOffer,
  onMove,
  onArchive,
}: {
  readonly template: Template;
  readonly index: number;
  readonly active: readonly Template[];
  readonly busy: boolean;
  readonly onDismiss: () => void;
  readonly onEdit: () => void;
  readonly onOffer: () => void;
  /** The server counts archived templates in a position, so this is the shown neighbour's, not one place along. */
  readonly onMove: (position: number) => void;
  readonly onArchive: () => void;
}) {
  const { name } = template;
  return (
    <Sheet visible title={name} closeLabel={t('gpCancel')} onDismiss={onDismiss}>
      <AppButton label={tf('gpEditNamed', { name })} onPress={onEdit} />
      <AppButton label={tf('gpOfferNamed', { name })} variant="secondary" onPress={onOffer} />
      {active.length > 1 && (
        <>
          <AppButton
            label={tf('gpMoveUpNamed', { name })}
            variant="secondary"
            disabled={index === 0 || busy}
            onPress={() => onMove(active[index - 1]!.position)}
          />
          <AppButton
            label={tf('gpMoveDownNamed', { name })}
            variant="secondary"
            disabled={index === active.length - 1 || busy}
            onPress={() => onMove(active[index + 1]!.position)}
          />
        </>
      )}
      <AppButton label={tf('gpArchiveNamed', { name })} variant="secondary" onPress={onArchive} />
    </Sheet>
  );
}
