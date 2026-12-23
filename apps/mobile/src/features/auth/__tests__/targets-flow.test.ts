import { TARGET_ESTIMATE_RULE, estimateTarget } from '@fitlog/domain';
import {
  TARGET_ESTIMATES_ENABLED,
  estimatesAllowed,
  manualTargetOperation,
  targetMethodFor,
  targetOffer,
  targetValuesFromEstimate,
  type TargetInputs,
} from '../targets-flow';

const FULL: TargetInputs = {
  constant: 5,
  weightKg: 72.4,
  heightCm: 175,
  ageYears: 25,
  activity: 'moderate',
  goal: 'muscle',
};

describe('A-08 target estimates stay behind the DEC-14 flag', () => {
  it('is off by default: nothing in the build enables estimates before the review passes', () => {
    expect(TARGET_ESTIMATES_ENABLED).toBe(false);
  });

  const reviewed = [
    {
      suggestion: 'target_estimate' as const,
      ruleVersion: TARGET_ESTIMATE_RULE,
      reviewer: 'A. Reviewer',
      qualification: 'Registered dietitian',
      reviewedOn: '2026-01-02',
      reference: 'review.pdf',
    },
  ];

  it.each([
    ['0', false],
    ['', false],
    ['true', false],
    ['yes', false],
    [undefined, false],
    ['1', true],
  ])(
    'reads the build flag %j as %s: with a review on record, only the exact value 1 turns estimates on',
    (value, expected) => {
      expect(estimatesAllowed(value, reviewed)).toBe(expected);
    },
  );

  // A review covers how setup answers become the formula's inputs, not only the formula: a changed mapping is a new rule
  // and needs a new TARGET_ESTIMATE_RULE (packages/domain/src/suggestions.ts), which voids older reviews.
  it('pins the setup-answer mappings to the reviewed rule version', () => {
    expect(TARGET_ESTIMATE_RULE).toBe('target-estimate-2026-12-23');
    const mapped = (over: Partial<TargetInputs>) => {
      const offer = targetOffer({ ...FULL, ...over }, true);
      return offer.kind === 'estimate' ? offer.estimate : null;
    };
    const formula = (activity: string, goal: string) =>
      estimateTarget({
        constant: FULL.constant,
        weightKg: FULL.weightKg,
        heightCm: FULL.heightCm,
        ageYears: FULL.ageYears,
        activity,
        goal,
        adjustment: null,
      });
    for (const [answer, level] of [
      ['low', 'sedentary'],
      ['moderate', 'moderate'],
      ['high', 'active'],
    ] as const)
      expect(mapped({ activity: answer })).toEqual(formula(level, 'gain'));
    for (const [answer, goal] of [
      ['fat_loss', 'loss'],
      ['muscle', 'gain'],
      ['strength', 'maintenance'],
      ['fitness', 'maintenance'],
      ['consistency', 'maintenance'],
    ] as const)
      expect(mapped({ goal: answer })).toEqual(formula('moderate', goal));
  });

  it('stays off with the flag set while no qualified review is recorded', () => {
    expect(estimatesAllowed('1')).toBe(false);
    expect(estimatesAllowed('1', [{ ...reviewed[0]!, ruleVersion: 'an-older-rule' }])).toBe(false);
    const before = process.env.EXPO_PUBLIC_TARGET_ESTIMATES;
    process.env.EXPO_PUBLIC_TARGET_ESTIMATES = '1';
    try {
      jest.isolateModules(() => {
        const built = jest.requireActual<typeof import('../targets-flow')>('../targets-flow');
        expect(built.TARGET_ESTIMATES_ENABLED).toBe(false);
      });
    } finally {
      if (before === undefined) delete process.env.EXPO_PUBLIC_TARGET_ESTIMATES;
      else process.env.EXPO_PUBLIC_TARGET_ESTIMATES = before;
    }
  });

  it('offers manual entry only while the flag is off, however complete the answers are', () => {
    expect(targetOffer(FULL, false)).toEqual({ kind: 'manual' });
    expect(targetOffer({ ...FULL, constant: -161 }, false)).toEqual({ kind: 'manual' });
  });

  it('uses the flag constant when no flag is passed', () => {
    expect(targetOffer(FULL)).toEqual({ kind: 'manual' });
  });

  it('with the flag on, labels a Mifflin-St Jeor estimate from the answers and the explicit constant', () => {
    const offer = targetOffer(FULL, true);
    expect(offer.kind).toBe('estimate');
    const expected = estimateTarget({
      constant: 5,
      weightKg: 72.4,
      heightCm: 175,
      ageYears: 25,
      activity: 'moderate',
      goal: 'gain',
      adjustment: null,
    });
    expect(offer).toEqual({ kind: 'estimate', estimate: expected });
  });

  it('never infers the equation constant: without the member choice it asks for it', () => {
    expect(targetOffer({ ...FULL, constant: null }, true)).toEqual({
      kind: 'needs_input',
      missing: ['constant'],
    });
  });

  it('with a missing input falls back to manual entry and says what is missing', () => {
    expect(targetOffer({ ...FULL, weightKg: null, heightCm: null }, true)).toEqual({
      kind: 'needs_input',
      missing: ['weight', 'height'],
    });
    expect(targetOffer({ ...FULL, activity: null }, true)).toEqual({
      kind: 'needs_input',
      missing: ['activity'],
    });
  });

  it('maps the goal to the default adjustment: loss -10%, gain +10%, otherwise maintenance', () => {
    const kcal = (goal: TargetInputs['goal']) => {
      const offer = targetOffer({ ...FULL, goal }, true);
      return offer.kind === 'estimate' ? offer.estimate.adjustment : null;
    };
    expect(kcal('fat_loss')).toBe(-0.1);
    expect(kcal('muscle')).toBe(0.1);
    expect(kcal('strength')).toBe(0);
    expect(kcal('fitness')).toBe(0);
    expect(kcal('consistency')).toBe(0);
    expect(kcal(null)).toBe(0);
  });

  it('refuses an estimate that is not positive and offers manual entry instead', () => {
    const offer = targetOffer({ ...FULL, weightKg: 1, heightCm: 50, ageYears: 118 }, true);
    expect(offer).toEqual({ kind: 'unavailable' });
  });
});

