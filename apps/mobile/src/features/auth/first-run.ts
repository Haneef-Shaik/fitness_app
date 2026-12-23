import type { KeyValueStore } from '@/data/onboarding';

// Where the first run resumes after the personal setup (A-08 targets, A-09 plan, A-10 done). The server's setup_step ends
// at `done` after the optional body step, so these three offers have no server resume point. Their position lives on the
// device, per account, beside the eligibility draft: a kill resumes at the same offer, and a reinstall or a second
// device goes straight to Today, which is acceptable because every offer is optional and reachable later from its tab.

export const FIRST_RUN_STEPS = ['targets', 'plan', 'done', 'finished'] as const;
export type FirstRunStep = (typeof FIRST_RUN_STEPS)[number];

const key = (userId: string) => {
  if (!/^[0-9a-f-]{36}$/i.test(userId)) throw new Error('Invalid account');
  return `fitlog.firstrun.${userId}`;
};

const activatedKey = (userId: string) => `${key(userId)}.activated`;
const refusedKey = (userId: string) => `${key(userId)}.refused`;
const staffSkipKey = (userId: string) => `${key(userId)}.staffskip`;
const confirmedKey = (userId: string) => `${key(userId)}.confirmed`;

/** How long after the server last admitted an account the app may open on this phone's record before asking again (G19.cold). */
export const CONFIRMED_MAX_AGE_MS = 7 * 24 * 3_600_000;
/** How far the phone's clock may sit before the record and it still be believed. */
const CLOCK_SLACK_MS = 5 * 60_000;

export function createFirstRun(store: KeyValueStore) {
  const unconfirm = (userId: string) => store.removeItem(confirmedKey(userId));
  return {
    /**
     * Written once the gate has seen this account activated and set up. A cold start with no network cannot ask the server
     * again, so this device's own record that the account was admitted lets the app open from its member cache, as it did
     * before the gate existed. It is read only when the server cannot be reached (a network failure), and the gate removes it when the server answers with anything but `home`.
     */
    markAdmitted(
      userId: string,
      now: () => number = Date.now,
      /** Asked before each later write: an admission overtaken by a refusal must not lift its marker (G19.cold). */
      stillWanted: () => boolean = () => true,
    ): Promise<void> {
      const refused = refusedKey(userId);
      const confirmed = confirmedKey(userId);
      return store
        .setItem(activatedKey(userId), '1')
        .then(() => (stillWanted() ? store.removeItem(refused) : undefined))
        .then(() =>
          stillWanted() ? store.setItem(confirmed, new Date(now()).toISOString()) : undefined,
        );
    },
    /**
     * Whether the server admitted this account on this phone recently enough for the app to open before it answers again
     * (G19.cold). Only a server answer writes the record, and it is bound to the account by its key.
     */
    async confirmedRecently(userId: string, now: () => number = Date.now): Promise<boolean> {
      if ((await store.getItem(refusedKey(userId))) === '1') return false;
      if ((await store.getItem(activatedKey(userId))) !== '1') return false;
      const age = now() - Date.parse((await store.getItem(confirmedKey(userId))) ?? '');
      return age >= -CLOCK_SLACK_MS && age <= CONFIRMED_MAX_AGE_MS;
    },
    /** The next start asks the server before it opens; an offline start still reads the admission. */
    unconfirm,
    async wasAdmitted(userId: string): Promise<boolean> {
      return (await store.getItem(activatedKey(userId))) === '1';
    },
    /** The server answered with anything but `home`: the account is not admitted now, whatever this device saw before. */
    async unmarkAdmitted(userId: string): Promise<void> {
      await unconfirm(userId);
      await store.removeItem(activatedKey(userId));
    },
    /**
     * The server took this account back (deleted, disabled or revoked): written before anything is cleared, so a cache that
     * could not be cleared, or a start that was killed half way, still admits nothing for the account (D17). Lifted by the
     * next `markAdmitted`, which only a server answer of `home` writes.
     */
    async markRefused(userId: string): Promise<void> {
      await store.setItem(refusedKey(userId), '1');
      await unconfirm(userId);
    },
    async wasRefused(userId: string): Promise<boolean> {
      return (await store.getItem(refusedKey(userId))) === '1';
    },
    /**
     * Gym staff that skipped the member setup (D19): the app opens in its gym workspace. Written beside the admission, so a
     * cold start with no network keeps the same start. Read only after a network failure, and only on an admitted device.
     */
    markStaffSkip: (userId: string) => store.setItem(staffSkipKey(userId), '1'),
    async wasStaffSkip(userId: string): Promise<boolean> {
      return (await store.getItem(staffSkipKey(userId))) === '1';
    },
    unmarkStaffSkip: (userId: string) => store.removeItem(staffSkipKey(userId)),
    /** The offer to show next. An account with no marker is not mid first run: it has finished (or never started). */
    async current(userId: string): Promise<FirstRunStep> {
      const text = await store.getItem(key(userId));
      return FIRST_RUN_STEPS.find((step) => step === text) ?? 'finished';
    },
    /** Called when the body step is saved or skipped: the first-run offers begin. */
    begin: (userId: string) => store.setItem(key(userId), 'targets'),
    async advance(userId: string, to: Exclude<FirstRunStep, 'targets'>): Promise<void> {
      await store.setItem(key(userId), to);
    },
    /** On sign-out or account switch the marker goes, so one account's progress never decides another's. */
    async clear(userId: string): Promise<void> {
      await Promise.all([
        store.removeItem(key(userId)),
        store.removeItem(activatedKey(userId)),
        store.removeItem(staffSkipKey(userId)),
        unconfirm(userId),
      ]);
    },
  };
}
