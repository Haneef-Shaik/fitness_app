/** The status of one closed week, newest first as the server sends them. */
interface Week {
  readonly status: 'met' | 'frozen' | 'missed';
}

/** No closed week has counted yet: there is a streak to start and none to look back on. */
export const notStarted = (weeks: number, recent: readonly Week[]): boolean =>
  weeks === 0 && recent.every((week) => week.status === 'missed');

/**
 * Whether freezing the week that just closed brings an earlier streak back: the week before it, past any frozen ones, was met.
 * The server offers the freeze for any missed week, and there is one a month to spend.
 */
export function freezeSaves(recent: readonly Week[]): boolean {
  return recent.slice(1).find((week) => week.status !== 'frozen')?.status === 'met';
}
