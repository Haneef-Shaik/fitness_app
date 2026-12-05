import { gymAdminEn, gymAdminHi } from './gym-admin-copy';
import { gymFinanceEn, gymFinanceHi } from './gym-finance-copy';
import { gymImportEn, gymImportHi } from './gym-import-copy';

/** The copy of the owner, manager and front-desk screens (G17.app), gathered so en.ts and hi.ts spread one object. */
export const gymOwnerEn = { ...gymImportEn, ...gymFinanceEn, ...gymAdminEn } as const;
export const gymOwnerHi = { ...gymImportHi, ...gymFinanceHi, ...gymAdminHi } as const;
