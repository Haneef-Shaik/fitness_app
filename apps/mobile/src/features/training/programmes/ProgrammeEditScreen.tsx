import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Crypto from 'expo-crypto';
import {
  exerciseSchema,
  localDateAt,
  programmeSchema,
  type PlanDay,
  type Programme,
} from '@fitlog/domain';
import { useMember } from '@/data/MemberProvider';
import { useDraft } from '@/data/useDraft';
import { formatCount, t, tf } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppButton, AppText, Field, ListRow } from '@/ui';
import { NotAvailable, TrainFrame } from '../parts/TrainFrame';
import { IconButton } from '@/features/progress/IconButton';
import { ActionFailure, useAction } from '../parts/use-action';
import { currentPlan, planCalendar } from '../schedule/plan-schedule';
import { useAdoptPlan } from '../schedule/use-adopt-plan';
import { DayEditor } from './DayEditor';
import { PrescriptionSheet } from './PrescriptionSheet';
import {
  activeDays,
  addDay,
  addExercise,
  moveDay,
  removeDay,
  updatePrescription,
  weekdayText,
} from './programme-model';

const blank = (current: boolean): Programme => ({
  id: Crypto.randomUUID(),
  name: '',
  description: '',
  version: 1,
  days: [
    {
      id: Crypto.randomUUID(),
      name: tf('trainEditDayCount', { n: '1' }),
      notes: '',
      exercises: [],
      weekdays: [],
    },
  ],
  archived: false,
  current,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
});

const unnamed = (day: PlanDay) => day.name.trim() === '';

/**
 * C-04 programme editor, with C-05 plan day and C-07 prescription inside it. The whole programme is a draft on this
 * device until Save, so leaving and coming back (or picking an exercise on another screen) loses nothing (PRD 19.3).
 * A plan with no exercise saves as a draft; scheduling is what needs one.
 */
