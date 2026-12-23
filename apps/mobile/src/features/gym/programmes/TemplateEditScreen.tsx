import { useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { templateResultSchema } from '@fitlog/domain';
import { getTemplate } from '@/data/gym-offers-api';
import { t } from '@/lib/i18n';
import { useGym } from '../GymProvider';
import { LoadGate, useLoad } from '../screens/use-load';
import { ProgrammeScreen } from './ProgrammeScreen';
import { TemplateForm } from './TemplateForm';
import { draftFromDetail, emptyDraft, type TemplateDraft } from './template-draft';

/** O-23a, the template editor (frames 74:611, 88:1052, 88:1179): every save of a changed template is a new version. */
export function TemplateEditScreen() {
  const { templateId } = useLocalSearchParams<{ templateId?: string }>();
  return (
    <ProgrammeScreen title={t(templateId ? 'gpHubTitle' : 'gpNewTitle')}>
      <Editor templateId={templateId ?? null} />
    </ProgrammeScreen>
  );
}

function Editor({ templateId }: { readonly templateId: string | null }) {
  const { gym } = useGym();
  const [blank] = useState<TemplateDraft>(() => emptyDraft(() => Crypto.randomUUID()));
  // Grows each time the person asks for the latest version after a conflict, so the form restarts from what was read.
  const [attempt, setAttempt] = useState(0);
  const id = templateId ?? blank.plan.id;
  // A new template that the server already holds (a lost answer, or a later conflict) is read like any other, by its own id.
  const { state, reload } = useLoad(
    async () =>
      templateId || attempt > 0 ? draftFromDetail(await getTemplate(gym.id, id)) : blank,
    [gym.id, id, attempt],
  );
  return (
    <LoadGate state={state} onRetry={reload}>
      {(initial) => (
        <TemplateForm
          key={attempt}
          initial={initial}
          gymId={gym.id}
          onSaved={(data) => templateResultSchema.parse(data)}
          onReadLatest={() => setAttempt((n) => n + 1)}
        />
      )}
    </LoadGate>
  );
}
