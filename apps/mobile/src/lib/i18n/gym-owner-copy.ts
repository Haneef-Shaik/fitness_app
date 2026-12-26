import { gymAdminEn, gymAdminHi } from './gym-admin-copy';
import { gymCallsEn, gymCallsHi } from './gym-calls-copy';
import { gymDeskEn, gymDeskHi } from './gym-desk-copy';
import { gymProgrammeEn, gymProgrammeHi } from './gym-programme-copy';
import { gymFinanceEn, gymFinanceHi } from './gym-finance-copy';
import { gymImportEn, gymImportHi } from './gym-import-copy';

/** The copy of the owner, manager and front-desk screens (G17.app, and today's calls from G20.app), gathered so en.ts and hi.ts spread one object. */
export const gymOwnerEn = {
  ...gymImportEn,
  ...gymFinanceEn,
  ...gymAdminEn,
  ...gymCallsEn,
  ...gymProgrammeEn,
  ...gymDeskEn,
} as const;
export const gymOwnerHi = {
  ...gymImportHi,
  ...gymFinanceHi,
  ...gymAdminHi,
  ...gymCallsHi,
  ...gymProgrammeHi,
  ...gymDeskHi,
} as const;
