import { createContext, useContext } from 'react';

const Context = createContext(false);

/** Wrapped around the app by the onboarding gate for an account that skipped the member setup as gym staff (D19). */
export const StaffSetupSkipProvider = Context.Provider;

/** True while the signed-in account is gym staff that skipped the member setup: the app starts in its gym workspace. */
export function useStaffSkippedSetup(): boolean {
  return useContext(Context);
}