describe('manual targets always work', () => {
  const when = {
    id: '11111111-1111-4111-8111-111111111111',
    operation: '22222222-2222-4222-8222-222222222222',
  };
  const owner = '33333333-3333-4333-8333-333333333333';

  it('builds a target.save command from typed values, labelled manual, whatever the flag says', () => {
    const operation = manualTargetOperation(owner, when, '2026-12-06', {
      kcal: '2200',
      protein: '140',
      carbs: '',
      fat: '70',
      fibre: '',
    });
    expect(operation.kind).toBe('target.save');
    expect(operation.id).toBe(when.operation);
    expect(operation.payload).toMatchObject({
      target: { id: when.id, kcal: 2200, protein: 140, carbs: null, fat: 70, method: 'manual' },
      replace: false,
    });
  });

  it('refuses a target with nothing stated and a non-positive calorie figure', () => {
    expect(() => manualTargetOperation(owner, when, '2026-12-06', blank())).toThrow();
    expect(() =>
      manualTargetOperation(owner, when, '2026-12-06', { ...blank(), kcal: '0' }),
    ).toThrow();
    expect(() =>
      manualTargetOperation(owner, when, '2026-12-06', { ...blank(), protein: '-5' }),
    ).toThrow();
  });

  it('labels the saved target an estimate only while the calories are still the estimate', () => {
    const offer = targetOffer(FULL, true);
    if (offer.kind !== 'estimate') throw new Error('expected an estimate');
    const values = targetValuesFromEstimate(offer.estimate);
    expect(targetMethodFor(values, offer.estimate)).toBe('estimate');
    expect(targetMethodFor({ ...values, kcal: '2500' }, offer.estimate)).toBe('manual');
    expect(targetMethodFor(values, null)).toBe('manual');
  });

  it('prefills the form from the estimate as plain numbers the member can change', () => {
    const offer = targetOffer(FULL, true);
    if (offer.kind !== 'estimate') throw new Error('expected an estimate');
    const values = targetValuesFromEstimate(offer.estimate);
    expect(values.kcal).toBe(String(offer.estimate.kcal));
    expect(values.protein).toBe(String(offer.estimate.protein));
    expect(values.fibre).toBe('');
  });
});

function blank() {
  return { kcal: '', protein: '', carbs: '', fat: '', fibre: '' };
}
