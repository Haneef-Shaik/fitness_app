export type SetupStep = 'plan' | 'members' | 'payment';
export interface SetupFacts {
  readonly plans: number;
  readonly members: number;
  readonly payments: number;
}

/** What a new gym has done so far, read from its own records: a payment is always a member's, so it settles that step too. */
export function setupSteps(facts: SetupFacts): readonly { step: SetupStep; done: boolean }[] {
  const paid = facts.payments > 0;
  return [
    { step: 'plan', done: facts.plans > 0 },
    { step: 'members', done: facts.members > 0 || paid },
    { step: 'payment', done: paid },
  ];
}
