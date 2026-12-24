import { z } from 'zod';
import { id, localDate, name, timestamp, timezone } from './models.ts';

// MB-1 identity and profile contract (PRD 5.1-5.3, 22.2). Each schema mirrors a check in
// supabase/migrations/20261202090100_mb1_identity.sql, which is the authority; the client validates first so a member
// sees a field error before a round trip.

export const localeSchema = z.enum(['en', 'hi']);
export const weightUnitSchema = z.enum(['kg', 'lb']);
export const lengthUnitSchema = z.enum(['cm', 'in']);
export const noticeKindSchema = z.enum(['terms', 'privacy']);
export const noticeVersionSchema = z.strictObject({
  notice: noticeKindSchema,
  version: z.string().regex(/^[a-z0-9][a-z0-9.-]{0,39}$/),
  publishedAt: timestamp,
});
export type NoticeVersion = z.infer<typeof noticeVersionSchema>;

export const consentPurposeSchema = z.enum([
  'terms',
  'privacy',
  'ai_processing',
  'marketing',
  'location',
  'photos',
  'challenges',
]);
export const consentEventSchema = z.strictObject({
  id,
  purpose: consentPurposeSchema,
  version: z.string().min(1).max(40),
  decision: z.enum(['accepted', 'declined', 'withdrawn']),
  source: z.enum(['onboarding', 'settings']),
  recordedAt: timestamp,
});
export type ConsentEvent = z.infer<typeof consentEventSchema>;

/** Adult activation (complete_onboarding_v1). The server re-checks age on the member's local date and the notice versions. */
export const activationSchema = z.strictObject({
  name,
  dateOfBirth: localDate,
  timezone,
  locale: localeSchema,
  termsVersion: z.string().min(1).max(40),
  privacyVersion: z.string().min(1).max(40),
});
export type Activation = z.infer<typeof activationSchema>;

/** Personal setup after activation, in order. `done` means nothing is left to resume. */
/** A list whose entries are all different, as the server requires (count(distinct) = count). */
const unique = <T extends z.ZodType>(item: T) =>
  z
    .array(item)
    .refine((list) => new Set(list).size === list.length, { message: 'Entries must be unique' })
    .meta({ uniqueItems: true });

/** Lists the server keeps unique and bounded (save_setup_step_v1, update_preferences_v1). */
export const equipmentListSchema = unique(
  z.enum(['bodyweight', 'dumbbells', 'barbell', 'machines', 'full_gym']),
)
  .min(1)
  .max(5);
export const dashboardOrderSchema = unique(z.string().regex(/^[a-z][a-z_]{0,39}$/)).max(20);
export const loggerFieldsSchema = unique(z.enum(['rpe', 'rir', 'notes', 'tempo'])).max(4);

export const setupStepSchema = z.enum(['units', 'experience', 'schedule', 'goal', 'body', 'done']);
export type SetupStep = z.infer<typeof setupStepSchema>;
export const SETUP_STEPS = setupStepSchema.options;
export const setupAnswersSchema = z.strictObject({
  units: z
    .strictObject({ weightUnit: weightUnitSchema, lengthUnit: lengthUnitSchema, timezone })
    .optional(),
  experience: z
    .strictObject({ experience: z.enum(['new', 'returning', 'experienced']) })
    .optional(),
  schedule: z
    .strictObject({ trainingDays: z.number().int().min(1).max(7), equipment: equipmentListSchema })
    .optional(),
  goal: z
    .strictObject({ goal: z.enum(['strength', 'muscle', 'fat_loss', 'fitness', 'consistency']) })
    .optional(),
  /** Optional: saving it with no answers is Skip. */
  body: z
    .strictObject({
      heightCm: z.number().min(50).max(272).optional(),
      activity: z.enum(['low', 'moderate', 'high']).optional(),
    })
    .optional(),
});
export type SetupAnswers = z.infer<typeof setupAnswersSchema>;

/** ISO weekday, Monday 1 to Sunday 7, the same numbers update_preferences_v1 accepts (MB-7 reminders). */
export const reminderDaySchema = z.number().int().min(1).max(7);
export const reminderDaysSchema = z
  .array(reminderDaySchema)
  .max(7)
  .refine((days) => new Set(days).size === days.length, { message: 'Each day once' })
  .meta({ uniqueItems: true });
export const reminderTimeSchema = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, 'Use HH:MM');
/** Preferences beyond the profile's language, units and time zone (update_preferences_v1). Every key is optional. */
export const preferencesSchema = z.strictObject({
  theme: z.enum(['system', 'dark', 'light']).optional(),
  restSeconds: z.number().int().min(0).max(900).optional(),
  sound: z.boolean().optional(),
  haptics: z.boolean().optional(),
  dashboardOrder: dashboardOrderSchema.optional(),
  loggerFields: loggerFieldsSchema.optional(),
  notifications: z
    .strictObject({
      workoutReminders: z.boolean().optional(),
      restTimer: z.boolean().optional(),
      gymUpdates: z.boolean().optional(),
    })
    .optional(),
  reminderDays: reminderDaysSchema.optional(),
  reminderTime: reminderTimeSchema.optional(),
});
export type Preferences = z.infer<typeof preferencesSchema>;
/** One update_preferences_v1 call: profile columns and preferences together. */
export const preferencesUpdateSchema = preferencesSchema.extend({
  locale: localeSchema.optional(),
  weightUnit: weightUnitSchema.optional(),
  lengthUnit: lengthUnitSchema.optional(),
  timezone: timezone.optional(),
});
export type PreferencesUpdate = z.infer<typeof preferencesUpdateSchema>;

/** account_status_v1(): 'none' before activation; a disabled or deletion-pending account reads no profile row. */
export const accountStatusSchema = z.enum(['none', 'active', 'disabled', 'deletion_pending']);
export type AccountStatus = z.infer<typeof accountStatusSchema>;

/** account_password_set_v1(): whether the caller's own account has a stored password. */
export const accountPasswordSetSchema = z.boolean();

export const memberProfileSchema = z.strictObject({
  id,
  displayName: name,
  timezone,
  locale: localeSchema,
  weightUnit: weightUnitSchema,
  lengthUnit: lengthUnitSchema,
  weeklyGoal: z.number().int().min(1).max(7),
  status: z.enum(['active', 'disabled', 'deletion_pending']),
  termsVersion: z.string().min(1),
  privacyVersion: z.string().min(1),
  setupStep: setupStepSchema,
  setupAnswers: setupAnswersSchema,
  preferences: preferencesSchema,
});
export type MemberProfile = z.infer<typeof memberProfileSchema>;

/** A row of my_sessions_v1 (PRD 5.1 security settings). */
export const memberSessionSchema = z.strictObject({
  id,
  createdAt: timestamp,
  refreshedAt: timestamp.nullable(),
  userAgent: z.string().nullable(),
  current: z.boolean(),
});
export type MemberSession = z.infer<typeof memberSessionSchema>;

/** Linking needs the signed-in account's explicit request (begin_identity_link_v1); accounts are never merged automatically. */
export const socialProviderSchema = z.enum(['google', 'apple']);
