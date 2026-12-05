import { gymImportEn, gymImportHi } from './gym-import-copy';

/** The copy of the owner, manager and front-desk screens (G17.app), gathered so en.ts and hi.ts spread one object. */
export const gymOwnerEn = { ...gymImportEn } as const;
export const gymOwnerHi = { ...gymImportHi } as const;
