import { z } from 'zod';
import { addDays, localDateAt } from './calculations.ts';
import { instantAtLocalTime } from './dates.ts';
import { id, timestamp, timezone } from './models.ts';
import { reminderDaysSchema, reminderTimeSchema, type Preferences } from './identity.ts';

/**
 * MB-7 account lifecycle read models and local workout reminders (PRD 19.3, 22.3; docs/24 MB-7).
 * The only reminder is a plain workout reminder on the member's chosen days: there is no "missed workout" reminder.
 */
export const REMINDER_KINDS = ['workout_reminder'] as const;
export type ReminderKind = (typeof REMINDER_KINDS)[number];

export const DEFAULT_REMINDER_TIME = '07:00';

export const reminderSettingsSchema = z.strictObject({
  enabled: z.boolean(),
  days: reminderDaysSchema,
  time: reminderTimeSchema,
  timeZone: timezone,
});
export type ReminderSettings = z.infer<typeof reminderSettingsSchema>;

export interface PlannedReminder {
  readonly localDate: string;
  readonly at: string;
  readonly kind: ReminderKind;
}
export interface ScheduledReminder {
  readonly id: string;
  readonly at: string;
  readonly kind: string;
}

type ReminderPreferences = Pick<Preferences, 'notifications' | 'reminderDays' | 'reminderTime'>;

/** Reminders are on once days are chosen, unless the member switched workout reminders off. */
export function reminderSettings(prefs: ReminderPreferences, timeZone: string): ReminderSettings {
  const days = [...(prefs.reminderDays ?? [])];
  return {
    enabled: days.length > 0 && prefs.notifications?.workoutReminders !== false,
    days,
    time: prefs.reminderTime ?? DEFAULT_REMINDER_TIME,
    timeZone,
  };
}

