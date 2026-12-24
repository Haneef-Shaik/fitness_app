import { randomUUID } from 'node:crypto';
// One cross-user denial case per table a client role may touch (verify-denials.mjs). `by` is the column that ties a row to the
// member (M) or to gym A; `seenBy` reads those rows (the positive control) and `deny` sees none of them and writes none.
// `privileges` is what the catalog must grant `authenticated`: S select, I insert, U update, D delete. A wider grant fails.

const member = (by = 'owner_id', privileges = 'S', extra = {}) => ({
  by,
  of: 'M',
  seenBy: 'M',
  // The member's gym staff are other users too: a link to a gym opens none of the member's own records.
  deny: ['X', 'oA', 'dA'],
  privileges,
  ...extra,
});
const gym = (seenBy = 'oA', by = 'gym_id', extra = {}) => ({
  by,
  of: 'gym',
  seenBy,
  deny: ['X', 'oB', 'M'],
  privileges: 'S',
  ...extra,
});
// A linked member reads their gym's own row and its plans (private.gym_linked_member), so M is not denied those two.
const linkedRead = { deny: ['X', 'oB'] };
const reference = (reason, extra = {}) => ({
  reference: reason,
  key: 'id',
  privileges: 'S',
  ...extra,
});

export const tables = {
  assets: member(),
  body_entries: member(),
  body_entry_revisions: member(),
  consent_events: member(),
  // A write probe sends a row or a change that its own account could make, so that the policy is what refuses it.
  exercises: member('owner_id', 'SI', {
    columns: {
      I: [
        'aliases',
        'archived',
        'created_at',
        'equipment',
        'id',
        'instructions',
        'load_basis',
        'logging_type',
        'multiplier',
        'name',
        'owner_id',
        'primary_muscles',
        'secondary_muscles',
        'source',
        'version',
      ],
    },
    row: (owner) => ({
      id: randomUUID(),
      version: 1,
      owner_id: owner,
      name: 'qa12 probe',
      logging_type: 'resistance',
      load_basis: 'total',
      multiplier: 1,
      equipment: 'barbell',
      primary_muscles: ['chest'],
      instructions: '',
    }),
  }),
  food_favourites: member(),
  food_revisions: member(),
  foods: member(),
  goal_revisions: member(),
  goals: member(),
  meal_items: member(),
  mutation_outcomes: member(),
  notifications: member(),
  nutrition_targets: member(),
  performed_sets: member(),
  profiles: member('id', 'SU', {
    columns: {
      U: [
        'display_name',
        'length_unit',
        'locale',
        'timezone',
        'updated_at',
        'weekly_goal',
        'weight_unit',
      ],
    },
    patch: { display_name: 'qa12 probe' },
  }),
  programme_revisions: member(),
  programme_schedules: member(),
  programmes: member(),
  progress_photos: member(),
  recipe_revisions: member(),
  recipes: member(),
  schedule_occurrences: member(),
  workout_revisions: member(),
  workout_sessions: member(),

  gym_allocations: gym(),
  gym_audit: gym(),
  gym_charge_adjustments: gym(),
  gym_charges: gym(),
  gym_commands: gym(),
  gym_correction_groups: gym(),
  gym_freezes: gym(),
  gym_import_batches: gym(),
  gym_members: gym(),
  gym_memberships: gym(),
  gym_payments: gym(),
  gym_plans: gym('oA', 'gym_id', linkedRead),
  gym_principal_events: gym(),
  gym_receipts: gym(),
  gym_requests: gym(),
  gym_roles: gym(),
  gym_staff_invites: gym(),
  gym_visits: gym(),
  gyms: gym('oA', 'id', linkedRead),

  food_catalogue_aliases: reference(
    'aliases of the shared food catalogue; no row belongs to a member',
  ),
  food_source_off: reference('the shared Open Food Facts records; no row belongs to a member'),
  food_source_usda: reference('the shared USDA records; no row belongs to a member'),
  notice_versions: reference('the published terms and privacy versions, read before sign-up', {
    anon: true,
    key: 'notice',
  }),
};
