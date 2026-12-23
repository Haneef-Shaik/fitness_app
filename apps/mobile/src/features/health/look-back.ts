/** A sync looks this far back from the day it was first turned on: what Health Connect lets an app read. */
export const LOOK_BACK_DAYS = 30;
const DAY_MS = 86_400_000;

export const lookBackFrom = (now: number) => new Date(now - LOOK_BACK_DAYS * DAY_MS).toISOString();