const isoWeekday = (date: string) => ((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;

function zoneOffsetMs(instant: number, zone: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(instant)
      .map((p) => [p.type, p.value]),
  );
  const wall = Date.parse(
    `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}Z`,
  );
  return wall - Math.floor(instant / 1000) * 1000;
}

/**
 * The instant of a wall-clock time. A time inside a daylight-saving gap is read with the offset in force before the
 * change, so it moves forward by the length of the gap (02:30 on a spring-forward night rings at 03:30), as the phone
 * clocks do.
 */
function reminderInstant(date: string, zone: string, time: string): string {
  const [hour, minute] = time.split(':').map(Number) as [number, number];
  try {
    return instantAtLocalTime(date, zone, hour, minute);
  } catch {
    const wall = Date.parse(`${date}T${time}:00Z`);
    const before = zoneOffsetMs(wall - 86_400_000, zone);
    return new Date(wall - before).toISOString();
  }
}

/** The reminders due strictly after `now`, for the local dates from today through `horizonDays` days ahead. */
export function planWorkoutReminders(
  settings: ReminderSettings,
  now: Date,
  horizonDays: number,
): PlannedReminder[] {
  const valid = reminderSettingsSchema.parse(settings);
  if (!valid.enabled || valid.days.length === 0) return [];
  if (!Number.isInteger(horizonDays) || horizonDays < 1 || horizonDays > 64)
    throw new Error('The reminder horizon is 1 to 64 days');
  const today = localDateAt(now, valid.timeZone);
  const chosen = new Set(valid.days);
  return Array.from({ length: horizonDays + 1 }, (_, i) => addDays(today, i))
    .filter((date) => chosen.has(isoWeekday(date)))
    .map((date) => ({
      localDate: date,
      at: reminderInstant(date, valid.timeZone, valid.time),
      kind: 'workout_reminder' as const,
    }))
    .filter((r) => Date.parse(r.at) > now.getTime());
}

/**
 * What to change on the device: cancel every scheduled reminder that is not planned (any other kind always goes),
 * and schedule only the planned reminders that are missing.
 */
export function reconcileReminders(
  scheduled: readonly ScheduledReminder[],
  planned: readonly PlannedReminder[],
): { cancel: string[]; schedule: PlannedReminder[] } {
  const wanted = new Set(planned.map((p) => p.at));
  const keep = scheduled.filter((s) => s.kind === 'workout_reminder' && wanted.has(s.at));
  const kept = new Set(keep.map((s) => s.at));
  return {
    cancel: scheduled.filter((s) => !keep.includes(s)).map((s) => s.id),
    schedule: planned.filter((p) => !kept.has(p.at)),
  };
}

/**
 * Inbox notices (public.notifications): export outcomes, finished food analyses and messages written by FitLog's operator, each
 * opening one screen. A ready export opens that export; a failed one opens the export list, where a new export can be requested;
 * an analysis opens itself; a message opens the inbox, where all of it can be read.
 */
export const NOTIFICATION_KINDS = [
  'export_ready',
  'export_failed',
  'ai_ready',
  'ai_failed',
  'message',
] as const;
const EXPORT_DESTINATION =
  /^account\/export\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
const EXPORT_LIST_DESTINATION = 'account/exports';
const INBOX_DESTINATION = 'notifications';
const ANALYSIS_DESTINATION =
  /^food\/analysis\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
export type NotificationDestination =
  | { screen: 'account-export'; id: string }
  | { screen: 'account-exports' }
  | { screen: 'food-analysis'; id: string }
  | { screen: 'notifications' };

export function notificationDestination(destination: string): NotificationDestination | null {
  if (destination === EXPORT_LIST_DESTINATION) return { screen: 'account-exports' };
  if (destination === INBOX_DESTINATION) return { screen: 'notifications' };
  const analysis = ANALYSIS_DESTINATION.exec(destination);
  if (analysis) return { screen: 'food-analysis', id: analysis[1]! };
  const match = EXPORT_DESTINATION.exec(destination);
  return match ? { screen: 'account-export', id: match[1]! } : null;
}

export const notificationSchema = z.strictObject({
  id,
  kind: z.enum(NOTIFICATION_KINDS),
  destination: z.union([
    z.string().regex(EXPORT_DESTINATION),
    z.literal(EXPORT_LIST_DESTINATION),
    z.string().regex(ANALYSIS_DESTINATION),
    z.literal(INBOX_DESTINATION),
  ]),
  params: z.record(z.string(), z.unknown()),
  createdAt: timestamp,
  read: z.boolean(),
  readAt: timestamp.nullable(),
  revision: z.number().int().positive(),
});
export type AppNotification = z.infer<typeof notificationSchema>;

const noticeMessageSchema = z.object({ title: z.string().min(1), body: z.string().min(1) });
/** What a `message` notice says, in the operator's own words; null for any other notice, or one without both parts. */
export function noticeMessage(
  notice: Pick<AppNotification, 'kind' | 'params'>,
): { title: string; body: string } | null {
  if (notice.kind !== 'message') return null;
  const parsed = noticeMessageSchema.safeParse(notice.params);
  return parsed.success ? parsed.data : null;
}
export const notificationInboxSchema = z.strictObject({
  unread: z.number().int().min(0),
  items: z.array(notificationSchema),
});
export type NotificationInbox = z.infer<typeof notificationInboxSchema>;

/** account_exports_v1 rows: the account's export and erasure jobs. */
export const accountJobSchema = z.strictObject({
  jobId: id,
  kind: z.enum(['account.export', 'account.erase']),
  status: z.enum(['queued', 'running', 'succeeded', 'failed', 'needs_attention', 'cancelled']),
  requestedAt: timestamp,
  dueBy: timestamp.nullable(),
  updatedAt: timestamp,
  exportId: id.nullable(),
  expiresAt: timestamp.nullable(),
});
export type AccountJob = z.infer<typeof accountJobSchema>;

/** account_deletion_status_v1: a deletion request's progress, for support tooling (service role). */
export const deletionStatusSchema = z.strictObject({
  requestId: id,
  status: z.enum(['in_progress', 'completed']),
  requestedAt: timestamp,
  dueBy: timestamp,
  completedAt: timestamp.nullable(),
});
export type DeletionStatus = z.infer<typeof deletionStatusSchema>;

/**
 * account_erasure_status_v1: the one question a phone may ask without a session (PL-11). `erased` only once the tombstone
 * register has confirmed the erasure; `unknown` for every other id. The phone deletes unsent data on `erased`, so nothing
 * else parses.
 */
export const accountErasureStatusSchema = z.strictObject({ status: z.enum(['erased', 'unknown']) });
export type AccountErasureStatus = z.infer<typeof accountErasureStatusSchema>;

export const DELETION_CONSEQUENCES = [
  'sign_out_everywhere',
  'personal_data_erased',
  'gym_records_kept_by_gym',
  'store_subscription_not_cancelled',
  'export_first',
] as const;

/** account_deletion_preview_v1: what deleting the account would do, shown before the member confirms. */
export const deletionPreviewSchema = z.strictObject({
  reauthenticationRequired: z.boolean(),
  soleOwnerGyms: z.array(z.strictObject({ gymId: id, name: z.string() })),
  staffRoles: z.number().int().min(0),
  linkedGymCards: z.number().int().min(0),
  activeExports: z.number().int().min(0),
  photos: z.number().int().min(0),
  subscription: z.enum(['none']),
  erasureDays: z.number().int().positive(),
  consequences: z.array(z.enum(DELETION_CONSEQUENCES)),
});
export type DeletionPreview = z.infer<typeof deletionPreviewSchema>;
