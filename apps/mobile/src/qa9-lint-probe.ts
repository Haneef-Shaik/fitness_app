// QA-9 box 3 probe, never to merge: one hard-coded colour, which the design-token lint rule refuses, so
// hosted CI must fail at `pnpm lint`. Formatted and type-correct, so every earlier step of `pnpm check` passes.
export const qa9LintProbe = '#ff0000';
