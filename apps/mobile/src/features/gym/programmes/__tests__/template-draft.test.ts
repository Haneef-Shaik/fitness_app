import {
  offerCanRun,
  OFFER_BLOCKERS,
  OFFER_COMMAND_KINDS,
  OFFER_HINTS,
  templateSavePayloadSchema,
} from '@fitlog/domain';
import { en } from '@/lib/i18n/en';
import { canDo } from '@/shell/staff-actions';
import { draftFromDetail, draftProblem, emptyDraft, savePayload } from '../template-draft';
import { BLOCKER_KEYS, HINT_KEYS, offerErrorKey } from '../offer-copy';

const samples = (
  require('../../../../../../../packages/domain/fixtures/gym-offer-samples.v1.json') as {
    samples: { rpc: string; data: any }[];
  }
).samples;
const detail = samples.find((s) => s.rpc === 'gym_programme_template_v1')!.data;
let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

describe('the template draft', () => {
  it('turns a saved version back into a valid save payload over that version', () => {
    const payload = savePayload(draftFromDetail(detail));
    expect(templateSavePayloadSchema.safeParse(payload).success).toBe(true);
    expect(payload.templateId).toBe(detail.id);
    expect(payload.baseVersion).toBe(detail.latestVersion);
    expect(payload.staffNote).toBe(detail.staffNote);
    const first = payload.days[0]!.exercises[0]!;
    expect(first.exerciseId).toBe(detail.days[0].exercises[0].exercise.id);
    expect(first.exerciseVersion).toBe(detail.days[0].exercises[0].exercise.version);
    expect(Object.keys(first)).not.toContain('exercise');
  });

  it('starts a new template at base version 0 with one empty day', () => {
    const draft = emptyDraft(uuid);
    expect(draft.baseVersion).toBe(0);
    expect(draft.plan.days).toHaveLength(1);
    expect(draftProblem(draft)).toBe('trainEditNameNeeded');
  });

  it('names the first thing that stops a save', () => {
    const base = draftFromDetail(detail);
    expect(draftProblem(base)).toBeNull();
    expect(draftProblem({ ...base, plan: { ...base.plan, name: '  ' } })).toBe(
      'trainEditNameNeeded',
    );
    expect(
      draftProblem({
        ...base,
        plan: { ...base.plan, days: base.plan.days.map((d) => ({ ...d, name: '' })) },
      }),
    ).toBe('trainEditDayNameNeeded');
    expect(
      draftProblem({
        ...base,
        plan: { ...base.plan, days: base.plan.days.map((d) => ({ ...d, exercises: [] })) },
      }),
    ).toBe('gpNeedExercise');
  });
});

describe('contract codes have a sentence, and the role rule matches the contract', () => {
  it('every blocker and hint maps to copy that exists', () => {
    for (const blocker of OFFER_BLOCKERS) expect(en[BLOCKER_KEYS[blocker]]).toBeTruthy();
    for (const hint of OFFER_HINTS) expect(en[HINT_KEYS[hint]]).toBeTruthy();
  });

  it('reads a refusal by its hint and never shows the server text', () => {
    expect(offerErrorKey({ code: 'PT409', hint: 'version_changed', message: 'raw' })).toBe(
      'gpHint_version_changed',
    );
    expect(offerErrorKey({ code: 'PT409', hint: 'not_adult' })).toBe('gpBlock_not_adult');
    expect(offerErrorKey({ code: '', message: 'Network request failed' })).toBe('ownErrOffline');
    expect(offerErrorKey({ code: '42501' })).toBe('ownErrDenied');
  });

  it('the staff action is exactly the roles the contract lets run each command', () => {
    for (const role of ['owner', 'manager', 'front_desk', 'trainer', 'member'])
      for (const kind of OFFER_COMMAND_KINDS)
        expect(canDo(role, 'programme.offer')).toBe(offerCanRun(role, kind));
  });
});
