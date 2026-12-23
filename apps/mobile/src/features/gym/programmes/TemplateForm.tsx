import { useState } from 'react';
import { View } from 'react-native';
import * as Crypto from 'expo-crypto';
import type { Programme, templateResultSchema } from '@fitlog/domain';
import type { z } from 'zod';
import { formatCount, t, tf, type CopyKey } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Banner, Card, Field, ListRow, Sheet } from '@/ui';
import { useLeaveGuard } from '@/features/training/history/use-leave-guard';
import { ArchiveSheet } from './ArchiveSheet';
import { DayEditor } from '@/features/training/programmes/DayEditor';
import { PrescriptionSheet } from '@/features/training/programmes/PrescriptionSheet';
import {
  addDay,
  addExercise,
  moveDay,
  removeDay,
  updatePrescription,
} from '@/features/training/programmes/programme-model';
import { ExercisePickerSheet } from './ExercisePickerSheet';
import { draftProblem, savePayload, type TemplateDraft } from './template-draft';
import { useOfferCommand } from './use-offer-command';

type Saved = z.infer<typeof templateResultSchema>;

/** Everything a save would send except the version it starts from. */
const contentOf = (draft: TemplateDraft) =>
  JSON.stringify(savePayload({ ...draft, baseVersion: 0 }));

