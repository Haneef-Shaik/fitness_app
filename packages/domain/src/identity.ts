import { z } from 'zod';
import { id, localDate, name, timestamp, timezone } from './models.ts';

// MB-1 identity and profile contract (PRD 5.1-5.3, 22.2). Each schema mirrors a check in
// supabase/migrations/20261202090100_mb1_identity.sql, which is the authority; the client validates first so a member
// sees a field error before a round trip.

export const localeSchema = z.enum(['en', 'hi']);
export const weightUnitSchema = z.enum(['kg', 'lb']);
export const lengthUnitSchema = z.enum(['cm', 'in']);
export const noticeKindSchema = z.enum(['terms', 'privacy']);
export const noticeVersionSchema = z.strictObject({ notice: noticeKindSchema, version: z.string().regex(/^[a-z0-9][a-z0-9.-]{0,39}$/), publishedAt: timestamp });
export type NoticeVersion = z.infer<typeof noticeVersionSchema>;

export const consentPurposeSchema = z.enum(['terms', 'privacy', 'ai_processing', 'marketing', 'location', 'photos', 'challenges']);
export const consentEventSchema = z.strictObject({
  id, purpose: consentPurposeSchema, version: z.string().min(1).max(40), decision: z.enum(['accepted', 'declined', 'withdrawn']),
  source: z.enum(['onboarding', 'settings']), recordedAt: timestamp,
});
export type ConsentEvent = z.infer<typeof consentEventSchema>;

/** Adult activation (complete_onboarding_v1). The server re-checks age on the member's local date and the notice versions. */
export const activationSchema = z.strictObject({
  name, dateOfBirth: localDate, timezone, locale: localeSchema,
  termsVersion: z.string().min(1).max(40), privacyVersion: z.string().min(1).max(40),
});
export type Activation = z.infer<typeof activationSchema>;

/** Personal setup after activation, in order. `done` means nothing is left to resume. */
export const setupStepSchema = z.enum(['units', 'experience', 'schedule', 'goal', 'body', 'done']);
export type SetupStep = z.infer<typeof setupStepSchema>;
export const SETUP_STEPS = setupStepSchema.options;
export const setupAnswersSchema = z.strictObject({
  units: z.strictObject({ weightUnit: weightUnitSchema, lengthUnit: lengthUnitSchema, timezone }).optional(),
  experience: z.strictObject({ experience: z.enum(['new', 'returning', 'experienced']) }).optional(),
  schedule: z.strictObject({ trainingDays: z.number().int().min(1).max(7), equipment: z.array(z.enum(['bodyweight', 'dumbbells', 'barbell', 'machines', 'full_gym'])).min(1).max(5) }).optional(),
  goal: z.strictObject({ goal: z.enum(['strength', 'muscle', 'fat_loss', 'fitness', 'consistency']) }).optional(),
  /** Optional: saving it with no answers is Skip. */
  body: z.strictObject({ heightCm: z.number().min(50).max(272).optional(), activity: z.enum(['low', 'moderate', 'high']).optional() }).optional(),
});
export type SetupAnswers = z.infer<typeof setupAnswersSchema>;

/** Preferences beyond the profile's language, units and time zone (update_preferences_v1). Every key is optional. */
export const preferencesSchema = z.strictObject({
  theme: z.enum(['system', 'dark', 'light']).optional(),
  restSeconds: z.number().int().min(0).max(900).optional(),
  sound: z.boolean().optional(),
  haptics: z.boolean().optional(),
  dashboardOrder: z.array(z.string().regex(/^[a-z][a-z_]{0,39}$/)).max(20).optional(),
  loggerFields: z.array(z.enum(['rpe', 'rir', 'notes', 'tempo'])).optional(),
  notifications: z.strictObject({ workoutReminders: z.boolean().optional(), restTimer: z.boolean().optional(), gymUpdates: z.boolean().optional() }).optional(),
});
export type Preferences = z.infer<typeof preferencesSchema>;
/** One update_preferences_v1 call: profile columns and preferences together. */
export const preferencesUpdateSchema = preferencesSchema.extend({ locale: localeSchema.optional(), weightUnit: weightUnitSchema.optional(), lengthUnit: lengthUnitSchema.optional(), timezone: timezone.optional() });
export type PreferencesUpdate = z.infer<typeof preferencesUpdateSchema>;

export const memberProfileSchema = z.strictObject({
  id, displayName: name, timezone, locale: localeSchema, weightUnit: weightUnitSchema, lengthUnit: lengthUnitSchema,
  weeklyGoal: z.number().int().min(1).max(7), status: z.enum(['active', 'disabled', 'deletion_pending']),
  termsVersion: z.string().min(1), privacyVersion: z.string().min(1), setupStep: setupStepSchema, setupAnswers: setupAnswersSchema, preferences: preferencesSchema,
});
export type MemberProfile = z.infer<typeof memberProfileSchema>;

/** A row of my_sessions_v1 (PRD 5.1 security settings). */
export const memberSessionSchema = z.strictObject({ id, createdAt: timestamp, refreshedAt: timestamp.nullable(), userAgent: z.string().nullable(), current: z.boolean() });
export type MemberSession = z.infer<typeof memberSessionSchema>;

/** Linking needs the signed-in account's explicit request (begin_identity_link_v1); accounts are never merged automatically. */
export const socialProviderSchema = z.enum(['google', 'apple']);