export function ProgrammeEditScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { data, store, drafts, profile } = useMember();
  const router = useRouter();
  const { theme } = useTheme();
  const { run, busy, failure } = useAction();
  const existing = data.programmes.find((p) => p.id === id);
  const draft = useDraft<Programme>(
    `programme:${id ?? 'new'}`,
    existing ?? blank(currentPlan(data.programmes) === null),
    (raw) => programmeSchema.parse(raw),
  );
  const adopt = useAdoptPlan();
  const programme = draft.value;
  const [dayId, setDayId] = useState<string | null>(null);
  const [rx, setRx] = useState<string | null>(null);
  const [selection, setSelection] = useState<{ day: string; key: string } | null>(null);
  const [problem, setProblem] = useState<'trainEditNameNeeded' | 'trainEditDayNameNeeded' | null>(
    null,
  );
  // An exercise chosen on the picker arrives as a draft under the key this screen handed it; it is added once.
  const picked = selection ? exerciseSchema.safeParse(drafts[selection.key]) : null;
  if (
    picked?.success &&
    selection &&
    !programme.days
      .find((d) => d.id === selection.day)
      ?.exercises.some((p) => p.id === selection.key)
  ) {
    draft.setValue(addExercise(programme, selection.day, selection.key, picked.data));
    setSelection(null);
  }
  if (id && !existing && !drafts[`programme:${id}`]) return <NotAvailable />;
  const day = programme.days.find((d) => d.id === dayId) ?? null;
  const shownDays = activeDays(programme);
  const save = () => {
    if (programme.name.trim() === '') return setProblem('trainEditNameNeeded');
    if (programme.days.some(unnamed)) return setProblem('trainEditDayNameNeeded');
    setProblem(null);
    void run(async () => {
      const parsed = programmeSchema.parse(programme);
      await store.saveProgramme(parsed);
      await draft.clear();
      // The plan in use goes on the calendar with its first save; one already there is brought up to date by the server.
      // Nothing here waits for it, so no edit can be typed into a form that is already saved.
      const today = localDateAt(new Date(), profile.timezone);
      if (parsed.current && planCalendar(parsed, data.occurrences, today) === 'unscheduled')
        void adopt(parsed.id);
      else void store.sync();
      router.replace({ pathname: '/programme/[id]', params: { id: parsed.id } });
    });
  };
  const sheetRx = day?.exercises.find((e) => e.id === rx) ?? null;
  return (
    <TrainFrame
      title={
        day
          ? day.name || t('trainEditUntitledDay')
          : t(existing ? 'trainEditTitle' : 'trainEditTitleNew')
      }
      {...(day ? { onBack: () => setDayId(null) } : {})}
    >
      {day ? (
        <>
          <DayEditor
            programme={programme}
            day={day}
            onChange={draft.setValue}
            onAddExercise={() => {
              const key = Crypto.randomUUID();
              setSelection({ day: day.id, key });
              router.push({ pathname: '/exercises', params: { selectionKey: key } });
            }}
            onEditPrescription={setRx}
          />
          <PrescriptionSheet
            prescription={sheetRx}
            unit={profile.weightUnit}
            onDismiss={() => setRx(null)}
            onSave={(next) => {
              draft.setValue(updatePrescription(programme, day.id, next.id, next));
              setRx(null);
            }}
          />
          <AppButton label={t('trainEditDone')} onPress={() => setDayId(null)} />
          <AppButton
            label={t('trainEditRemoveDay')}
            variant="secondary"
            onPress={() => {
              draft.setValue(removeDay(programme, day.id));
              setDayId(null);
            }}
          />
        </>
      ) : (
        <>
          <Field
            label={t('planNameField')}
            placeholder={t('planNameExample')}
            value={programme.name}
            onChangeText={(name) => draft.setValue({ ...programme, name })}
            maxLength={100}
            {...(problem === 'trainEditNameNeeded' && programme.name.trim() === ''
              ? { error: t(problem) }
              : {})}
          />
          {shownDays.map((d, i) => (
            <View
              key={d.id}
              style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs }}
            >
              <View style={{ flex: 1 }}>
                <ListRow
                  title={d.name || t('trainEditUntitledDay')}
                  supporting={
                    weekdayText(d.weekdays)
                      ? tf('loggerPair', {
                          first: weekdayText(d.weekdays),
                          second: formatCount('exerciseCount', d.exercises.length),
                        })
                      : formatCount('exerciseCount', d.exercises.length)
                  }
                  onPress={() => setDayId(d.id)}
                />
              </View>
              {i > 0 && (
                <IconButton
                  icon="expand_more"
                  flip
                  label={tf('trainRowAction', { name: d.name, action: t('moveUp') })}
                  onPress={() => draft.setValue(moveDay(programme, d.id, -1))}
                />
              )}
              {i < shownDays.length - 1 && (
                <IconButton
                  icon="expand_more"
                  label={tf('trainRowAction', { name: d.name, action: t('moveDown') })}
                  onPress={() => draft.setValue(moveDay(programme, d.id, 1))}
                />
              )}
            </View>
          ))}
          {problem === 'trainEditDayNameNeeded' && programme.days.some(unnamed) && (
            <AppText tone="error" accessibilityLiveRegion="polite">
              {t(problem)}
            </AppText>
          )}
          <AppButton
            label={t('addDay')}
            variant="secondary"
            icon="add"
            onPress={() => {
              const next = Crypto.randomUUID();
              draft.setValue(
                addDay(
                  programme,
                  next,
                  tf('trainEditDayCount', { n: String(programme.days.length + 1) }),
                ),
              );
              setDayId(next);
            }}
          />
          <Field
            label={t('description')}
            value={programme.description}
            multiline
            onChangeText={(description) => draft.setValue({ ...programme, description })}
          />
          <AppText variant="caption" tone="muted">
            {t('trainEditDraftNote')}
          </AppText>
          {draft.storageError && <AppText tone="error">{t('saveFailedDraft')}</AppText>}
          <ActionFailure failure={failure} />
          <AppButton label={t('planSave')} loading={busy} onPress={save} />
        </>
      )}
    </TrainFrame>
  );
}
