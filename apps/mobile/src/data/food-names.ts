/** Notes USDA adds for its own programmes, which say nothing about the food. */
const AGENCY_NOTE = /\s*\(Includes foods for USDA['’]s Food Distribution Program\)/gi;

/** A catalogue food's name as a member reads it. A food of their own keeps exactly what they typed. */
export const foodName = (name: string, ownerId: string | null): string =>
  ownerId === null ? name.replace(AGENCY_NOTE, '').trim() || name : name;