/** The form of one template version being edited; a successful save moves it on to the version the server made. */
export function TemplateForm({
  initial,
  gymId,
  onSaved,
  onReadLatest,
}: {
  readonly initial: TemplateDraft;
  readonly gymId: string;
  readonly onSaved: (data: unknown) => Saved;
  readonly onReadLatest: () => void;
}) {
  const { theme } = useTheme();
  const command = useOfferCommand(gymId);
  const [draft, setDraft] = useState(initial);
  const [dayId, setDayId] = useState<string | null>(null);
  const [rx, setRx] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [problem, setProblem] = useState<CopyKey | null>(null);
  const [saved, setSaved] = useState<number | null>(null);
  // What the server last held for this form; anything else typed since is unsaved.
  const [clean, setClean] = useState(() => contentOf(initial));
  const [archived, setArchived] = useState(initial.plan.archived);
  const [confirmingArchive, setConfirmingArchive] = useState(false);
  const { plan, baseVersion } = draft;
  const dirty = contentOf(draft) !== clean;
  const change = (next: Programme) => setDraft({ ...draft, plan: next });
  // Back from a day only closes the day; back with unsaved edits asks first.
  const guard = useLeaveGuard(!archived && (dayId !== null || dirty));
  if (guard.pending && dayId !== null) {
    guard.stay();
    setDayId(null);
  }
  const day = plan.days.find((d) => d.id === dayId) ?? null;
  const sheetRx = day?.exercises.find((e) => e.id === rx) ?? null;

  async function save() {
    const found = draftProblem(draft);
    setProblem(found);
    setSaved(null);
    if (found) return;
    const sent = draft;
    const result = await command.send({ kind: 'template.save', payload: savePayload(sent) });
    if (!result.ok) return;
    const { version } = onSaved(result.data);
    // The fields stay live while the save goes: only the version moves, and what was typed meanwhile stays unsaved.
    setDraft((current) => ({ ...current, baseVersion: version }));
    setClean(contentOf(sent));
    setSaved(version);
  }

  async function archive() {
    setConfirmingArchive(false);
    const result = await command.send({
      kind: 'template.archive',
      payload: { templateId: plan.id },
    });
    if (result.ok) setArchived(true);
  }

  async function restore() {
    const result = await command.send({
      kind: 'template.restore',
      payload: { templateId: plan.id },
    });
    if (result.ok) setArchived(false);
  }

  if (archived) {
    return (
      <View style={{ gap: theme.spacing.md }}>
        <AppText variant="titleLarge">{plan.name}</AppText>
        <Banner kind="info" message={t('gpArchivedNote')} />
        {command.problem && <Banner kind="error" message={t(command.problem)} />}
        <AppButton
          label={tf('gpRestoreNamed', { name: plan.name })}
          loading={command.busy}
          onPress={() => {
            void restore();
          }}
        />
      </View>
    );
  }

  if (day) {
    return (
      <View style={{ gap: theme.spacing.md }}>
        <DayEditor
          programme={plan}
          day={day}
          onChange={change}
          onAddExercise={() => setPicking(true)}
          onEditPrescription={setRx}
        />
        <PrescriptionSheet
          prescription={sheetRx}
          unit={null}
          onDismiss={() => setRx(null)}
          onSave={(next) => {
            change(updatePrescription(plan, day.id, next.id, next));
            setRx(null);
          }}
        />
        {picking && (
          <ExercisePickerSheet
            onDismiss={() => setPicking(false)}
            onPick={(exercise) => {
              change(addExercise(plan, day.id, Crypto.randomUUID(), exercise));
              setPicking(false);
            }}
          />
        )}
        <AppButton label={t('trainEditDone')} onPress={() => setDayId(null)} />
        {plan.days.length > 1 && (
          <AppButton
            label={t('trainEditRemoveDay')}
            variant="secondary"
            onPress={() => {
              change(removeDay(plan, day.id));
              setDayId(null);
            }}
          />
        )}
      </View>
    );
  }

  return (
    <View style={{ gap: theme.spacing.md }}>
      {baseVersion > 0 && (
        <AppText tone="muted">
          {tf('gpEditingVersion', { version: baseVersion, next: baseVersion + 1 })}
        </AppText>
      )}
      <Field
        label={t('programmeName')}
        value={plan.name}
        maxLength={100}
        onChangeText={(name) => change({ ...plan, name })}
      />
      <Field
        label={t('description')}
        value={plan.description}
        multiline
        maxLength={2000}
        onChangeText={(description) => change({ ...plan, description })}
      />
      <Field
        label={t('gpStaffNote')}
        value={draft.staffNote}
        multiline
        maxLength={500}
        onChangeText={(staffNote) => setDraft({ ...draft, staffNote })}
      />
      <AppText variant="titleMedium" accessibilityRole="header">
        {t('gpDays')}
      </AppText>
      {plan.days.map((d, i) => (
        <Card key={d.id}>
          <ListRow
            title={d.name || t('trainEditUntitledDay')}
            supporting={formatCount('exerciseCount', d.exercises.length)}
            onPress={() => setDayId(d.id)}
          />
          {plan.days.length > 1 && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
              <AppButton
                label={t('moveUp')}
                variant="secondary"
                disabled={i === 0}
                onPress={() => change(moveDay(plan, d.id, -1))}
              />
              <AppButton
                label={t('moveDown')}
                variant="secondary"
                disabled={i === plan.days.length - 1}
                onPress={() => change(moveDay(plan, d.id, 1))}
              />
            </View>
          )}
        </Card>
      ))}
      {plan.days.length < 14 && (
        <AppButton
          label={t('addDay')}
          variant="secondary"
          icon="add"
          onPress={() => {
            const next = Crypto.randomUUID();
            change(addDay(plan, next));
            setDayId(next);
          }}
        />
      )}
      {baseVersion > 0 && (
        <AppText variant="caption" tone="muted">
          {t('gpKeepVersion')}
        </AppText>
      )}
      {problem && <Banner kind="error" message={t(problem)} />}
      {command.problem && (
        <Banner
          kind="error"
          message={t(command.problem)}
          {...(command.problem === 'gpHint_version_changed' ||
          command.problem === 'gpHint_template_exists'
            ? { actionLabel: t('gpReloadLatest'), onAction: onReadLatest }
            : {})}
        />
      )}
      {saved !== null && !dirty && (
        <Banner kind="success" message={tf('gpSaved', { version: saved })} />
      )}
      <AppButton
        label={baseVersion > 0 ? tf('gpSaveVersion', { version: baseVersion + 1 }) : t('gpSaveNew')}
        loading={command.busy}
        onPress={() => {
          void save();
        }}
      />
      {baseVersion > 0 && (
        <AppButton
          label={t('gpArchiveConfirm')}
          variant="secondary"
          onPress={() => setConfirmingArchive(true)}
        />
      )}
      {guard.pending && dayId === null && (
        <Sheet
          visible
          title={t('gpDiscardTitle')}
          closeLabel={t('gpKeepEditing')}
          onDismiss={guard.stay}
        >
          <AppText>{t('gpDiscardBody')}</AppText>
          <AppButton label={t('gpDiscard')} onPress={guard.leave} />
        </Sheet>
      )}
      {confirmingArchive && (
        <ArchiveSheet
          name={plan.name}
          busy={command.busy}
          onDismiss={() => setConfirmingArchive(false)}
          onConfirm={() => {
            void archive();
          }}
        />
      )}
    </View>
  );
}
