import type { z } from 'zod';
import {
  templateSavePayloadSchema,
  type templateDetailSchema,
  type Programme,
} from '@fitlog/domain';
import type { CopyKey } from '@/lib/i18n';
import { prescriptionProblem } from '@/features/training/programmes/programme-model';

export type TemplateDetail = z.infer<typeof templateDetailSchema>;
export type SavePayload = z.infer<typeof templateSavePayloadSchema>;

/**
 * A template being edited, held as a Programme so the plan-day editor of the personal plans (the same prescription fields, PRD 16.2)
 * edits it unchanged. It never enters the member store. `baseVersion` is the version the edit started from (0 for a new template),
 * so the server can refuse a save over a change somebody else made.
 */
export interface TemplateDraft {
  readonly baseVersion: number;
  readonly staffNote: string;
  readonly plan: Programme;
}

const EPOCH = '1970-01-01T00:00:00.000Z';

export function emptyDraft(uuid: () => string): TemplateDraft {
  return {
    baseVersion: 0,
    staffNote: '',
    plan: {
      id: uuid(),
      name: '',
      description: '',
      version: 1,
      days: [{ id: uuid(), name: '', notes: '', exercises: [], weekdays: [] }],
      archived: false,
      current: false,
      createdAt: EPOCH,
      updatedAt: EPOCH,
    },
  };
}

export function draftFromDetail(detail: TemplateDetail): TemplateDraft {
  return {
    baseVersion: detail.latestVersion,
    staffNote: detail.staffNote,
    plan: {
      id: detail.id,
      name: detail.name,
      description: detail.description,
      version: detail.version,
      days: detail.days,
      archived: detail.archived,
      current: false,
      createdAt: detail.savedAt,
      updatedAt: detail.savedAt,
    },
  };
}

/** The `template.save` payload: each exercise is named by its library id and version, never copied by value. */
export function savePayload({ baseVersion, staffNote, plan }: TemplateDraft): SavePayload {
  return {
    templateId: plan.id,
    baseVersion,
    name: plan.name,
    description: plan.description,
    staffNote,
    days: plan.days.map((day) => ({
      id: day.id,
      name: day.name,
      notes: day.notes,
      weekdays: day.weekdays,
      exercises: day.exercises.map(({ exercise, ...rest }) => ({
        ...rest,
        exerciseId: exercise.id,
        exerciseVersion: exercise.version,
      })),
    })),
  };
}

/** The first thing that stops a save, as a copy key; null when the server would take it. */
export function draftProblem(draft: TemplateDraft): CopyKey | null {
  const { plan } = draft;
  if (plan.name.trim() === '') return 'trainEditNameNeeded';
  if (plan.days.some((day) => day.name.trim() === '')) return 'trainEditDayNameNeeded';
  if (!plan.days.some((day) => day.exercises.length > 0)) return 'gpNeedExercise';
  for (const day of plan.days)
    for (const exercise of day.exercises) {
      const problem = prescriptionProblem(exercise);
      if (problem) return problem;
    }
  return templateSavePayloadSchema.safeParse(savePayload(draft)).success ? null : 'ownErrRejected';
}
